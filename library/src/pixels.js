export const N = 256;
const median = (a) => { const s = Array.from(a).sort((x, y) => x - y); return s[s.length >> 1] || 0; };

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

function blur3(g) {
  const o = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let s = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++)
      s += g[Math.min(N - 1, Math.max(0, y + dy)) * N + Math.min(N - 1, Math.max(0, x + dx))];
    o[y * N + x] = s / 9;
  }
  return o;
}

// Pure maths on a 256x256 grayscale crop (values 0-255). No DOM needed.
export function analyzeGray(g) {
  const bl = blur3(g), res = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) res[i] = g[i] - bl[i];
  const B = 32, sig = [];
  for (let by = 0; by < N / B; by++) for (let bx = 0; bx < N / B; bx++) {
    const a = [];
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) a.push(Math.abs(res[(by * B + y) * N + bx * B + x]));
    sig.push(median(a) / 0.6745 / 0.943);
  }
  const sigma = median(sig), mean = sig.reduce((p, c) => p + c, 0) / sig.length;
  const sd = Math.sqrt(sig.reduce((p, c) => p + (c - mean) ** 2, 0) / sig.length);
  const cv = mean > 0 ? sd / mean : 0;

  const re = new Float32Array(N * N), im = new Float32Array(N * N);
  let m = 0; for (let i = 0; i < N * N; i++) m += g[i]; m /= N * N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const w = 0.25 * (1 - Math.cos((2 * Math.PI * x) / (N - 1))) * (1 - Math.cos((2 * Math.PI * y) / (N - 1)));
    re[y * N + x] = (g[y * N + x] - m) * w;
  }
  const rr = new Float32Array(N), ri = new Float32Array(N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) { rr[x] = re[y * N + x]; ri[x] = 0; }
    fft(rr, ri); for (let x = 0; x < N; x++) { re[y * N + x] = rr[x]; im[y * N + x] = ri[x]; }
  }
  for (let x = 0; x < N; x++) {
    for (let y = 0; y < N; y++) { rr[y] = re[y * N + x]; ri[y] = im[y * N + x]; }
    fft(rr, ri); for (let y = 0; y < N; y++) { re[y * N + x] = rr[y]; im[y * N + x] = ri[y]; }
  }
  const spec = new Float32Array(N * N), h = N / 2;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const sy = (y + h) % N, sx = (x + h) % N;
    spec[sy * N + sx] = Math.log(1 + re[y * N + x] ** 2 + im[y * N + x] ** 2);
  }
  const bs = new Float32Array(h + 1), bq = new Float32Array(h + 1), bn = new Float32Array(h + 1);
  const rad = (i) => Math.round(Math.hypot((i % N) - h, Math.floor(i / N) - h));
  for (let i = 0; i < N * N; i++) { const r = rad(i); if (r <= h) { bs[r] += spec[i]; bq[r] += spec[i] ** 2; bn[r]++; } }
  let peaks = 0, maxZ = 0;
  for (let i = 0; i < N * N; i++) {
    const r = rad(i); if (r < 40 || r > h) continue;
    const u = (i % N) - h, v = Math.floor(i / N) - h;
    if (Math.abs(u) < 3 || Math.abs(v) < 3) continue;
    const near = (a) => Math.abs(a) % 32 <= 1 || Math.abs(a) % 32 >= 31; // JPEG 8x8 grid positions
    if (near(u) && near(v)) continue;
    const mu = bs[r] / bn[r], sg = Math.sqrt(Math.max(1e-6, bq[r] / bn[r] - mu * mu));
    const z = (spec[i] - mu) / sg;
    if (z > maxZ) maxZ = z;
    if (z > 5.5) peaks++;
  }
  return { sigma, cv, peaks: Math.round(peaks / 2), maxZ, res, spec };
}

// ---- browser-only helpers ----
const ramp = (t) => { t = Math.min(1, Math.max(0, t)); return [18 + 237 * t, 48 + 130 * t, 143 - 107 * t]; };
function toURL(arr, norm) {
  const c = document.createElement("canvas"); c.width = c.height = N;
  const x = c.getContext("2d"), im = x.createImageData(N, N);
  for (let i = 0; i < N * N; i++) { const [r, g, b] = ramp(norm(arr[i])); im.data.set([r, g, b, 255], i * 4); }
  x.putImageData(im, 0, 0);
  const url = c.toDataURL();
  c.width = 0; c.height = 0; // free the canvas backing store right away
  return url;
}
function crop(src, sw, sh) {
  if (sw < N || sh < N) return null;
  const c = document.createElement("canvas"); c.width = c.height = N;
  const x = c.getContext("2d", { willReadFrequently: true });
  x.drawImage(src, Math.floor((sw - N) / 2), Math.floor((sh - N) / 2), N, N, 0, 0, N, N);
  const d = x.getImageData(0, 0, N, N).data, g = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
  return { c, d, g };
}
async function ela(c, d) {
  const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
  const bmp = await createImageBitmap(blob);
  const t = document.createElement("canvas"); t.width = t.height = N;
  const x = t.getContext("2d", { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  bmp.close?.();
  const e = x.getImageData(0, 0, N, N).data, diff = new Float32Array(N * N), blocks = [];
  for (let i = 0; i < N * N; i++) diff[i] = Math.max(Math.abs(d[i * 4] - e[i * 4]), Math.abs(d[i * 4 + 1] - e[i * 4 + 1]), Math.abs(d[i * 4 + 2] - e[i * 4 + 2]));
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
    let s = 0; for (let y = 0; y < 32; y++) for (let xx = 0; xx < 32; xx++) s += diff[(by * 32 + y) * N + bx * 32 + xx];
    blocks.push(s / 1024);
  }
  const sorted = [...blocks].sort((a, b) => a - b);
  return { ratio: sorted[57] / Math.max(0.2, sorted[32]), url: toURL(diff, (v) => v / 12) };
}

export async function analyzePixels(src, sw, sh, isJpeg) {
  const cr = crop(src, sw, sh); if (!cr) return null;
  const a = analyzeGray(cr.g);
  const terrain = { h: new Float32Array(4096), c: new Uint8Array(4096 * 3) };
  for (let ty = 0; ty < 64; ty++) for (let tx = 0; tx < 64; tx++) {
    let s = 0, r = 0, g = 0, b = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const i = (ty * 4 + y) * N + tx * 4 + x; s += Math.abs(a.res[i]); r += cr.d[i * 4]; g += cr.d[i * 4 + 1]; b += cr.d[i * 4 + 2];
    }
    const k = ty * 64 + tx; terrain.h[k] = Math.min(1, s / 16 / 10); terrain.c.set([r / 16, g / 16, b / 16], k * 3);
  }
  const maxS = a.spec.reduce((p, c) => Math.max(p, c), 1);
  return {
    sigma: a.sigma, cv: a.cv, peaks: a.peaks, maxZ: a.maxZ, terrain,
    maps: { noise: toURL(a.res.map(Math.abs), (v) => v / (a.sigma * 4 + 1)), spectrum: toURL(a.spec, (v) => (v / maxS) ** 2.2) },
    ela: isJpeg ? await ela(cr.c, cr.d) : null,
  };
}

const once = (el, ev) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), 10000); el.addEventListener(ev, () => { clearTimeout(t); res(); }, { once: true }); });

export async function analyzeImageFile(file) {
  // The pixel checks need a native-resolution centre crop (grain analysis),
  // so decode full-size — but as an ImageBitmap we can close
  // deterministically, instead of an <img> decode the browser may keep in
  // its image cache while the AI model loads on top of it.
  try {
    const bmp = await createImageBitmap(file);
    try { return await analyzePixels(bmp, bmp.width, bmp.height, file.type === "image/jpeg"); }
    finally { bmp.close?.(); }
  } catch {
    const url = URL.createObjectURL(file), img = new Image(); img.src = url;
    try { await img.decode(); return await analyzePixels(img, img.naturalWidth, img.naturalHeight, file.type === "image/jpeg"); }
    catch { return null; } finally { URL.revokeObjectURL(url); }
  }
}

export async function analyzeVideoFile(file) {
  const url = URL.createObjectURL(file), v = document.createElement("video");
  v.muted = true; v.preload = "auto"; v.src = url;
  try {
    await once(v, "loadeddata");
    const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 0, out = [];
    const times = d ? [0.1, 0.25, 0.4, 0.55, 0.7, 0.85].map((p) => p * d) : [0];
    // Keep full maps/terrain for one middle frame only; the other frames
    // contribute just their numbers, so six frames of maps do not pile up.
    let mid = null;
    for (let i = 0; i < times.length; i++) {
      if (d) { v.currentTime = times[i]; await once(v, "seeked"); }
      const r = await analyzePixels(v, v.videoWidth, v.videoHeight, false);
      if (!r) continue;
      out.push({ sigma: r.sigma, cv: r.cv, peaks: r.peaks, maxZ: r.maxZ });
      if (i === (times.length >> 1) || !mid) mid = r;
    }
    if (!out.length || !mid) return null;
    const sg = out.map((o) => o.sigma), mean = sg.reduce((p, c) => p + c, 0) / sg.length;
    const tcv = Math.sqrt(sg.reduce((p, c) => p + (c - mean) ** 2, 0) / sg.length) / Math.max(mean, 0.01);
    return { ...mid, sigma: median(sg), cv: median(out.map((o) => o.cv)), peaks: median(out.map((o) => o.peaks)), maxZ: median(out.map((o) => o.maxZ)), frames: out.length, tcv };
  } catch { return null; } finally { v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url); }
}
