// Screenshot / WhatsApp-forward check.
//
// What this can do, honestly:
//  - Read the words visible in a screenshot (OCR, in the browser — the
//    image is never uploaded).
//  - Spot warning signs in those words: old dates, "forward to everyone"
//    pressure, prize/money bait, suspicious links, shouting text, and
//    claims with no source named.
//  - Combine that with the photo verdict (AI score) into one clear
//    recommendation: do not forward yet / cannot confirm / no warning
//    signs found.
//
// What it cannot do: it cannot verify whether a news claim is true, and
// it cannot know when a message was first sent. The UI says so plainly.
//
// OCR engine: the phone's built-in text detection when available,
// otherwise Tesseract.js (open source) lazy-loaded from a CDN, the same
// pattern the AI model uses. Language data (English + Hindi) downloads
// once on first use and is then kept by the browser cache.

const TESSERACT_CDN = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("script load failed"));
    document.head.appendChild(s);
  });
}

async function fileToCanvas(file, maxSide = 1280) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close?.();
  return canvas;
}

async function ocrNative(canvas) {
  if (!("TextDetector" in window)) return null;
  try {
    const detector = new window.TextDetector();
    const blocks = await detector.detect(canvas);
    const text = blocks.map((b) => b.rawValue).filter(Boolean).join("\n").trim();
    return text || null;
  } catch {
    return null;
  }
}

async function ocrTesseract(canvas, onProgress) {
  await loadScript(TESSERACT_CDN);
  if (!window.Tesseract) throw new Error("OCR engine unavailable");
  // Very-low-memory phones load English only: two language packs plus the
  // OCR WASM heap is exactly the kind of peak that crashes a phone tab.
  // Hindi text then reads poorly and the UI honestly says little text was
  // found, instead of the whole page dying.
  const veryLow = (navigator.deviceMemory || 4) <= 1;
  const worker = await window.Tesseract.createWorker(veryLow ? "eng" : "eng+hin", 1, {
    logger: (m) => {
      if (m.status === "recognizing text" && typeof m.progress === "number") {
        onProgress?.(Math.round(m.progress * 100));
      } else if (m.status && m.status.includes("loading")) {
        onProgress?.(-1); // downloading language data / engine
      }
    },
  });
  try {
    const recognize = worker.recognize(canvas).then(({ data }) => (data.text || "").trim());
    recognize.catch(() => {}); // timeout may win the race; avoid unhandled rejection
    const timeout = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("OCR timed out")), 120000));
    return await Promise.race([recognize, timeout]);
  } finally {
    // Always terminate: the worker's WASM heap must be gone before the AI
    // model session is created (see lib/model.js releaseModelSession).
    await worker.terminate().catch(() => {});
  }
}

// Returns { text, engine } or throws if OCR could not run at all.
export async function readScreenshotText(file, onProgress) {
  const mem = navigator.deviceMemory || 4;
  const canvas = await fileToCanvas(file, mem <= 1 ? 1024 : mem <= 2 ? 1152 : 1280);
  try {
    const native = await ocrNative(canvas);
    if (native) return { text: native, engine: "device" };
    const text = await ocrTesseract(canvas, onProgress);
    return { text, engine: "tesseract" };
  } finally {
    canvas.width = 0; canvas.height = 0;
  }
}

const has = (text, re) => re.test(text);

const PATTERNS = {
  forwardPressure:
    /(forward\s*(karo|karein|karen|this|to|kijiye)|sabko\s*(bhejo|bhej|share)|share\s*(karo|karein|karen|kijiye|with everyone|to all)|group\s*(mein|me)\s*(bhejo|share)|aage\s*bhejo|फॉरवर्ड|सभी को भेज|शेयर कर)/i,
  urgency:
    /(turant|abhi\s*(karo|bhejo|share)|aaj\s*hi|last\s*(date|chance|day)|sirf\s*aaj|jaldi\s*(karo|bhejo)|urgent|immediately|act now|limited time|तुरंत|आज ही|जल्दी)/i,
  moneyBait:
    /(free\s*(recharge|data|money|gift)|lottery|jeet(a|e|i)?\s*(hai|gaye|liya)|prize|inaam|₹\s*\d|rs\.?\s*\d+\s*(free|jeet|milega)|\d+\s*(rs|rupees|rupaye|रुपये)[^.\n]{0,25}(free|milega|milenge|मुफ़्त|मुफ्त)|cashback|claim\s*(your|now)|मुफ़्त|मुफ्त|लॉटरी|इनाम|जीत)/i,
  link:
    /(https?:\/\/|www\.|bit\.ly|tinyurl|wa\.me|t\.me\/|\.xyz\b|\.top\b|\.click\b)/i,
  phone: /(\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}\b/,
  sensational:
    /(100%\s*(sach|true|real)|shocking|viral|breaking\s*news|badi\s*khabar|sach\s*hai|pakka\s*sach|government\s*ne\s*(kaha|bola)|sarkar\s*ne\s*(kaha|bola)|चौंकाने|वायरल|ब्रेकिंग)/i,
  source:
    /(source|according to|reported by|official|press release|ani\b|pti\b|reuters|bbc|ndtv|aaj tak|india today|the hindu|times of india|hindustan|dainik|amar ujala|\.gov\.in|\.nic\.in|स्रोत|आधिकारिक)/i,
};

function findYears(text) {
  const years = [];
  for (const m of text.matchAll(/\b(19|20)\d{2}\b/g)) years.push(Number(m[0]));
  return years;
}

// report: the photo verdict from lib/verdict.js ({ score, level }).
// Returns a structured result; the UI localises every reason by id.
export function analyzeForward(text, report) {
  const clean = (text || "").replace(/[ \t]+/g, " ").trim();
  const reasons = [];
  const add = (id, state, detail = "") => reasons.push({ id, state, detail });

  const readable = clean.length >= 20;
  if (!readable) add("littleText", "info");

  const nowYear = new Date().getFullYear();
  const years = findYears(clean);
  const oldYear = years.filter((y) => y < nowYear).sort()[0];
  if (oldYear) add("oldDate", "flag", String(oldYear));
  else if (years.includes(nowYear)) add("currentDate", "ok", String(nowYear));

  let redFlags = 0;
  if (has(clean, PATTERNS.forwardPressure)) { add("forwardPressure", "flag"); redFlags++; }
  if (has(clean, PATTERNS.urgency)) { add("urgency", "flag"); redFlags++; }
  if (has(clean, PATTERNS.moneyBait)) { add("moneyBait", "flag"); redFlags++; }
  if (has(clean, PATTERNS.link)) { add("link", "flag"); redFlags++; }
  if (has(clean, PATTERNS.phone)) { add("phone", "flag"); redFlags++; }
  if (has(clean, PATTERNS.sensational)) { add("sensational", "flag"); redFlags++; }
  if (oldYear) redFlags++;

  const letters = clean.replace(/[^A-Za-z]/g, "");
  const caps = clean.replace(/[^A-Z]/g, "");
  if (letters.length >= 60 && caps.length / letters.length > 0.55) {
    add("shouting", "flag"); redFlags++;
  }

  if (readable && clean.length >= 80) {
    if (has(clean, PATTERNS.source)) add("sourceNamed", "ok");
    else { add("noSource", "flag"); redFlags++; }
  }

  const score = report?.score ?? 50;
  if (score >= 60) add("photoAi", "flag", String(score));
  else if (score >= 40) add("photoUnclear", "info", String(score));
  else add("photoReal", "ok", String(score));

  let decision = "unknown";
  if (
    score >= 75 ||
    (score >= 60 && redFlags >= 1) ||
    redFlags >= 3 ||
    (has(clean, PATTERNS.moneyBait) && has(clean, PATTERNS.link))
  ) {
    decision = "stop";
  } else if (score <= 39 && redFlags === 0 && readable) {
    decision = "care";
  }

  return {
    decision,
    reasons,
    redFlags,
    text: clean.slice(0, 4000),
    readable,
  };
}
