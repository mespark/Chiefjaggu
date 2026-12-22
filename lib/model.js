// AI-detection model check — runs 100% in the browser.
//
// Model: buildborderless/CommunityForensics-DeepfakeDet-ViT (MIT license),
// int8 ONNX, ~23 MB. It is downloaded once from Hugging Face on the first
// check, kept in Cache Storage afterwards, and inference runs on the
// user's own device (WebGPU when available, WASM otherwise). The photo or
// video being checked is never uploaded anywhere.
//
// Measured by us on 118 labelled images (2026-12-22): 92% of fully
// AI-generated images detected, 100% of real photos correct, but 0% of
// AI-edited real photos — light AI retouching of a real photo is missed.
// That is why verdict.js weights this signal asymmetrically: a high score
// counts a lot, a low score counts very little.
//
// Output is a single logit; sigmoid(logit) = P(AI-generated).
// Preprocessing matches the model card / our test exactly: resize shortest
// edge to 440, centre-crop 384x384, CLIP mean/std normalization.

const MODEL_ID = "buildborderless/CommunityForensics-DeepfakeDet-ViT";
const MODEL_URL = `https://huggingface.co/${MODEL_ID}/resolve/main/onnx/model_int8.onnx`;
const CACHE_NAME = "spitejom-model-v1";
const SIZE = 384, RESIZE_EDGE = 440;
const MEAN = [0.48145466, 0.4578275, 0.40821073];
const STD = [0.26862954, 0.26130258, 0.27577711];

let sessionPromise = null;

async function fetchModelBytes(onProgress) {
  // Cache Storage first — after the first check the model is already here.
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const hit = await cache.match(MODEL_URL);
    if (hit) {
      onProgress?.({ phase: "cached", percent: 100 });
      return new Uint8Array(await hit.arrayBuffer());
    }
  } catch { cache = null; }

  onProgress?.({ phase: "download", percent: 0 });
  const res = await fetch(MODEL_URL);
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
  const bytes = new Uint8Array(received);
  let off = 0;
  for (const c of chunks) { bytes.set(c, off); off += c.length; }
  if (cache) {
    try { await cache.put(MODEL_URL, new Response(bytes, { headers: { "content-type": "application/octet-stream" } })); } catch {}
  }
  onProgress?.({ phase: "download", percent: 100 });
  return bytes;
}

async function loadSession(onProgress) {
  const ort = await import("onnxruntime-web");
  // WASM runtime files come from the CDN build of the same package version;
  // the model itself is fetched above so we control caching + progress.
  ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/";
  ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 1);
  const bytes = await fetchModelBytes(onProgress);
  onProgress?.({ phase: "loading", percent: 100 });
  const providers = [];
  if (typeof navigator !== "undefined" && "gpu" in navigator) providers.push("webgpu");
  providers.push("wasm");
  try {
    return { ort, session: await ort.InferenceSession.create(bytes, { executionProviders: providers }) };
  } catch {
    // WebGPU can exist but fail on some drivers — retry WASM-only.
    return { ort, session: await ort.InferenceSession.create(bytes, { executionProviders: ["wasm"] }) };
  }
}

function getSession(onProgress) {
  if (!sessionPromise) {
    sessionPromise = loadSession(onProgress).catch((e) => { sessionPromise = null; throw e; });
  }
  return sessionPromise;
}

// Draw `source` (ImageBitmap / HTMLVideoElement / canvas) the way the model
// was trained: shortest edge -> 440, centre-crop 384, CLIP normalization.
function toTensorData(source, sw, sh) {
  const scale = RESIZE_EDGE / Math.min(sw, sh);
  const rw = Math.round(sw * scale), rh = Math.round(sh * scale);
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.imageSmoothingEnabled = true;
  x.imageSmoothingQuality = "high";
  x.drawImage(source, Math.floor((SIZE - rw) / 2), Math.floor((SIZE - rh) / 2), rw, rh);
  const d = x.getImageData(0, 0, SIZE, SIZE).data;
  const out = new Float32Array(3 * SIZE * SIZE);
  for (let i = 0; i < SIZE * SIZE; i++) {
    for (let ch = 0; ch < 3; ch++) {
      out[ch * SIZE * SIZE + i] = (d[i * 4 + ch] / 255 - MEAN[ch]) / STD[ch];
    }
  }
  return out;
}

async function imageSource(file) {
  const bmp = await createImageBitmap(file);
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
        resolve({
          source: v, w: v.videoWidth, h: v.videoHeight,
          done: () => { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); },
        });
      };
      try { v.currentTime = t; } catch { v.onseeked(); }
    };
  });
}

// Returns { pAi: 0..1 } — throws on load/inference failure so the caller can
// fall back to the other checks and say so honestly.
export async function runModelCheck(file, isVideo, onProgress) {
  const { ort, session } = await getSession(onProgress);
  onProgress?.({ phase: "running", percent: 100 });
  const src = isVideo ? await videoFrameSource(file) : await imageSource(file);
  try {
    if (!src.w || !src.h) throw new Error("Could not decode the file for the model");
    const data = toTensorData(src.source, src.w, src.h);
    const input = new ort.Tensor("float32", data, [1, 3, SIZE, SIZE]);
    const out = await session.run({ [session.inputNames[0]]: input });
    const logit = Number(out[session.outputNames[0]].data[0]);
    if (!isFinite(logit)) throw new Error("Model returned no score");
    return { pAi: 1 / (1 + Math.exp(-logit)), model: MODEL_ID };
  } finally {
    src.done();
  }
}
