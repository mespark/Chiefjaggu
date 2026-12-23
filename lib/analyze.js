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
    // Cap each run: the names/labels we look for are short, and an uncapped
    // run over megabytes of binary is wasted memory on a phone.
    if (b >= 32 && b < 127) { if (cur.length < 8192) cur += String.fromCharCode(b); }
    else { if (cur.length >= 6) out.push(cur); cur = ""; }
  }
  if (cur.length >= 6) out.push(cur);
  return out.join("\n");
}

async function slice(file, a, b) {
  return new Uint8Array(await file.slice(a, b).arrayBuffer());
}

async function mediaInfo(file, isVideo) {
  if (!isVideo) {
    // ImageBitmap so the full-size decode is freed deterministically
    // instead of lingering in the browser image cache.
    try {
      const bmp = await createImageBitmap(file);
      const info = { w: bmp.width, h: bmp.height };
      bmp.close?.();
      return info;
    } catch { return null; }
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const el = document.createElement("video");
    const done = (v) => { el.removeAttribute("src"); el.load(); URL.revokeObjectURL(url); resolve(v); };
    el.preload = "metadata";
    el.onloadedmetadata = () => done({ w: el.videoWidth, h: el.videoHeight, d: el.duration });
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
    add("strong", "Officially labelled as AI-generated", "The file carries the official IPTC label that AI tools use to mark AI-generated media. This is the file itself admitting it was made by AI.");
  for (const [name, re] of TOOLS)
    if (re.test(text)) add("strong", `AI tool named in the file: ${name}`, "The hidden information inside this file names an AI tool. That is the strongest evidence there is.");

  const c2pa = /c2pa/i.test(text);
  if (c2pa && !ev.some((e) => e.kind === "strong"))
    add("info", "Official origin label found (C2PA)", "This file carries a signed label about where it came from. We could not verify the signature here, and it does not name an AI tool.");
  else if (c2pa)
    add("info", "Official origin label found (C2PA)", "This file carries a signed label about where it came from.");

  const exif = /Exif\0\0/.test(latin);
  const device = isVideo ? /com\.apple\.quicktime\.(make|model)|com\.android\.version/.test(latin + text) : exif && MAKES.test(latin);
  if (device) add("real", "Camera details found in the file", "The hidden information names a phone or camera make and model, the way a real camera photo does.");
  if (exif && /\d{4}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}\0/.test(latin))
    add("real", "Photo date stored in the file", "A camera-style date and time is stored inside the file, like a real camera saves.");
  if (!device && !exif && !c2pa)
    add("weak", "No origin details in the file", "There is no camera or origin information inside this file. That can mean AI, but screenshots and apps like WhatsApp also remove it — so on its own it proves nothing.");

  if (info) {
    const { w, h } = info;
    const ai = w >= 512 && h >= 512 && w % 64 === 0 && h % 64 === 0 && (AI_SIZES.includes(w) || AI_SIZES.includes(h));
    if (!isVideo && ai) add("weak", `Size typical of AI output (${w}×${h})`, "Both sides of the picture are exact multiples of 64, a size many AI image generators produce. Camera photos rarely match this exactly.");
    if (isVideo && info.d && info.d <= 10) add("weak", `Very short clip (${info.d.toFixed(1)} s)`, "Many AI video tools produce clips of 10 seconds or less. Real clips can be short too, so this is only a weak clue.");
  }
  if (/Lav[fc]\d/.test(latin + text))
    add("weak", "File was re-saved by editing software", "The file was re-saved by FFmpeg, a tool used by AI editing pipelines and ordinary editors alike. A file straight from a camera would not have this mark.");

  const strong = ev.some((e) => e.kind === "strong");
  const real = ev.some((e) => e.kind === "real");
  const weak = ev.filter((e) => e.kind === "weak").length;
  const verdict = strong ? "ai" : real ? "camera" : weak >= 2 ? "suspicious" : "unknown";
  return { verdict, evidence: ev, facts: { name: file.name, type: file.type || "unknown", size, ...info } };
}
