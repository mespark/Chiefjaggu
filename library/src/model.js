import { patchConvIntegerModel } from "./onnxPatch.js";

// AI-detection model check — runs 100% in the browser.
//
// Model: buildborderless/CommunityForensics-DeepfakeDet-ViT (MIT license),
// int8 ONNX, ~23 MB. It downloads once on the first check, is kept in Cache
// Storage afterwards, and inference runs on the user's own device. The photo
// or video being checked is never uploaded anywhere.
//
// IMPORTANT (learned 2026-12-22 the hard way): the stock int8 file from
// Hugging Face does NOT run in onnxruntime-web 1.20.1 — its single
// ConvInteger (patch-embedding conv) node has no WASM implementation, so
// session creation throws and the model silently never ran. Fix: fetch the
// stock file from Hugging Face (CORS allows it) and rewrite that one conv
// in-browser as DequantizeLinear -> Conv (fp32) via lib/onnxPatch.js, then
// cache the patched bytes. Same int8 weights, identical scores (the patched
// output is byte-identical to the offline graph-surgery copy we verified).
// We patch at runtime instead of shipping a patched file because the 23 MB
// binary cannot be committed through our GitHub connector (>16 MB limit).
// The q4 variant was tested and rejected: it runs, but accuracy collapses
// (wedding test image 95% -> 12%). Newer onnxruntime-web (1.31.1) does run
// ConvInteger, but its scores differ from the verified ones, so we stay on
// the pinned version + patch.
//
// Measured by us on 118 labelled images (2026-12-22): 92% of fully
// AI-generated images detected, 100% of real photos correct, but 0% of
// AI-edited real photos — light AI retouching of a real photo is missed.
// That is why verdict.js weights this signal asymmetrically: a high score
// counts a lot, a low score counts very little.
//
// Screenshots: people often check a screenshot where the real picture is a
// band between black bars and app UI. A single centre crop can then be
// mostly bars/UI, and this model is very crop-sensitive (same image scored
// 0.13-0.98 depending on framing). So we detect the content band (largest
// region that is not a uniform black/white bar), and run the model on up to
// 4 framings: full file, content band, and the two end square tiles of the
// content. Aggregation is max, with one guard: if ONLY a tile is high and
// everything else is low, the score is dampened halfway towards the
// runner-up, so one odd tile cannot single-handedly condemn a real photo.
// On our local real/edited photos the max over these crops stayed <= 0.12.
// Inference stops early once a framing scores >= 0.90 (already decisive),
// which keeps the common screenshot case to 1-2 runs on a phone.
//
// Output is a single logit; sigmoid(logit) = P(AI-generated).
// Preprocessing matches the model card / our test exactly: resize shortest
// edge to 440, centre-crop 384x384, CLIP mean/std normalization.

const MODEL_ID = "buildborderless/CommunityForensics-DeepfakeDet-ViT";
// Stock int8 file on Hugging Face; patched in-browser before use (see above).
const MODEL_URL = `https://huggingface.co/${MODEL_ID}/resolve/main/onnx/model_quantized.onnx`;
const CACHE_NAME = "chiefjaggu-model-v1";
// Cache key for the PATCHED bytes (synthetic same-origin URL; the bytes
// themselves came from Hugging Face and were rewritten locally).
const CACHE_KEY = "/chiefjaggu-model/communityforensics-int8-web.onnx";
const SIZE = 384, RESIZE_EDGE = 440;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];
// The model only ever sees a 384x384 crop, so decoding a full-size phone
// photo (often 4000px+, ~50 MB as a bitmap) just to shrink it is wasted
// memory. Decode at most this many pixels on the longest edge instead.
const MAX_DECODE_EDGE = 1280;

let sessionPromise = null;

// Phone memory profile. navigator.deviceMemory (Chrome/Android) reports
// roughly how much RAM the device has; on a low-memory phone the model
// check must shrink itself (fewer WASM threads, fewer crops) instead of
// taking the whole tab down with an out-of-memory renderer crash
// ("Aw, Snap!" on Android Chrome — seen 2026-12-23).
function memoryProfile() {
  const mem = typeof navigator !== "undefined" ? navigator.deviceMemory || 4 : 4;
  return { mem, low: mem <= 2, veryLow: mem <= 1 };
}

async function fetchModelBytes(onProgress, modelUrl = MODEL_URL) {
  // Cache Storage first — after the first check the model is already here.
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(CACHE_KEY);
    if (hit) {
      onProgress?.({ phase: "cached", percent: 100 });
      return new Uint8Array(await hit.arrayBuffer());
    }
  } catch { cache = null; }

  onProgress?.({ phase: "download", percent: 0 });
  const res = await fetch(modelUrl);
  if (!res.ok || !res.body) throw new Error(`Model download failed (${res.status})`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total) onProgress?.({ phase: "download", percent: Math.min(99, Math.round((received / total) * 100)) });
  }
  let downloaded = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { downloaded.set(c, off); off += c.length; }
  chunks.length = 0; // let the download buffers be collected before patching
  // Rewrite ConvInteger -> DequantizeLinear + Conv so onnxruntime-web can
  // run it (see header). Throws on an unexpected graph; caller falls back.
  onProgress?.({ phase: "loading", percent: 100 });
  const bytes = patchConvIntegerModel(downloaded);
  downloaded = null; // only the patched copy is needed from here
  if (cache) {
    try { await cache.put(CACHE_KEY, new Response(bytes, { headers: { "content-type": "application/octet-stream" } })); } catch {}
  }
  onProgress?.({ phase: "download", percent: 100 });
  return bytes;
}

async function loadSession(onProgress, opts = {}) {
  const ort = await import("onnxruntime-web");
  // WASM runtime files come from the CDN build of the same package version;
  // the model itself is fetched above so we control caching + progress.
  ort.env.wasm.wasmPaths = opts.wasmPaths || "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
  const { low } = memoryProfile();
  // Each WASM thread carries its own stack/arena; 4 threads on a phone is
  // memory we do not need to spend for a model this size. 2 is plenty,
  // and low-memory phones get 1.
  ort.env.wasm.numThreads = low ? 1 : Math.min(2, navigator.hardwareConcurrency || 1);
  let bytes = await fetchModelBytes(onProgress, opts.modelUrl);
  onProgress?.({ phase: "loading", percent: 100 });
  // WASM only, deliberately: this is an int8 model (MatMulInteger /
  // DynamicQuantizeLinear), whose ops are CPU/WASM-oriented. The WebGPU
  // provider does not implement them reliably, and a detector that silently
  // mis-runs is worse than one that takes a second longer.
  // Memory options: no CPU memory arena / memory pattern, so inference
  // buffers are returned instead of being held at peak size for the life
  // of the session; basic graph optimization keeps session creation light.
  const options = {
    executionProviders: ["wasm"],
    enableCpuMemArena: false,
    enableMemPattern: false,
    graphOptimizationLevel: "basic",
  };
  let session;
  try {
    session = await ort.InferenceSession.create(bytes, options);
  } catch (e) {
    // One lighter retry (single thread) before giving up — session
    // creation failing is recoverable, unlike an out-of-memory crash.
    if (ort.env.wasm.numThreads <= 1) throw e;
    ort.env.wasm.numThreads = 1;
    session = await ort.InferenceSession.create(bytes, options);
  } finally {
    bytes = null; // the runtime has its own copy now
  }
  return { ort, session };
}

function getSession(onProgress, opts) {
  if (!sessionPromise) {
    sessionPromise = loadSession(onProgress, opts).catch((e) => { sessionPromise = null; throw e; });
  }
  return sessionPromise;
}

// Free the model session and its WASM memory. The screenshot check calls
// this before starting the OCR worker, so the two heavy WASM engines
// (ONNX model + Tesseract) are never alive at the same time on a phone —
// together they can push Android Chrome into an out-of-memory tab crash.
// The next model check simply creates a fresh session from the cached
// model bytes (no re-download).
export async function releaseModelSession() {
  const pending = sessionPromise;
  sessionPromise = null;
  if (!pending) return;
  try {
    const { session } = await pending;
    await session.release?.();
  } catch { /* session never loaded; nothing to free */ }
}

// ---- content-band detection (screenshot bars / app UI) ----
// Works on a downscaled copy. A "bar" row/column is >=98% near-black or
// near-white, or near-uniform dark. The content is the largest contiguous
// non-bar segment, so a WhatsApp reply bar separated from the picture by
// black space is excluded. Returns a rect in original pixels.
function largestSegment(isBar, gapAllow) {
  let best = null, start = null, last = null, gap = 0;
  for (let i = 0; i < isBar.length; i++) {
    if (!isBar[i]) { if (start === null) start = i; last = i; gap = 0; }
    else if (start !== null && ++gap > gapAllow) {
      if (!best || last - start > best[1] - best[0]) best = [start, last + 1];
      start = null; gap = 0;
    }
  }
  if (start !== null && (!best || last - start > best[1] - best[0])) best = [start, last + 1];
  return best;
}

export function detectContentRect(source, sw, sh) {
  const full = { x: 0, y: 0, w: sw, h: sh, screenshot: false };
  try {
    const scale = Math.min(1, 320 / Math.max(sw, sh));
    const dw = Math.max(8, Math.round(sw * scale)), dh = Math.max(8, Math.round(sh * scale));
    const c = document.createElement("canvas");
    c.width = dw; c.height = dh;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.drawImage(source, 0, 0, dw, dh);
    const d = x.getImageData(0, 0, dw, dh).data;
    const lum = new Float32Array(dw * dh);
    for (let i = 0; i < dw * dh; i++) lum[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    const barFlags = (n, at) => {
      // at(i) -> {dark, light, mean, std} for row/column i
      const flags = new Array(n);
      for (let i = 0; i < n; i++) {
        const s = at(i);
        flags[i] = s.dark >= 0.98 || s.light >= 0.98 || (s.std < 3 && s.mean < 25);
      }
      return flags;
    };
    const rowStats = (y) => {
      let dark = 0, light = 0, sum = 0, sq = 0;
      for (let xx = 0; xx < dw; xx++) { const v = lum[y * dw + xx]; if (v < 18) dark++; if (v > 242) light++; sum += v; sq += v * v; }
      const mean = sum / dw;
      return { dark: dark / dw, light: light / dw, mean, std: Math.sqrt(Math.max(0, sq / dw - mean * mean)) };
    };
    const ySeg = largestSegment(barFlags(dh, rowStats), Math.max(2, Math.round(8 * scale)));
    if (!ySeg || ySeg[1] - ySeg[0] < dh * 0.15) return full;
    const colStats = (xx) => {
      let dark = 0, light = 0, sum = 0, sq = 0; const n = ySeg[1] - ySeg[0];
      for (let y = ySeg[0]; y < ySeg[1]; y++) { const v = lum[y * dw + xx]; if (v < 18) dark++; if (v > 242) light++; sum += v; sq += v * v; }
      const mean = sum / n;
      return { dark: dark / n, light: light / n, mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)) };
    };
    const xSeg = largestSegment(barFlags(dw, colStats), Math.max(2, Math.round(8 * scale))) || [0, dw];
    const rect = {
      x: Math.floor(xSeg[0] / scale), y: Math.floor(ySeg[0] / scale),
      w: Math.ceil((xSeg[1] - xSeg[0]) / scale), h: Math.ceil((ySeg[1] - ySeg[0]) / scale),
    };
    rect.x = Math.min(Math.max(0, rect.x), sw - 1); rect.y = Math.min(Math.max(0, rect.y), sh - 1);
    rect.w = Math.min(rect.w, sw - rect.x); rect.h = Math.min(rect.h, sh - rect.y);
    if (rect.w < 64 || rect.h < 64) return full;
    rect.screenshot = rect.w * rect.h < 0.92 * sw * sh || rect.x > sw * 0.02 || rect.y > sh * 0.02;
    return rect;
  } catch { return full; }
}

// Framings to score, in order. Full file first (the framing the model was
// tested with), then the content band if bars were found, then end tiles.
export function planCrops(sw, sh, rect) {
  const crops = [{ name: "full", x: 0, y: 0, w: sw, h: sh }];
  const base = rect.screenshot ? rect : { x: 0, y: 0, w: sw, h: sh };
  if (rect.screenshot) crops.push({ name: "content", ...rect });
  const aspect = base.w / base.h;
  if (rect.screenshot || aspect >= 1.6 || aspect <= 1 / 1.6) {
    const side = Math.min(base.w, base.h);
    if (base.w >= base.h) {
      crops.push({ name: "tile-left", x: base.x, y: base.y, w: side, h: side });
      crops.push({ name: "tile-right", x: base.x + base.w - side, y: base.y, w: side, h: side });
    } else {
      crops.push({ name: "tile-top", x: base.x, y: base.y, w: side, h: side });
      crops.push({ name: "tile-bottom", x: base.x, y: base.y + base.h - side, w: side, h: side });
    }
  }
  // Drop near-duplicates (e.g. content band that is already square).
  return crops.filter((c, i) => !crops.slice(0, i).some((o) =>
    Math.abs(o.x - c.x) < 4 && Math.abs(o.y - c.y) < 4 && Math.abs(o.w - c.w) < 4 && Math.abs(o.h - c.h) < 4));
}

// Max aggregation with a lone-tile guard (see header comment).
export function aggregateCrops(results) {
  const sorted = [...results].sort((a, b) => b.p - a.p);
  const top = sorted[0], second = sorted[1]?.p ?? 0;
  let pAi = top.p;
  if (top.name.startsWith("tile") && top.p - second > 0.45 && second < 0.35) {
    pAi = (top.p + Math.max(second, 0.35)) / 2;
  }
  return pAi;
}

// Draw one crop rect of `source` the way the model was trained: shortest
// edge -> 440, centre-crop 384, CLIP normalization. One canvas is reused
// for every crop so framings do not pile up canvases in memory.
function toTensorData(source, rect, canvas) {
  const scale = RESIZE_EDGE / Math.min(rect.w, rect.h);
  const rw = Math.round(rect.w * scale), rh = Math.round(rect.h * scale);
  const c = canvas || document.createElement("canvas");
  c.width = c.height = SIZE;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = "high";
  x.drawImage(source, rect.x, rect.y, rect.w, rect.h,
    Math.floor((SIZE - rw) / 2), Math.floor((SIZE - rh) / 2), rw, rh);
  const d = x.getImageData(0, 0, SIZE, SIZE).data;
  const out = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (let ch = 0; ch < 3; ch++) {
      out[ch * SIZE * SIZE + i] = (d[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
    }
  }
  return out;
}

async function imageSource(file, dims) {
  // Decode downscaled when we know the original size (see MAX_DECODE_EDGE).
  // Crop rects are computed on the decoded size, so they stay consistent.
  let bmp = null;
  const w = dims?.w, h = dims?.h;
  if (w && h && Math.max(w, h) > MAX_DECODE_EDGE) {
    const scale = MAX_DECODE_EDGE / Math.max(w, h);
    try {
      bmp = await createImageBitmap(file, {
        resizeWidth: Math.max(1, Math.round(w * scale)),
        resizeHeight: Math.max(1, Math.round(h * scale)),
        resizeQuality: "high",
      });
    } catch { bmp = null; }
  }
  if (!bmp) bmp = await createImageBitmap(file);
  return { source: bmp, w: bmp.width, h: bmp.height, done: () => bmp.close?.() };
}

function videoFrameSource(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    const fail = () => { URL.revokeObjectURL(url); reject(new Error("Could not read a video frame")); };
    const timer = setTimeout(fail, 15000);
    v.onerror = fail;
    v.onloadedmetadata = () => {
      const t = isFinite(v.duration) && v.duration > 0 ? v.duration * 0.25 : 0;
      v.onseeked = () => {
        clearTimeout(timer);
        // Copy the frame to a bounded canvas so a 4K video does not keep a
        // full-size frame alive through inference.
        const scale = Math.min(1, MAX_DECODE_EDGE / Math.max(v.videoWidth, v.videoHeight));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(v.videoWidth * scale));
        c.height = Math.max(1, Math.round(v.videoHeight * scale));
        c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
        resolve({
          source: c, w: c.width, h: c.height,
          done: () => { c.width = 0; c.height = 0; v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); },
        });
      };
      try { v.currentTime = t; } catch { v.onseeked(); }
    };
  });
}

// Returns { pAi, crops, screenshot, model } — throws on load/inference
// failure so the caller can fall back to the other checks and say so.
// `dims` (optional) is the file's original { w, h } from the metadata
// step, used to decode the picture downscaled instead of full-size.
export async function runModelCheck(file, isVideo, onProgress, dims, opts = {}) {
  const { ort, session } = await getSession(onProgress, opts);
  onProgress?.({ phase: "running", percent: 100 });
  const src = isVideo ? await videoFrameSource(file) : await imageSource(file, dims);
  const canvas = document.createElement("canvas");
  try {
    if (!src.w || !src.h) throw new Error("Could not decode the file for the model");
    const rect = detectContentRect(src.source, src.w, src.h);
    let crops = planCrops(src.w, src.h, rect);
    // Low-memory phones run fewer framings: full + content band is the
    // pair that matters most; a very-low-memory phone gets one framing
    // (the content band for screenshots, otherwise the full file).
    const { low, veryLow } = memoryProfile();
    if (veryLow) crops = [crops.find((c) => c.name === "content") || crops[0]];
    else if (low) crops = crops.filter((c) => !c.name.startsWith("tile"));
    const results = [];
    for (const crop of crops) {
      const data = toTensorData(src.source, crop, canvas);
      const input = new ort.Tensor("float32", data, [1, 3, SIZE, SIZE]);
      const out = await session.run({ [session.inputNames[0]]: input });
      const outTensor = out[session.outputNames[0]];
      const logit = Number(outTensor.data[0]);
      outTensor.dispose?.();
      input.dispose?.();
      if (!isFinite(logit)) throw new Error("Model returned no score");
      results.push({ name: crop.name, p: 1 / (1 + Math.exp(-logit)) });
      if (results[results.length - 1].p >= 0.9) break; // already decisive
    }
    return { pAi: aggregateCrops(results), crops: results, screenshot: !!rect.screenshot, model: MODEL_ID };
  } finally {
    canvas.width = 0; canvas.height = 0;
    src.done();
  }
}
