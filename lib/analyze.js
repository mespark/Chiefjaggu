const TOOLS = [
  ["Midjourney", /midjourney/i], ["DALL·E", /dall[-·.\s]?e\b/i], ["OpenAI", /openai/i],
  ["Stable Diffusion", /stable[\s-]?diffusion/i], ["ComfyUI", /comfyui|ksampler|class_type/i],
  ["Stable Diffusion WebUI settings", /steps: \d+, sampler:/i], ["Adobe Firefly", /firefly/i],
  ["Leonardo.ai", /leonardo\.?ai/i], ["Ideogram", /ideogram/i], ["Runway", /runwayml|runway ml/i],
  ["Synthesia", /synthesia/i], ["HeyGen", /heygen/i], ["Kling", /klingai|kling ai/i],
];
const MAKES = /(Canon|NIKON CORPORATION|SONY|Apple|samsung|Google|Xiaomi|HUAWEI|FUJIFILM|OLYMPUS|Panasonic|LEICA|OnePlus|GoPro|DJI)\0/i;
const AI_SIZES = [512, 640, 768, 832, 896, 1024, 1152, 1216, 1344, 1536, 1792, 2048];

function runs(buf) {
  const out = []; let cur = "";
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i];
    if (b >= 32 && b < 127) cur += String.fromCharCode(b);
    else { if (cur.length >= 6) out.push(cur); cur = ""; }
  }
  if (cur.length >= 6) out.push(cur);
  return out.join("\n");
}

async function slice(file, a, b) {
  return new Uint8Array(await file.slice(a, b).arrayBuffer());
}

function mediaInfo(file, isVideo) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement(isVideo ? "video" : "img");
    const done = (v) => { URL.revokeObjectURL(url); resolve(v); };
    if (isVideo) {
      el.preload = "metadata";
      el.onloadedmetadata = () => done({ w: el.videoWidth, h: el.videoHeight, d: el.duration });
    } else {
      el.onload = () => done({ w: el.naturalWidth, h: el.naturalHeight });
    }
    el.onerror = () => done(null);
    el.src = url;
  });
}

export async function analyzeFile(file) {
  const isVideo = file.type.startsWith("video/");
  const size = file.size, edge = isVideo ? 4e6 : 2e6;
  const head = await slice(file, 0, edge);
  const tail = size > edge ? await slice(file, Math.max(edge, size - edge), size) : new Uint8Array(0);
  const text = runs(head) + "\n" + runs(tail);
  const latin = new TextDecoder("latin1").decode(head.subarray(0, 262144));
  const info = await mediaInfo(file, isVideo);
  const ev = [];
  const add = (kind, title, detail) => ev.push({ kind, title, detail });

  if (/trainedalgorithmicmedia|compositesynthetic/i.test(text))
    add("strong", "Labelled as AI-generated", "The file carries the IPTC digital source type used to mark AI-generated media.");
  for (const [name, re] of TOOLS)
    if (re.test(text)) add("strong", `References ${name}`, "A tool or generator name was found in the file's embedded metadata.");

  const c2pa = /c2pa/i.test(text);
  if (c2pa && !ev.some((e) => e.kind === "strong"))
    add("info", "Content Credentials (C2PA) present", "Signed provenance data exists. It was not verified here and does not name an AI tool.");
  else if (c2pa)
    add("info", "Content Credentials (C2PA) present", "Signed provenance data is embedded in this file.");

  const exif = /Exif\0\0/.test(latin);
  const device = isVideo ? /com\.apple\.quicktime\.(make|model)|com\.android\.version/.test(latin + text) : exif && MAKES.test(latin);
  if (device) add("real", "Camera or device metadata", "Make and model information typical of a phone or camera was found.");
  if (exif && /\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}\0/.test(latin))
    add("real", "Capture timestamp in metadata", "A camera-style date and time is stored in the EXIF data.");
  if (!device && !exif && !c2pa)
    add("weak", "No origin metadata", "No camera, device or provenance data was found. Social apps and screenshots also remove it.");

  if (info) {
    const { w, h } = info;
    const ai = w >= 512 && h >= 512 && w % 64 === 0 && h % 64 === 0 && (AI_SIZES.includes(w) || AI_SIZES.includes(h));
    if (!isVideo && ai) add("weak", `Size typical of AI output (${w}×${h})`, "Both sides are multiples of 64, which many image generators use.");
    if (isVideo && info.d && info.d <= 10) add("weak", `Very short clip (${info.d.toFixed(1)} s)`, "Many AI video tools produce clips of 10 seconds or less.");
  }
  if (/Lav[fc]\d/.test(latin + text))
    add("weak", "Re-encoded with FFmpeg", "The file was re-saved by FFmpeg/libav, which AI editing pipelines and ordinary editors both use. A straight-from-camera file would not have this.");

  const strong = ev.some((e) => e.kind === "strong");
  const real = ev.some((e) => e.kind === "real");
  const weak = ev.filter((e) => e.kind === "weak").length;
  const verdict = strong ? "ai" : real ? "camera" : weak >= 2 ? "suspicious" : "unknown";
  return { verdict, evidence: ev, facts: { name: file.name, type: file.type || "unknown", size, ...info } };
}
