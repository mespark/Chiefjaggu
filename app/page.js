"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeFile } from "../lib/analyze";
import { analyzeImageFile, analyzeVideoFile } from "../lib/pixels";
import { buildReport, LEVELS } from "../lib/verdict";
import FoldSend from "../components/FoldSend";
import { LOGO } from "../lib/logo";
import { T, FEATURES_HI, STEPS_HI, FAQS_HI, LEVELS_HI, CONF_HI, SHOT, GUIDE, LIB, LOC } from "../lib/i18n";

// Note: the old Three.js background scene is intentionally not mounted.
// It was hidden by CSS (no animated background lines, per Spark) but still
// loaded three.js and ran a WebGL render loop, wasting phone memory and
// battery for something nobody could see.
const HISTORY_KEY = "spitejom-history-v1";
const fmt = (n) =>
  n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? Math.max(1, Math.round(n / 1e3)) + " KB" : n + " B";
const num = (v, d = 2) => (typeof v === "number" && isFinite(v) ? v.toFixed(d) : "—");

const FEATURES = [
  ["Hidden file data", "Every file carries hidden information about where it came from. We read it and look for AI tool names like Midjourney, DALL·E or ComfyUI. If the file itself names an AI tool, that is the strongest evidence there is.", "M4 7h16M4 12h16M4 17h10"],
  ["Official AI labels", "Some AI tools stamp their images with an official “AI-generated” label (C2PA Content Credentials or the IPTC label). We check for that stamp. No stamp does not mean the photo is real — most tools do not add one.", "M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6l7-3z"],
  ["Camera grain", "Real cameras leave tiny random grain in every photo. We measure it. AI images are often too smooth, or the grain is spread too evenly.", "M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01"],
  ["Repeating pattern map", "When AI builds or enlarges an image, it can leave a regular repeating pattern in the pixels. This map makes that pattern visible.", "M4 18V9M9 18V5M14 18v-8M19 18V7"],
  ["Edit map", "If part of a photo was edited or pasted in, that part often compresses differently from the rest. This map highlights those areas. Normal edits show up too, so read it with the other checks.", "M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z"],
  ["Video frame check", "For videos we sample 6 frames and compare them. Real video grain stays steady; AI video often flickers between frames.", "M4 6h13v12H4zM17 10l4-2v8l-4-2"],
  ["AI model check", "A small open-source detection model runs inside your browser and gives its own opinion. It is strong on fully AI-generated images and weak on light AI edits of real photos — and the report says so honestly.", "M12 3a5 5 0 015 5c2 .6 3 2 3 4a5 5 0 01-5 5h-6a5 5 0 01-5-5c0-2 1-3.4 3-4a5 5 0 015-5z"],
  ["Screenshot & forward check", "Got a WhatsApp forward? Choose this check and we also read the words inside the screenshot — old dates, “forward to everyone” pressure, prize bait, suspicious links — then tell you clearly: forward it, or do not.", "M4 5h16v11H8l-4 4V5zM8 9h8M8 12h5"],
  ["Photo location check", "Where was this photo taken? Open the Photo Location Check and drop the file: ChiefJaggu reads the GPS coordinates, device model, date and camera settings hidden inside it and shows the place on a Google Map. Forwarded or screenshotted photos usually have this data removed — then it says so honestly instead of guessing.", "M12 21s-7-5.5-7-11a7 7 0 1114 0c0 5.5-7 11-7 11z"],
  ["Share card, Hindi & offline", "Turn your result into a ready-to-share picture for WhatsApp. The whole site works in Hindi too, and after the first visit it opens without internet. An Android app is available for download.", "M12 3v12m0 0l-4-4m4 4l4-4M4 19h16"],
];
const STEPS = [
  ["1", "Choose a check, drop your file", "Photo/video check, or screenshot/forward check. Then drag the file in, tap to choose it, or paste with Ctrl+V."],
  ["2", "Press Check file", "The paper plane folds and flies, and every check runs right here in your browser. Nothing is uploaded."],
  ["3", "Read the verdict", "A score from 0 to 100, every reason in plain words, and clear advice on what to do next."],
];
const FAQS = [
  ["Is my file uploaded anywhere?", "No. Every check — metadata, pixels, the AI model, verdict — runs locally in your browser tab. The AI model itself (about 23 MB) downloads once on your first check and is then kept in your browser; your photo or video never leaves the device. Close the tab and the file is gone. Only a small summary (file name, score, date) is kept in your browser's local history, and you can clear it any time."],
  ["Can ChiefJaggu prove a photo is real?", "No tool can. Metadata can be stripped or forged, and screenshots or forwarded copies lose most clues. ChiefJaggu shows you the evidence it found and says how confident it is — treat “Likely real” as a good sign, never a guarantee."],
  ["Why does a real photo sometimes score as AI?", "Heavy filters, beauty mode, aggressive compression or AI upscaling of a real photo can all remove camera grain and add artificial patterns. That is why the report lists every check separately instead of only giving a number."],
  ["Which files work best?", "Original files straight from a camera, phone or generator. JPG, PNG and WebP photos, and MP4, MOV or WebM videos. Images under 256 × 256 pixels skip the pixel checks."],
  ["What can the screenshot check tell me — and what can it not?", "It reads the words inside the screenshot and looks for warning signs: old dates, “forward to everyone” pressure, prize or freebie bait, suspicious links, and big claims with no source named. Combined with the photo's AI score, it gives clear advice on whether to forward it. It cannot tell you whether a news claim is true or false, and it cannot know when a message was first sent. For that, search the claim on a trusted news source."],
  ["What does the score mean?", "The score runs from 0 to 100. A low score means more signs of a real camera photo; a high score means more signs of AI. A middle score (40–59) means the file does not give enough clues either way — very common with screenshots and forwarded files. The score summarises the evidence; it is never a guarantee."],
];

function useCountUp(target, active) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!active) { setV(0); return; }
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(target); return; }
    let raf; const t0 = performance.now();
    const tick = (t) => {
      const p = Math.min(1, (t - t0) / 1100);
      setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, active]);
  return v;
}

// One card at a time, slide left for the next (Spark's request — stacked
// sections made the page very long). Native scroll-snap keeps the swipe
// smooth on phones; arrows/dots cover desktop. Used by features, recent
// checks, score bands, steps and FAQs so every section slides the same way.
function CardSlider({ count, ariaLabel, prevLabel, nextLabel, chooseLabel, hint, itemLabels = [], trackClass = "", children }) {
  const track = useRef(null);
  const [idx, setIdx] = useState(0);
  const step = () => {
    const el = track.current, card = el?.firstElementChild;
    if (!el || !card) return 0;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 18;
    return card.offsetWidth + gap;
  };
  useEffect(() => { setIdx((i) => Math.min(i, Math.max(0, count - 1))); }, [count]);
  const onScroll = () => {
    const el = track.current, s = step();
    if (el && s) setIdx(Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / s))));
  };
  const slide = (dir) => { const el = track.current, s = step(); if (el && s) el.scrollBy({ left: dir * s, behavior: "smooth" }); };
  const go = (i) => { const el = track.current, s = step(); if (el && s) el.scrollTo({ left: i * s, behavior: "smooth" }); };
  return (
    <div className="sliderWrap">
      <div className={`sliderTrack ${trackClass}`} ref={track} onScroll={onScroll} role="region" aria-label={ariaLabel}>
        {children}
      </div>
      {count > 1 && (
        <>
          <div className="sliderControls">
            <button type="button" className="sliderBtn" onClick={() => slide(-1)} disabled={idx === 0} aria-label={prevLabel}>←</button>
            <div className="sliderDots" role="tablist" aria-label={chooseLabel}>
              {Array.from({ length: count }, (_, i) => (
                <button key={i} type="button" role="tab" aria-selected={idx === i}
                  className={idx === i ? "sliderDot on" : "sliderDot"} onClick={() => go(i)}
                  aria-label={itemLabels[i] ? `${i + 1}: ${itemLabels[i]}` : `${i + 1} / ${count}`} />
              ))}
            </div>
            <span className="sliderCount" aria-hidden="true">{idx + 1} / {count}</span>
            <button type="button" className="sliderBtn" onClick={() => slide(1)} disabled={idx === count - 1} aria-label={nextLabel}>→</button>
          </div>
          <p className="sliderHint">{hint}</p>
        </>
      )}
    </div>
  );
}

export default function Home() {
  const input = useRef(null), out = useRef(null), fileRef = useRef(null);
  const [drag, setDrag] = useState(false), [step, setStep] = useState(0), [error, setError] = useState("");
  const [picked, setPicked] = useState(null), [res, setRes] = useState(null);
  const [filter, setFilter] = useState("all"), [lightbox, setLightbox] = useState(null);
  const [history, setHistory] = useState([]), [toast, setToast] = useState(""), [dims, setDims] = useState(null);
  const [modelStatus, setModelStatus] = useState("");
  const [lang, setLang] = useState("en");
  const [installEvt, setInstallEvt] = useState(null);
  const [mode, setMode] = useState("photo");
  const [shotStatus, setShotStatus] = useState("");
  const totalSteps = mode === "shot" ? 5 : 4;
  const busy = step > 0 && step <= totalSteps;
  const [platform, setPlatform] = useState(null);
  const t = T[lang];
  const sh = SHOT[lang];
  const guide = GUIDE[lang];
  const lib = LIB[lang];
  const features = lang === "hi" ? FEATURES_HI : FEATURES;
  const steps = lang === "hi" ? STEPS_HI : STEPS;
  const faqs = lang === "hi" ? FAQS_HI : FAQS;
  const scoreShown = useCountUp(res?.report.score ?? 0, !!res);
  // Slider labels in the current language: sliderText("feature", "सुविधा")
  const sliderText = (en, hi) => lang === "hi" ? {
    ariaLabel: `${hi} — अगला देखने के लिए स्लाइड करो`,
    prevLabel: `पिछला ${hi}`, nextLabel: `अगला ${hi}`, chooseLabel: `${hi} चुनो`,
    hint: `अगला देखने के लिए कार्ड को बाईं ओर स्लाइड करो`,
  } : {
    ariaLabel: `${en} — slide sideways for the next one`,
    prevLabel: `Previous ${en}`, nextLabel: `Next ${en}`, chooseLabel: `Choose a ${en}`,
    hint: `Slide the card left to see the next ${en}`,
  };

  useEffect(() => {
    // Android visitors get the real APK as the primary action; desktop keeps
    // the PWA install prompt and iPhone keeps the Add to Home Screen hint.
    // Inside the wrapper app (WebView) or an installed PWA, show neither.
    const ua = navigator.userAgent || "";
    setPlatform({
      android: /Android/i.test(ua),
      ios: /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1),
      inApp: /;\s*wv[;)]/.test(ua) || matchMedia("(display-mode: standalone)").matches || navigator.standalone === true,
    });
    try { setHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]")); } catch { setHistory([]); }
    try { const saved = localStorage.getItem("chiefjaggu-lang"); if (saved === "hi" || saved === "en") setLang(saved); } catch {}
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const onInstall = (e) => { e.preventDefault(); setInstallEvt(e); };
    addEventListener("beforeinstallprompt", onInstall);
    const els = document.querySelectorAll(".reveal");
    const io = new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add("in")), { threshold: 0, rootMargin: "0px 0px -40px 0px" });
    els.forEach((el) => io.observe(el));
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tilts = reduce ? [] : [...document.querySelectorAll(".tilt")];
    const onMove = (e) => {
      const el = e.currentTarget, r = el.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
      el.style.transform = `perspective(900px) rotateX(${(-y * 7).toFixed(2)}deg) rotateY(${(x * 9).toFixed(2)}deg) translateY(-4px)`;
    };
    const onLeave = (e) => { e.currentTarget.style.transform = ""; };
    tilts.forEach((el) => { el.addEventListener("pointermove", onMove); el.addEventListener("pointerleave", onLeave); });
    return () => { removeEventListener("beforeinstallprompt", onInstall); io.disconnect(); tilts.forEach((el) => { el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerleave", onLeave); }); };
  }, []);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2600); };

  const switchLang = (l) => { setLang(l); try { localStorage.setItem("chiefjaggu-lang", l); } catch {} };
  async function installApp() {
    if (!installEvt) return;
    installEvt.prompt();
    try { await installEvt.userChoice; } catch {}
    setInstallEvt(null);
  }

  const acceptFile = useCallback((file) => {
    if (!file) return;
    setError(""); setRes(null); setStep(0); setDims(null);
    if (mode === "shot" && !file.type.startsWith("image/")) {
      setPicked(null); fileRef.current = null;
      setError(lang === "hi" ? "स्क्रीनशॉट जाँच के लिए फ़ोटो डालो — वीडियो के लिए फ़ोटो/वीडियो जाँच चुनो।" : "The screenshot check needs a photo. For a video, choose the photo / video check.");
      return;
    }
    if (!/^(image|video)\//.test(file.type)) {
      setPicked(null); fileRef.current = null;
      setError(`“${file.name}” isn't a photo or video. Try a JPG, PNG, WebP, MP4, MOV or WebM file.`);
      return;
    }
    if (file.size > 250 * 1e6) { setError("That file is over 250 MB — too large to check smoothly in a browser tab."); return; }
    fileRef.current = file;
    setPicked((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return { url: URL.createObjectURL(file), video: file.type.startsWith("video/"), name: file.name, size: file.size, type: file.type };
    });
  }, [mode, lang]);

  useEffect(() => {
    const onPaste = (e) => {
      const f = [...(e.clipboardData?.files || [])][0];
      if (f) { e.preventDefault(); acceptFile(f); showToast("Pasted from clipboard — press Check file"); }
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, [acceptFile]);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && setLightbox(null);
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  function clearFile() {
    if (picked) URL.revokeObjectURL(picked.url);
    fileRef.current = null;
    setPicked(null); setRes(null); setError(""); setStep(0); setDims(null);
  }

  // Runs entirely in the browser — this is what the FoldSend button sends.
  async function runAnalysis() {
    const file = fileRef.current;
    if (!file) throw new Error("No file selected");
    setError(""); setRes(null); setFilter("all");
    const isVideo = file.type.startsWith("video/");
    try {
      setStep(1);
      const meta = await analyzeFile(file);
      setStep(2);
      const px = isVideo ? await analyzeVideoFile(file) : await analyzeImageFile(file);
      // Screenshot mode reads the words BEFORE the AI model runs, and frees
      // any model session left over from an earlier check first. The OCR
      // worker and the ONNX model are both heavy WASM engines; running
      // them one after the other (never alive together) keeps peak memory
      // down on phones, where the overlap can crash the whole tab.
      let shotText = null, ocrError = false;
      if (mode === "shot" && !isVideo) {
        setStep(3);
        try {
          const { releaseModelSession } = await import("../lib/model");
          await releaseModelSession();
          const { readScreenshotText } = await import("../lib/screenshot");
          const ocr = await readScreenshotText(file, (pct) => {
            setShotStatus(pct < 0 ? sh.progressReadDl : `${sh.progressRead}… ${pct}%`);
          });
          shotText = ocr.text;
        } catch { ocrError = true; }
        setShotStatus("");
      }
      setStep(mode === "shot" && !isVideo ? 4 : 3);
      setModelStatus("Loading AI model (first time only, about 23 MB)…");
      let model;
      try {
        const { runModelCheck } = await import("../lib/model");
        model = await runModelCheck(file, isVideo, ({ phase, percent }) => {
          if (phase === "download") setModelStatus(`Downloading AI model (first time only)… ${percent}%`);
          else if (phase === "cached" || phase === "loading") setModelStatus("Loading AI model…");
          else if (phase === "running") setModelStatus(isVideo ? "AI model checking a video frame…" : "AI model checking the picture…");
        }, meta.facts);
      } catch {
        model = { error: true }; // fall back to metadata + pixel checks
      }
      setModelStatus("");
      setStep(totalSteps);
      await new Promise((r) => setTimeout(r, 350));
      const report = buildReport(meta, px, isVideo, model);
      let shot = null;
      if (mode === "shot" && !isVideo) {
        const { analyzeForward } = await import("../lib/screenshot");
        shot = { ...analyzeForward(shotText || "", report), ocrError };
      }
      const result = { report, px, facts: meta.facts, video: isVideo, at: Date.now(), shot };
      setRes(result);
      setStep(totalSteps + 1);
      const entry = {
        name: meta.facts.name, type: meta.facts.type, size: meta.facts.size,
        w: meta.facts.w, h: meta.facts.h, d: meta.facts.d, video: isVideo, at: result.at,
        score: report.score, levelId: report.level.id, label: report.level.label,
        text: report.level.text, confidence: report.confidence, count: report.count,
        next: report.next, checks: report.checks, shot,
      };
      setHistory((old) => {
        const nextHist = [entry, ...old].slice(0, 8);
        try { localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHist)); } catch {}
        return nextHist;
      });
      setTimeout(() => out.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 650);
    } catch (e) {
      setStep(0);
      setError("We couldn't read this file. Try another copy of it, then press Try again.");
      throw e;
    }
  }

  function openHistory(entry) {
    clearFile();
    setRes({
      report: {
        score: entry.score, confidence: entry.confidence, count: entry.count, next: entry.next,
        checks: entry.checks, level: LEVELS.find((l) => l.id === entry.levelId) || LEVELS[2],
      },
      px: null, video: entry.video, at: entry.at, fromHistory: true,
      facts: { name: entry.name, type: entry.type, size: entry.size, w: entry.w, h: entry.h, d: entry.d },
      shot: entry.shot || null,
    });
    setStep(6); setFilter("all");
    setTimeout(() => out.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 100);
  }

  function clearHistory() {
    setHistory([]);
    try { localStorage.removeItem(HISTORY_KEY); } catch {}
    showToast("History cleared");
  }

  const r = res?.report, f = res?.facts;
  const summaryText = useMemo(() => {
    if (!r || !f) return "";
    const lines = [
      `ChiefJaggu report — ${f.name}`,
      `Verdict: ${r.level.label} (AI score ${r.score}/100, confidence ${r.confidence}, ${r.count} checks)`,
      r.level.text, "",
      ...r.checks.map((c) => `${c.state === "flag" ? "[AI]" : c.state === "ok" ? "[Real]" : "[Neutral]"} ${c.title} — ${c.plain}`),
      ...(res.shot ? ["", `Forward advice: ${SHOT.en.decisions[res.shot.decision][0]}`,
        ...res.shot.reasons.map((x) => `- ${SHOT.en.reasons[x.id][0]}: ${SHOT.en.reasons[x.id][1].replace("{d}", x.detail)}`)] : []),
      "", `What to do next: ${r.next}`,
      "Checked locally in the browser with ChiefJaggu. Not a guarantee — metadata can be stripped or forged.",
    ];
    return lines.join("\n");
  }, [r, f, res]);

  async function copySummary() {
    try { await navigator.clipboard.writeText(summaryText); showToast("Report copied to clipboard"); }
    catch { showToast("Copy failed — your browser blocked it"); }
  }
  function download(kind) {
    const body = kind === "json"
      ? JSON.stringify({ file: f, verdict: r.level.label, score: r.score, confidence: r.confidence, checks: r.checks, forwardAdvice: res.shot || undefined, next: r.next, checkedAt: new Date(res.at).toISOString() }, null, 2)
      : summaryText;
    const url = URL.createObjectURL(new Blob([body], { type: kind === "json" ? "application/json" : "text/plain" }));
    const a = document.createElement("a");
    a.href = url; a.download = `chiefjaggu-report.${kind}`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast(`Report downloaded (.${kind})`);
  }
  async function shareReport() {
    if (navigator.share) {
      try { await navigator.share({ title: "ChiefJaggu report", text: summaryText }); } catch {}
    } else copySummary();
  }

  async function shareCard() {
    try {
      const { makeShareCard } = await import("../lib/shareCard");
      const label = lang === "hi" ? LEVELS_HI[r.level.id].label : r.level.label;
      const reason = lang === "hi" ? LEVELS_HI[r.level.id].text : r.level.text;
      const blob = await makeShareCard({
        score: r.score, label, reason,
        thumbUrl: picked && !res.fromHistory ? picked.url : null,
        video: res.video,
      });
      const file = new File([blob], "chiefjaggu-card.png", { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: "ChiefJaggu", text: "Photo asli hai ya AI? Chief bata dega. chiefjaggu.mespark.in" });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url; a.download = "chiefjaggu-card.png"; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        showToast(t.cardMade);
      }
    } catch { showToast(t.cardFail); }
  }

  const counts = useMemo(() => ({
    all: r?.checks.length || 0,
    flag: r?.checks.filter((c) => c.state === "flag").length || 0,
    ok: r?.checks.filter((c) => c.state === "ok").length || 0,
    info: r?.checks.filter((c) => c.state === "info").length || 0,
  }), [r]);
  const visibleChecks = r ? r.checks.filter((c) => filter === "all" || c.state === filter) : [];
  const maps = res?.px ? [
    { src: res.px.maps.noise, title: t.maps[0][0], cap: t.maps[0][1] },
    { src: res.px.maps.spectrum, title: t.maps[1][0], cap: t.maps[1][1] },
    ...(res.px.ela ? [{ src: res.px.ela.url, title: t.maps[2][0], cap: t.maps[2][1] }] : []),
  ] : [];
  const gaugeArc = Math.PI * 80;

  return (
    <main>
      <section className="hero">
        <div className="heroGlow" aria-hidden="true" />
        <header className="topbar">
          <p className="brand"><img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu</p>
          <div className="topActions">
          <p className="privacyPill">{t.privacyPill}</p>
          {platform && !platform.inApp && platform.android ? (
            <div className="installWrap">
              <a className="installBtn" href="/download/apk" download="ChiefJaggu.apk">{t.downloadApp}</a>
              <p className="installNote">{t.apkNote}</p>
            </div>
          ) : platform && !platform.inApp && installEvt ? (
            <button type="button" className="installBtn" onClick={installApp}>{t.install}</button>
          ) : null}
          <div className="langToggle" role="group" aria-label="Language / भाषा">
            <button type="button" className={lang === "en" ? "on" : ""} onClick={() => switchLang("en")}>EN</button>
            <button type="button" className={lang === "hi" ? "on" : ""} onClick={() => switchLang("hi")}>हिं</button>
          </div>
        </div>
        </header>
        <div className="heroGrid">
          <div className="heroText">
            <p className="badge">{t.badge}</p>
            <h1>{t.h1a}<br /><span className="serifAccent">{t.h1b}</span></h1>
            <p className="lead">{t.lead}</p>
            <ul className="chips" aria-label="What ChiefJaggu checks">
              {t.chips.map((c) => <li key={c}>{c}</li>)}
            </ul>
            <a className="locBtn" href="/location">
              <span className="locBtnIcon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-5.5-7-11a7 7 0 1114 0c0 5.5-7 11-7 11z" /><circle cx="12" cy="10" r="2.6" /></svg>
              </span>
              <span className="locBtnText"><strong>{LOC[lang].homeBtn}</strong><small>{LOC[lang].homeBtnSub}</small></span>
              <span className="locBtnArrow" aria-hidden="true">→</span>
            </a>
            <div className="heroStats" aria-label="ChiefJaggu at a glance">
              <div><strong>3</strong><span>{t.stats[0]}</span></div>
              <div><strong>0</strong><span>{t.stats[1]}</span></div>
              <div><strong>100%</strong><span>{t.stats[2]}</span></div>
              <div><strong>EN + हिं</strong><span>{t.stats[3]}</span></div>
            </div>
            <ol className="miniSteps">
              {steps.map(([n, tt, d]) => (
                <li key={n}><span className="stepNum">{n}</span><div><strong>{tt}</strong><p>{d}</p></div></li>
              ))}
            </ol>
          </div>

          <div className="uploadCard">
            <div className="modeToggle" role="group" aria-label="Choose what to check">
              <button type="button" className={mode === "photo" ? "on" : ""} disabled={busy}
                onClick={() => setMode("photo")}>{sh.modePhoto}</button>
              <button type="button" className={mode === "shot" ? "on" : ""} disabled={busy}
                onClick={() => { setMode("shot"); if (picked?.video) clearFile(); }}>{sh.modeShot}</button>
            </div>
            <p className="modeSub">{mode === "shot" ? sh.modeShotSub : sh.modePhotoSub}</p>
            <div
              className={`drop ${drag ? "over" : ""} ${picked ? "hasFile" : ""}`}
              role="button" tabIndex={0}
              aria-label={picked ? "Change the selected file" : "Choose a photo or video to check"}
              onClick={() => !busy && input.current.click()}
              onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !busy) { e.preventDefault(); input.current.click(); } }}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); if (!busy) acceptFile(e.dataTransfer.files[0]); }}
            >
              {picked ? (
                <div className="previewWrap">
                  {picked.video
                    ? <video src={picked.url} controls playsInline preload="metadata"
                        onLoadedMetadata={(e) => setDims(`${e.target.videoWidth} × ${e.target.videoHeight} · ${e.target.duration?.toFixed(1)} s`)} />
                    : <img src={picked.url} alt="Preview of the file you selected"
                        onLoad={(e) => setDims(`${e.target.naturalWidth} × ${e.target.naturalHeight}`)} />}
                  <div className="fileMeta">
                    <strong title={picked.name}>{picked.name}</strong>
                    <span>{fmt(picked.size)} · {picked.type}{dims ? ` · ${dims}` : ""}</span>
                  </div>
                </div>
              ) : (
                <>
                  <span className="dropIcon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 16V4m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" /></svg>
                  </span>
                  <p className="big">{drag ? t.dropDrag : mode === "shot" ? sh.dropBigShot : t.dropBig}</p>
                  <p className="sub">{t.dropSub1}<br />{mode === "shot" ? sh.dropSubShot : t.dropSub2}</p>
                </>
              )}
              <input ref={input} type="file" accept={mode === "shot" ? "image/*" : "image/*,video/*"} className="fileInput" aria-label="Choose a photo or video"
                onChange={(e) => { acceptFile(e.target.files[0]); e.target.value = ""; }} />
            </div>

            {step > 0 && (
              <ol className="progress" aria-label="Analysis progress">
                {[t.progress[0], picked?.video ? t.progress[2] : t.progress[1],
                  ...(mode === "shot" ? [shotStatus || sh.progressRead] : []),
                  modelStatus || t.progress[3], t.progress[4]].map((label, i) => (
                  <li key={i} className={step > i + 1 ? "done" : step === i + 1 ? "active" : ""}>
                    <span className="pDot" aria-hidden="true">{step > i + 1 ? "✓" : i + 1}</span>{label}
                  </li>
                ))}
              </ol>
            )}

            <div className="uploadActions">
              <FoldSend
                onSend={runAnalysis}
                onError={() => {}}
                label={t.check} pendingLabel={t.checking} successLabel={t.done} retryLabel={t.retry}
                background="#242426" color="#fafafa" successColor="#8cd8b6" errorColor="#f29b91"
                width={166} height={50} radius={15} foldDuration={480} flightDuration={570} resetDelay={1700}
                disabled={!picked || busy}
              />
              {picked && !busy && (
                <>
                  <button type="button" className="ghostBtn" onClick={() => input.current.click()}>{t.change}</button>
                  <button type="button" className="ghostBtn danger" onClick={clearFile}>{t.remove}</button>
                </>
              )}
            </div>
            <p className="privacyNote" role="status">
              {busy ? t.noteBusy : picked ? t.noteReady : t.noteIdle}
            </p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </div>
      </section>

      {history.length > 0 && (
        <section className="section historySec" aria-label="Recent checks">
          <div className="secHead">
            <h2>{t.recent}</h2>
            <button type="button" className="ghostBtn dark" onClick={clearHistory}>{t.clearHistory}</button>
          </div>
          <p className="secSub">{t.recentSub}</p>
          <CardSlider count={history.length} trackClass="historyList"
            {...sliderText("recent check", "हाल की जाँच")} itemLabels={history.map((h) => h.name)}>
            {history.map((h, i) => (
              <div key={h.at + "-" + i} className="historySlide">
                <button type="button" className="historyItem" onClick={() => openHistory(h)}>
                  <span className={`scoreDot ${h.score >= 60 ? "ai" : h.score <= 39 ? "real" : "mid"}`}>{h.score}</span>
                  <span className="hMeta"><strong title={h.name}>{h.name}</strong>
                    <small>{lang === "hi" && LEVELS_HI[h.levelId] ? LEVELS_HI[h.levelId].label : h.label} · {new Date(h.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small></span>
                  <span className="hArrow" aria-hidden="true">→</span>
                </button>
              </div>
            ))}
          </CardSlider>
        </section>
      )}

      {r && (
        <section className="section results" ref={out} aria-live="polite">
          <p className="badge dark">{res.fromHistory ? t.savedReport : t.yourReport}</p>
          {res.shot && (
            <div className={`shotPanel ${res.shot.decision}`}>
              <p className="shotKicker">{sh.title}</p>
              <h2>{sh.decisions[res.shot.decision][0]}</h2>
              <p className="shotLead">{sh.decisions[res.shot.decision][1]}</p>
              {res.shot.ocrError && <p className="shotNote">{sh.ocrFail}</p>}
              {!res.shot.ocrError && !res.shot.readable && <p className="shotNote">{sh.noText}</p>}
              <h3>{sh.reasonsTitle}</h3>
              <ul className="checkGrid shotReasons">
                {res.shot.reasons.map((x) => (
                  <li key={x.id} className={`checkCard ${x.state}`}>
                    <span className="checkIcon" aria-hidden="true">{x.state === "flag" ? "!" : x.state === "ok" ? "✓" : "i"}</span>
                    <div><strong>{sh.reasons[x.id][0]}</strong>
                      <p>{sh.reasons[x.id][1].replace("{d}", x.detail)}</p></div>
                  </li>
                ))}
              </ul>
              {res.shot.readable && (
                <details className="shotText">
                  <summary>{sh.textTitle}</summary>
                  <p className="shotNote">{sh.textNote}</p>
                  <pre>{res.shot.text}</pre>
                </details>
              )}
              <div className="canGrid">
                <div><h4>✓ {lang === "hi" ? "यह कर सकती है" : "It can"}</h4>
                  <ul>{sh.can.map((c) => <li key={c}>{c}</li>)}</ul></div>
                <div><h4>✕ {lang === "hi" ? "यह नहीं कर सकती" : "It cannot"}</h4>
                  <ul>{sh.cannot.map((c) => <li key={c}>{c}</li>)}</ul></div>
              </div>
            </div>
          )}
          <div className="verdictRow">
            <div className="thumbCard">
              {picked && !res.fromHistory
                ? (picked.video ? <video src={picked.url} controls playsInline /> : <img src={picked.url} alt="The file you checked" />)
                : <div className="thumbPlaceholder" aria-hidden="true">{res.video ? "VIDEO" : "PHOTO"}</div>}
              <p className="thumbName" title={f.name}>{f.name}</p>
            </div>
            <div className="verdict">
              <div className="gaugeWrap">
                <svg className="gauge" viewBox="0 0 200 112" role="img" aria-label={`AI score ${r.score} out of 100. ${r.level.label}`}>
                  <defs>
                    <linearGradient id="gaugeGrad" x1="0" x2="1">
                      <stop offset="0%" stopColor="#1B7F5C" /><stop offset="50%" stopColor="#FFB224" /><stop offset="100%" stopColor="#E5484D" />
                    </linearGradient>
                  </defs>
                  <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="#E3E8F5" strokeWidth="16" strokeLinecap="round" />
                  <path d="M20 100 A80 80 0 0 1 180 100" fill="none" stroke="url(#gaugeGrad)" strokeWidth="16" strokeLinecap="round"
                    strokeDasharray={gaugeArc} strokeDashoffset={gaugeArc * (1 - scoreShown / 100)} />
                </svg>
                <div className="gaugeText"><strong>{scoreShown}</strong><span>{t.aiScore}</span></div>
              </div>
              <h2>{lang === "hi" ? LEVELS_HI[r.level.id].label : r.level.label}</h2>
              <p className="vtext">{lang === "hi" ? LEVELS_HI[r.level.id].text : r.level.text}</p>
              <div className="scale" aria-hidden="true">
                <ol>{LEVELS.map((l) => <li key={l.id} className={l.id === r.level.id ? "on" : ""}>{lang === "hi" ? LEVELS_HI[l.id].label : l.label}</li>)}</ol>
              </div>
              <div className="statRow">
                <div><span>{t.confidence}</span><strong>{lang === "hi" ? CONF_HI[r.confidence] : r.confidence}</strong></div>
                <div><span>{t.checksRun}</span><strong>{r.count}</strong></div>
                <div><span>{t.pointsAi}</span><strong>{counts.flag}</strong></div>
                <div><span>{t.pointsReal}</span><strong>{counts.ok}</strong></div>
              </div>
              <p className="next"><strong>{t.next}</strong> {r.next}</p>
              <div className="reportActions">
                <button type="button" className="actionBtn primary" onClick={shareCard}>{t.shareCard}</button>
                <button type="button" className="actionBtn" onClick={copySummary}>{t.copy}</button>
                <button type="button" className="actionBtn" onClick={() => download("txt")}>Download .txt</button>
                <button type="button" className="actionBtn" onClick={() => download("json")}>Download .json</button>
                <button type="button" className="actionBtn" onClick={shareReport}>{t.share}</button>
                <button type="button" className="actionBtn" onClick={() => { clearFile(); scrollTo({ top: 0, behavior: "smooth" }); }}>{t.another}</button>
              </div>
            </div>
          </div>

          <h3>{t.why}</h3>
          <div className="tabs" role="tablist" aria-label="Filter checks">
            {[["all", t.tabs[0]], ["flag", t.tabs[1]], ["ok", t.tabs[2]], ["info", t.tabs[3]]].map(([k, label]) => (
              <button key={k} type="button" role="tab" aria-selected={filter === k}
                className={filter === k ? "tab on" : "tab"} onClick={() => setFilter(k)}>
                {label} <span>{counts[k]}</span>
              </button>
            ))}
          </div>
          {visibleChecks.length ? (
            <ul className="checkGrid">
              {visibleChecks.map((c, i) => (
                <li key={i} className={`checkCard ${c.state}`}>
                  <span className="checkIcon" aria-hidden="true">{c.state === "flag" ? "!" : c.state === "ok" ? "✓" : "i"}</span>
                  <div><strong>{c.title}</strong><p>{c.plain}</p></div>
                </li>
              ))}
            </ul>
          ) : <p className="secSub">{t.noChecks}</p>}

          {maps.length > 0 && (
            <>
              <h3>{t.pixelsTitle}</h3>
              <p className="secSub">{t.pixelsSub}</p>
              <div className="figs">
                {maps.map((m) => (
                  <figure key={m.title}>
                    <button type="button" className="mapBtn" onClick={() => setLightbox(m)} aria-label={`Enlarge ${m.title}`}>
                      <img src={m.src} alt={m.title} />
                      <span className="zoomHint" aria-hidden="true">⤢</span>
                    </button>
                    <figcaption><strong>{m.title}.</strong> {m.cap}</figcaption>
                  </figure>
                ))}
              </div>
            </>
          )}

          <h3>{t.about}</h3>
          <dl className="factsGrid">
            <div><dt>{t.facts[0]}</dt><dd>{f.name}</dd></div>
            <div><dt>{t.facts[1]}</dt><dd>{f.type}</dd></div>
            <div><dt>{t.facts[2]}</dt><dd>{fmt(f.size)}</dd></div>
            {f.w ? <div><dt>{t.facts[3]}</dt><dd>{f.w} × {f.h}</dd></div> : null}
            {f.d ? <div><dt>{t.facts[4]}</dt><dd>{num(f.d, 1)} s</dd></div> : null}
            {res.px && <>
              <div><dt>{t.facts[5]}</dt><dd>{num(res.px.sigma)}</dd></div>
              <div><dt>{t.facts[6]}</dt><dd>{num(res.px.cv)}</dd></div>
              <div><dt>{t.facts[7]}</dt><dd>{res.px.peaks}</dd></div>
              <div><dt>{t.facts[8]}</dt><dd>{num(res.px.maxZ, 1)}</dd></div>
              {res.px.ela ? <div><dt>{t.facts[9]}</dt><dd>{num(res.px.ela.ratio, 1)}</dd></div> : null}
              {res.px.frames ? <div><dt>{t.facts[10]}</dt><dd>{res.px.frames}</dd></div> : null}
              {typeof res.px.tcv === "number" ? <div><dt>{t.facts[11]}</dt><dd>{num(res.px.tcv)}</dd></div> : null}
            </>}
            <div><dt>{t.facts[12]}</dt><dd>{new Date(res.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</dd></div>
          </dl>
        </section>
      )}

      <section className="section reveal" aria-label="Features">
        <p className="badge dark">{t.featBadge}</p>
        <h2 className="secTitle">{t.featTitle}</h2>
        <p className="secSub">{t.featSub}</p>
        <CardSlider count={features.length} trackClass="featureGrid"
          {...sliderText("feature", "सुविधा")} itemLabels={features.map(([tt]) => tt)}>
          {features.map(([tt, d, path], i) => (
            <article key={tt} className="featureCard" aria-label={`${i + 1} / ${features.length}: ${tt}`}>
              <span className="featureIcon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
              </span>
              <h3>{tt}</h3><p>{d}</p>
            </article>
          ))}
        </CardSlider>
      </section>

      <section className="section reveal" aria-label="Understand your result">
        <p className="badge dark">{guide.badge}</p>
        <h2 className="secTitle">{guide.title}</h2>
        <p className="secSub">{guide.sub}</p>
        <CardSlider count={guide.bands.length} trackClass="bandGrid"
          {...sliderText("score band", "स्कोर श्रेणी")} itemLabels={guide.bands.map(([range, label]) => `${range} ${label}`)}>
          {guide.bands.map(([range, label, desc], i) => (
            <article key={range} className={`bandCard band${i}`}>
              <strong className="bandRange">{range}</strong>
              <h3>{label}</h3><p>{desc}</p>
            </article>
          ))}
        </CardSlider>
        <div className="limitsCard">
          <h3>{guide.confTitle}</h3>
          <p>{guide.conf}</p>
        </div>
        <div className="limitsCard shotLimits">
          <h3>{sh.canTitle}</h3>
          <div className="canGrid">
            <div><h4>✓ {lang === "hi" ? "यह कर सकती है" : "It can"}</h4>
              <ul>{sh.can.map((c) => <li key={c}>{c}</li>)}</ul></div>
            <div><h4>✕ {lang === "hi" ? "यह नहीं कर सकती" : "It cannot"}</h4>
              <ul>{sh.cannot.map((c) => <li key={c}>{c}</li>)}</ul></div>
          </div>
        </div>
      </section>

      <section className="section reveal" aria-label="How it works">
        <p className="badge dark">{t.howBadge}</p>
        <h2 className="secTitle">{t.howTitle}</h2>
        <CardSlider count={steps.length} trackClass="howGrid"
          {...sliderText("step", "कदम")} itemLabels={steps.map(([, tt]) => tt)}>
          {steps.map(([n, tt, d]) => (
            <article key={n} className="howCard"><span className="howNum">{n}</span><h3>{tt}</h3><p>{d}</p></article>
          ))}
        </CardSlider>
        <div className="limitsCard">
          <h3>{t.limitsTitle}</h3>
          <p>{t.limits}</p>
        </div>
      </section>

      <section className="section reveal" aria-label="Developer library">
        <p className="badge dark">{lib.badge}</p>
        <h2 className="secTitle">{lib.title}</h2>
        <p className="secSub">{lib.sub}</p>
        <div className="libCard">
          <pre className="libCode" aria-label="Code example">{`import { checkPhoto } from "chiefjaggu";

const result = await checkPhoto(file);
console.log(result.score);   // 0-100, higher = more likely AI
console.log(result.verdict); // "real" ... "ai"`}</pre>
          <ul className="libPoints">
            {lib.points.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <h3>{lib.getTitle}</h3>
          <p>{lib.get}</p>
          <a className="libLink" href="https://www.npmjs.com/package/chiefjaggu" target="_blank" rel="noopener noreferrer">{lib.npmLink} →</a>
          <a className="libLink" href="https://github.com/mespark/chiefjaggu/tree/main/library" target="_blank" rel="noopener noreferrer">{lib.link} →</a>
        </div>
      </section>

      <section className="section reveal faqSec" aria-label="Questions">
        <p className="badge dark">{t.faqBadge}</p>
        <h2 className="secTitle">{t.faqTitle}</h2>
        <CardSlider count={faqs.length} trackClass="faqList"
          {...sliderText("question", "सवाल")} itemLabels={faqs.map(([q]) => q)}>
          {faqs.map(([q, a]) => (
            <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>
          ))}
        </CardSlider>
      </section>

      <footer className="footer">
        <p className="brand"><img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu</p>
        <p>{t.footer}</p>
        {platform?.ios && !platform.inApp && <p className="iosHint">{t.iosHint}</p>}
        <p className="madeBy">Made by <a href="https://mespark.in" target="_blank" rel="noopener noreferrer">Spark</a></p>
      </footer>

      {lightbox && (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label={lightbox.title} onClick={() => setLightbox(null)}>
          <figure onClick={(e) => e.stopPropagation()}>
            <img src={lightbox.src} alt={lightbox.title} />
            <figcaption><strong>{lightbox.title}.</strong> {lightbox.cap}</figcaption>
            <button type="button" className="lightboxClose" onClick={() => setLightbox(null)} aria-label="Close enlarged map">✕</button>
          </figure>
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
