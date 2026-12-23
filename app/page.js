"use client";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { analyzeFile } from "../lib/analyze";
import { analyzeImageFile, analyzeVideoFile } from "../lib/pixels";
import { buildReport, LEVELS } from "../lib/verdict";
import FoldSend from "../components/FoldSend";
import { LOGO } from "../lib/logo";

const Scene = dynamic(() => import("./Scene"), { ssr: false });
const HISTORY_KEY = "spitejom-history-v1";
const fmt = (n) =>
  n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? Math.max(1, Math.round(n / 1e3)) + " KB" : n + " B";
const num = (v, d = 2) => (typeof v === "number" && isFinite(v) ? v.toFixed(d) : "—");

const FEATURES = [
  ["Metadata scan", "Reads embedded data for AI tool names like Midjourney, DALL·E, ComfyUI and more.", "M4 7h16M4 12h16M4 17h10"],
  ["C2PA + IPTC labels", "Detects Content Credentials and the IPTC “AI-generated” digital source label.", "M12 3l7 3v5c0 5-3.5 8-7 10-3.5-2-7-5-7-10V6l7-3z"],
  ["Camera grain", "Measures sensor-like noise. Real cameras leave grain; AI images are often too smooth.", "M5 5h.01M12 5h.01M19 5h.01M5 12h.01M12 12h.01M19 12h.01M5 19h.01M12 19h.01M19 19h.01"],
  ["FFT pattern map", "A frequency analysis hunts for repeating patterns left by AI upscaling.", "M4 18V9M9 18V5M14 18v-8M19 18V7"],
  ["ELA edit map", "Error-level analysis shows areas that compress differently — a sign of editing.", "M4 4h7v7H4zM13 13h7v7h-7zM13 4h7v7h-7zM4 13h7v7H4z"],
  ["Video frame check", "Samples 6 frames and compares grain steadiness across the clip.", "M4 6h13v12H4zM17 10l4-2v8l-4-2"],
  ["AI model check", "A small open-source detection model runs in your browser. Strong on fully AI-generated images; weak on light AI edits of real photos, and the report says so.", "M12 3a5 5 0 015 5c2 .6 3 2 3 4a5 5 0 01-5 5h-6a5 5 0 01-5-5c0-2 1-3.4 3-4a5 5 0 015-5z"],
];
const STEPS = [
  ["1", "Drop your file", "Drag it in, tap to choose, or paste with Ctrl+V. Photo or video, both work."],
  ["2", "Press Check file", "The paper plane folds, flies, and the analysis runs right here in your browser."],
  ["3", "Read the verdict", "A score, plain-language reasons, pixel maps and a shareable report."],
];
const FAQS = [
  ["Is my file uploaded anywhere?", "No. Every check — metadata, pixels, the AI model, verdict — runs locally in your browser tab. The AI model itself (about 23 MB) downloads once on your first check and is then kept in your browser; your photo or video never leaves the device. Close the tab and the file is gone. Only a small summary (file name, score, date) is kept in your browser's local history, and you can clear it any time."],
  ["Can ChiefJaggu prove a photo is real?", "No tool can. Metadata can be stripped or forged, and screenshots or forwarded copies lose most clues. ChiefJaggu shows you the evidence it found and says how confident it is — treat “Likely real” as a good sign, never a guarantee."],
  ["Why does a real photo sometimes score as AI?", "Heavy filters, beauty mode, aggressive compression or AI upscaling of a real photo can all remove camera grain and add artificial patterns. That is why the report lists every check separately instead of only giving a number."],
  ["Which files work best?", "Original files straight from a camera, phone or generator. JPG, PNG and WebP photos, and MP4, MOV or WebM videos. Images under 256 × 256 pixels skip the pixel checks."],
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

export default function Home() {
  const input = useRef(null), out = useRef(null), fileRef = useRef(null);
  const [drag, setDrag] = useState(false), [step, setStep] = useState(0), [error, setError] = useState("");
  const [picked, setPicked] = useState(null), [res, setRes] = useState(null), [terrain, setTerrain] = useState(null);
  const [filter, setFilter] = useState("all"), [lightbox, setLightbox] = useState(null);
  const [history, setHistory] = useState([]), [toast, setToast] = useState(""), [dims, setDims] = useState(null);
  const busy = step > 0 && step < 5;
  const [modelStatus, setModelStatus] = useState("");
  const scoreShown = useCountUp(res?.report.score ?? 0, !!res);

  useEffect(() => {
    try { setHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]")); } catch { setHistory([]); }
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
    return () => { io.disconnect(); tilts.forEach((el) => { el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerleave", onLeave); }); };
  }, []);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2600); };

  const acceptFile = useCallback((file) => {
    if (!file) return;
    setError(""); setRes(null); setTerrain(null); setStep(0); setDims(null);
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
  }, []);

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
    setPicked(null); setRes(null); setTerrain(null); setError(""); setStep(0); setDims(null);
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
      setStep(3);
      setModelStatus("Loading AI model (first time only, about 23 MB)…");
      let model;
      try {
        const { runModelCheck } = await import("../lib/model");
        model = await runModelCheck(file, isVideo, ({ phase, percent }) => {
          if (phase === "download") setModelStatus(`Downloading AI model (first time only)… ${percent}%`);
          else if (phase === "cached" || phase === "loading") setModelStatus("Loading AI model…");
          else if (phase === "running") setModelStatus(isVideo ? "AI model checking a video frame…" : "AI model checking the picture…");
        });
      } catch {
        model = { error: true }; // fall back to metadata + pixel checks
      }
      setModelStatus("");
      setStep(4);
      await new Promise((r) => setTimeout(r, 350));
      const report = buildReport(meta, px, isVideo, model);
      const result = { report, px, facts: meta.facts, video: isVideo, at: Date.now() };
      setRes(result);
      if (px) setTerrain(px.terrain);
      setStep(5);
      const entry = {
        name: meta.facts.name, type: meta.facts.type, size: meta.facts.size,
        w: meta.facts.w, h: meta.facts.h, d: meta.facts.d, video: isVideo, at: result.at,
        score: report.score, levelId: report.level.id, label: report.level.label,
        text: report.level.text, confidence: report.confidence, count: report.count,
        next: report.next, checks: report.checks,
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
    });
    setStep(5); setFilter("all");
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
      "", `What to do next: ${r.next}`,
      "Checked locally in the browser with ChiefJaggu. Not a guarantee — metadata can be stripped or forged.",
    ];
    return lines.join("\n");
  }, [r, f]);

  async function copySummary() {
    try { await navigator.clipboard.writeText(summaryText); showToast("Report copied to clipboard"); }
    catch { showToast("Copy failed — your browser blocked it"); }
  }
  function download(kind) {
    const body = kind === "json"
      ? JSON.stringify({ file: f, verdict: r.level.label, score: r.score, confidence: r.confidence, checks: r.checks, next: r.next, checkedAt: new Date(res.at).toISOString() }, null, 2)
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

  const counts = useMemo(() => ({
    all: r?.checks.length || 0,
    flag: r?.checks.filter((c) => c.state === "flag").length || 0,
    ok: r?.checks.filter((c) => c.state === "ok").length || 0,
    info: r?.checks.filter((c) => c.state === "info").length || 0,
  }), [r]);
  const visibleChecks = r ? r.checks.filter((c) => filter === "all" || c.state === filter) : [];
  const maps = res?.px ? [
    { src: res.px.maps.noise, title: "Grain map", cap: "Brighter means more grain. Camera photos show grain almost everywhere. AI images are often smooth or patchy." },
    { src: res.px.maps.spectrum, title: "Pattern map (FFT)", cap: "Bright dots away from the centre point to repeating artificial patterns. A soft glow around the centre is normal." },
    ...(res.px.ela ? [{ src: res.px.ela.url, title: "Edit map (ELA)", cap: "Bright patches compress differently from the rest, which can mean edited or pasted-in areas." }] : []),
  ] : [];
  const gaugeArc = Math.PI * 80;

  return (
    <main>
      <section className="hero">
        <Scene terrain={terrain} busy={busy} />
        <div className="heroGlow" aria-hidden="true" />
        <header className="topbar">
          <p className="brand"><img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu</p>
          <p className="privacyPill">100% private · runs in your browser</p>
        </header>
        <div className="heroGrid">
          <div className="heroText">
            <p className="badge">AI photo &amp; video detector</p>
            <h1>Camera-made,<br />or <span className="serifAccent">AI-made?</span></h1>
            <p className="lead">Drop a photo or video. ChiefJaggu reads its hidden data and its pixels, then explains — in plain words — what it found. Your file never leaves this tab.</p>
            <ul className="chips" aria-label="What ChiefJaggu checks">
              {["Metadata", "C2PA / IPTC", "Camera grain", "FFT patterns", "ELA edit map", "Video frames", "AI model"].map((c) => <li key={c}>{c}</li>)}
            </ul>
            <div className="heroStats" aria-label="ChiefJaggu at a glance">
              <div><strong>7</strong><span>evidence checks</span></div>
              <div><strong>0</strong><span>files uploaded</span></div>
              <div><strong>100%</strong><span>private, in-browser</span></div>
              <div><strong>~5s</strong><span>typical verdict</span></div>
            </div>
            <ol className="miniSteps">
              {STEPS.map(([n, t, d]) => (
                <li key={n}><span className="stepNum">{n}</span><div><strong>{t}</strong><p>{d}</p></div></li>
              ))}
            </ol>
          </div>

          <div className="uploadCard">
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
                  <p className="big">{drag ? "Let go — we’ve got it" : "Drop a photo or video here"}</p>
                  <p className="sub">or tap to choose · paste with Ctrl+V<br />JPG, PNG, WebP, MP4, MOV or WebM</p>
                </>
              )}
              <input ref={input} type="file" accept="image/*,video/*" className="fileInput" aria-label="Choose a photo or video"
                onChange={(e) => { acceptFile(e.target.files[0]); e.target.value = ""; }} />
            </div>

            {step > 0 && (
              <ol className="progress" aria-label="Analysis progress">
                {["Reading hidden data", picked?.video ? "Checking 6 video frames" : "Checking pixels", modelStatus || "AI model check", "Building verdict"].map((label, i) => (
                  <li key={i} className={step > i + 1 || step === 5 ? "done" : step === i + 1 ? "active" : ""}>
                    <span className="pDot" aria-hidden="true">{step > i + 1 || step === 5 ? "✓" : i + 1}</span>{label}
                  </li>
                ))}
              </ol>
            )}

            <div className="uploadActions">
              <FoldSend
                onSend={runAnalysis}
                onError={() => {}}
                label="Check file" pendingLabel="Checking" successLabel="Done" retryLabel="Try again"
                background="#242426" color="#fafafa" successColor="#8cd8b6" errorColor="#f29b91"
                width={166} height={50} radius={15} foldDuration={480} flightDuration={570} resetDelay={1700}
                disabled={!picked || busy}
              />
              {picked && !busy && (
                <>
                  <button type="button" className="ghostBtn" onClick={() => input.current.click()}>Change</button>
                  <button type="button" className="ghostBtn danger" onClick={clearFile}>Remove</button>
                </>
              )}
            </div>
            <p className="privacyNote" role="status">
              {busy ? "Checking locally — nothing is being uploaded…" : picked ? "Ready. Press Check file and watch it fly." : "Your file is checked inside your browser and never uploaded."}
            </p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </div>
      </section>

      {history.length > 0 && (
        <section className="section historySec" aria-label="Recent checks">
          <div className="secHead">
            <h2>Recent checks</h2>
            <button type="button" className="ghostBtn dark" onClick={clearHistory}>Clear history</button>
          </div>
          <p className="secSub">Stored only in this browser — name, score and date. No file data is kept.</p>
          <ul className="historyList">
            {history.map((h, i) => (
              <li key={h.at + "-" + i}>
                <button type="button" className="historyItem" onClick={() => openHistory(h)}>
                  <span className={`scoreDot ${h.score >= 60 ? "ai" : h.score <= 39 ? "real" : "mid"}`}>{h.score}</span>
                  <span className="hMeta"><strong title={h.name}>{h.name}</strong>
                    <small>{h.label} · {new Date(h.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</small></span>
                  <span className="hArrow" aria-hidden="true">→</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {r && (
        <section className="section results" ref={out} aria-live="polite">
          <p className="badge dark">{res.fromHistory ? "Saved report" : "Your report"}</p>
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
                <div className="gaugeText"><strong>{scoreShown}</strong><span>AI score / 100</span></div>
              </div>
              <h2>{r.level.label}</h2>
              <p className="vtext">{r.level.text}</p>
              <div className="scale" aria-hidden="true">
                <ol>{LEVELS.map((l) => <li key={l.id} className={l.id === r.level.id ? "on" : ""}>{l.label}</li>)}</ol>
              </div>
              <div className="statRow">
                <div><span>Confidence</span><strong>{r.confidence}</strong></div>
                <div><span>Checks run</span><strong>{r.count}</strong></div>
                <div><span>Points to AI</span><strong>{counts.flag}</strong></div>
                <div><span>Points to real</span><strong>{counts.ok}</strong></div>
              </div>
              <p className="next"><strong>What to do next.</strong> {r.next}</p>
              <div className="reportActions">
                <button type="button" className="actionBtn primary" onClick={copySummary}>Copy summary</button>
                <button type="button" className="actionBtn" onClick={() => download("txt")}>Download .txt</button>
                <button type="button" className="actionBtn" onClick={() => download("json")}>Download .json</button>
                <button type="button" className="actionBtn" onClick={shareReport}>Share</button>
                <button type="button" className="actionBtn" onClick={() => { clearFile(); scrollTo({ top: 0, behavior: "smooth" }); }}>Check another file</button>
              </div>
            </div>
          </div>

          <h3>Why we say this</h3>
          <div className="tabs" role="tablist" aria-label="Filter checks">
            {[["all", "All"], ["flag", "Points to AI"], ["ok", "Points to real"], ["info", "Neutral"]].map(([k, label]) => (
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
          ) : <p className="secSub">No checks in this group for this file.</p>}

          {maps.length > 0 && (
            <>
              <h3>What the pixels look like</h3>
              <p className="secSub">Tap any map to enlarge it.</p>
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

          <h3>About this file</h3>
          <dl className="factsGrid">
            <div><dt>Name</dt><dd>{f.name}</dd></div>
            <div><dt>Type</dt><dd>{f.type}</dd></div>
            <div><dt>Size</dt><dd>{fmt(f.size)}</dd></div>
            {f.w ? <div><dt>Dimensions</dt><dd>{f.w} × {f.h}</dd></div> : null}
            {f.d ? <div><dt>Length</dt><dd>{num(f.d, 1)} s</dd></div> : null}
            {res.px && <>
              <div><dt>Grain level (sigma)</dt><dd>{num(res.px.sigma)}</dd></div>
              <div><dt>Grain variation (cv)</dt><dd>{num(res.px.cv)}</dd></div>
              <div><dt>Pattern peaks</dt><dd>{res.px.peaks}</dd></div>
              <div><dt>Strongest peak (maxZ)</dt><dd>{num(res.px.maxZ, 1)}</dd></div>
              {res.px.ela ? <div><dt>ELA ratio</dt><dd>{num(res.px.ela.ratio, 1)}</dd></div> : null}
              {res.px.frames ? <div><dt>Frames sampled</dt><dd>{res.px.frames}</dd></div> : null}
              {typeof res.px.tcv === "number" ? <div><dt>Grain change across frames</dt><dd>{num(res.px.tcv)}</dd></div> : null}
            </>}
            <div><dt>Checked</dt><dd>{new Date(res.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</dd></div>
          </dl>
        </section>
      )}

      <section className="section reveal" aria-label="Features">
        <p className="badge dark">Under the hood</p>
        <h2 className="secTitle">Seven checks, zero uploads</h2>
        <p className="secSub">ChiefJaggu reads evidence stored in the file, measures the pixels, and runs a small open-source AI-detection model — all inside your browser — then shows its working. The model is one clue among several, never the whole verdict.</p>
        <div className="featureGrid">
          {FEATURES.map(([t, d, path]) => (
            <article key={t} className="featureCard tilt">
              <span className="featureIcon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
              </span>
              <h3>{t}</h3><p>{d}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="section reveal" aria-label="How it works">
        <p className="badge dark">How it works</p>
        <h2 className="secTitle">From drop to verdict in seconds</h2>
        <ol className="howGrid">
          {STEPS.map(([n, t, d]) => (
            <li key={n} className="howCard tilt"><span className="howNum">{n}</span><h3>{t}</h3><p>{d}</p></li>
          ))}
        </ol>
        <div className="limitsCard">
          <h3>Honest limits</h3>
          <p>A file that names an AI tool is a strong result. Everything else is a set of clues, and the report says so. In our own test on 118 labelled images, the AI model caught 92% of fully AI-generated images and never false-flagged a clean real photo — but it missed every light AI edit of a real photo, and WhatsApp-style compression dropped its AI detection to 64%. Resized, compressed or screenshotted files lose many clues, and the newest generators leave very few. Use the verdict as evidence, not proof.</p>
        </div>
      </section>

      <section className="section reveal" aria-label="Questions">
        <p className="badge dark">Questions</p>
        <h2 className="secTitle">Good to know</h2>
        <div className="faqList">
          {FAQS.map(([q, a]) => (
            <details key={q} className="faq"><summary>{q}</summary><p>{a}</p></details>
          ))}
        </div>
      </section>

      <footer className="footer">
        <p className="brand"><img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu</p>
        <p>Checks photos and videos for signs of AI generation — entirely in your browser. Check button by React Bits (FoldSend).</p>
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
