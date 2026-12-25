"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LOGO } from "../../lib/logo";
import { LOC } from "../../lib/i18n";
import { readFileMetadata, hasLocation } from "../../lib/location";

const fmtSize = (n) =>
  n > 1e6 ? (n / 1e6).toFixed(1) + " MB" : n > 1e3 ? Math.max(1, Math.round(n / 1e3)) + " KB" : n + " B";

// EXIF date "2026:12:24 19:30:05" -> readable local date. Video ISO string too.
function fmtTaken(v) {
  if (!v) return null;
  const m = String(v).match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/);
  const d = m
    ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0))
    : new Date(v);
  if (isNaN(d)) return String(v);
  return d.toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
}
const fmtShutter = (s) => (s >= 1 ? `${s.toFixed(1)} s` : `1/${Math.round(1 / s)} s`);

export default function LocationPage() {
  const input = useRef(null), out = useRef(null);
  const [lang, setLang] = useState("en");
  const [drag, setDrag] = useState(false), [busy, setBusy] = useState(false);
  const [error, setError] = useState(""), [toast, setToast] = useState("");
  const [picked, setPicked] = useState(null), [meta, setMeta] = useState(null);
  const [dims, setDims] = useState(null), [duration, setDuration] = useState(null);
  const t = LOC[lang];

  useEffect(() => {
    try { const s = localStorage.getItem("chiefjaggu-lang"); if (s === "hi" || s === "en") setLang(s); } catch {}
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const switchLang = (l) => { setLang(l); try { localStorage.setItem("chiefjaggu-lang", l); } catch {} };
  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(""), 2600); };

  const acceptFile = useCallback(async (file) => {
    if (!file) return;
    setError(""); setMeta(null); setDims(null); setDuration(null);
    if (!/^(image|video)\//.test(file.type)) { setPicked(null); setError(t.badFile); return; }
    setPicked((old) => {
      if (old) URL.revokeObjectURL(old.url);
      return {
        url: URL.createObjectURL(file), video: file.type.startsWith("video/"),
        name: file.name, size: file.size, type: file.type,
      };
    });
    setBusy(true);
    try {
      const m = await readFileMetadata(file);
      setMeta(m);
      setTimeout(() => out.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 250);
    } catch {
      setError(t.readFail);
    } finally {
      setBusy(false);
    }
  }, [t]);

  useEffect(() => {
    const onPaste = (e) => {
      const f = [...(e.clipboardData?.files || [])][0];
      if (f) { e.preventDefault(); acceptFile(f); }
    };
    addEventListener("paste", onPaste);
    return () => removeEventListener("paste", onPaste);
  }, [acceptFile]);

  function clearFile() {
    if (picked) URL.revokeObjectURL(picked.url);
    setPicked(null); setMeta(null); setError(""); setDims(null); setDuration(null);
  }

  const found = hasLocation(meta);
  const coords = found ? `${meta.latitude.toFixed(6)}, ${meta.longitude.toFixed(6)}` : "";
  async function copyCoords() {
    try { await navigator.clipboard.writeText(coords); showToast(t.copied); }
    catch { showToast(t.copyFail); }
  }

  const device = meta ? [meta.make, meta.model].filter(Boolean).join(" ") : "";
  const rows = meta ? [
    [t.labels.file, picked?.name],
    [t.labels.type, picked?.type],
    [t.labels.size, picked ? fmtSize(picked.size) : null],
    [t.labels.dimensions, dims || (meta.width && meta.height ? `${meta.width} × ${meta.height}` : null)],
    ...(picked?.video ? [[t.labels.length, duration ? `${duration.toFixed(1)} s` : null]] : []),
    [t.labels.make, meta.make || null],
    [t.labels.model, meta.model || null],
    [t.labels.device, device || null],
    [t.labels.takenAt, fmtTaken(meta.takenAt)],
    [t.labels.aperture, meta.fNumber ? `f/${meta.fNumber.toFixed(1)}` : null],
    [t.labels.shutter, meta.exposure ? fmtShutter(meta.exposure) : null],
    [t.labels.iso, meta.iso ? String(meta.iso) : null],
    [t.labels.focal, meta.focalLength ? `${meta.focalLength.toFixed(1)} mm` : null],
    [t.labels.lens, [meta.lensMake, meta.lens].filter((v,i,a)=>v&&a.indexOf(v)===i).join(" ") || null],
    [t.labels.software, meta.software || null],
  ] : [];

  return (
    <main>
      <section className="hero locHero">
        <div className="heroGlow" aria-hidden="true" />
        <header className="topbar">
          <a className="brand brandLink" href="/">
            <img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu
          </a>
          <div className="topActions">
            <a className="installBtn" href="/">{t.back}</a>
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
          </div>
          <div className="uploadCard">
            <div
              className={`drop ${drag ? "over" : ""} ${picked ? "hasFile" : ""}`}
              role="button" tabIndex={0}
              aria-label={picked ? t.change : t.dropBig}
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
                        onLoadedMetadata={(e) => { setDims(`${e.target.videoWidth} × ${e.target.videoHeight}`); setDuration(e.target.duration); }} />
                    : <img src={picked.url} alt=""
                        onLoad={(e) => setDims(`${e.target.naturalWidth} × ${e.target.naturalHeight}`)} />}
                  <div className="fileMeta">
                    <strong title={picked.name}>{picked.name}</strong>
                    <span>{fmtSize(picked.size)} · {picked.type}{dims ? ` · ${dims}` : ""}</span>
                  </div>
                </div>
              ) : (
                <>
                  <span className="dropIcon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 21s-7-5.5-7-11a7 7 0 1114 0c0 5.5-7 11-7 11z" /><circle cx="12" cy="10" r="2.6" /></svg>
                  </span>
                  <p className="big">{drag ? t.dropDrag : t.dropBig}</p>
                  <p className="sub">{t.dropSub1}<br />{t.dropSub2}</p>
                </>
              )}
              <input ref={input} type="file" accept="image/*,video/*" className="fileInput" aria-label={t.dropBig}
                onChange={(e) => { acceptFile(e.target.files[0]); e.target.value = ""; }} />
            </div>
            {picked && !busy && (
              <div className="uploadActions">
                <button type="button" className="ghostBtn" onClick={() => input.current.click()}>{t.change}</button>
                <button type="button" className="ghostBtn danger" onClick={clearFile}>{t.remove}</button>
              </div>
            )}
            <p className="privacyNote" role="status">{busy ? t.reading : t.noteIdle}</p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </div>
      </section>

      {meta && (
        <section className="section locResults" ref={out} aria-live="polite">
          {found ? (
            <div className="locPanel found">
              <p className="shotKicker">{t.foundTitle}</p>
              <h2 className="locCoords">{coords}</h2>
              <p className="shotLead">{t.foundSub}</p>
              <div className="statRow locStats">
                <div><span>{t.latitude}</span><strong>{meta.latitude.toFixed(6)}</strong></div>
                <div><span>{t.longitude}</span><strong>{meta.longitude.toFixed(6)}</strong></div>
                {typeof meta.altitude === "number" && (
                  <div><span>{t.altitude}</span><strong>{meta.altitude.toFixed(1)} {t.metres}</strong></div>
                )}
              </div>
              {(device || meta.takenAt) && (
                <div className="statRow locStats">
                  {device && <div><span>{t.labels.device}</span><strong>{device}</strong></div>}
                  {meta.takenAt && <div><span>{t.labels.takenAt}</span><strong>{fmtTaken(meta.takenAt)}</strong></div>}
                </div>
              )}
              <div className="reportActions">
                <a className="actionBtn primary" target="_blank" rel="noopener noreferrer"
                  href={`https://www.google.com/maps/search/?api=1&query=${meta.latitude},${meta.longitude}`}>
                  {t.openMaps}
                </a>
                <button type="button" className="actionBtn" onClick={copyCoords}>{t.copy}</button>
              </div>
              <iframe
                className="locMap" title={t.mapTitle} loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                src={`https://www.google.com/maps?q=${meta.latitude},${meta.longitude}&z=16&output=embed`}
              />
              <p className="shotNote">{t.mapPrivacy}</p>
            </div>
          ) : (
            <div className="locPanel missing">
              <p className="shotKicker">{t.notFoundTitle}</p>
              <p className="shotLead">{t.notFound}</p>
            </div>
          )}

          <h3 className="locDetailsTitle">{t.detailsTitle}</h3>
          <dl className="factsGrid">
            {rows.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd className={value ? "" : "locMissingValue"}>{value || t.notFoundValue}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="section locHow" aria-label={t.howTitle}>
        <h2 className="secTitle">{t.howTitle}</h2>
        <div className="checkGrid">
          {t.how.map(([title, body]) => (
            <article key={title} className="checkCard ok">
              <span className="checkIcon" aria-hidden="true">✓</span>
              <div><strong>{title}</strong><p>{body}</p></div>
            </article>
          ))}
        </div>
      </section>

      <footer className="footer">
        <p className="brand"><img className="brandLogo" src={LOGO} alt="" width="38" height="38" />ChiefJaggu</p>
        <p>{t.footer}</p>
        <p className="madeBy">Made by <a href="https://mespark.in" target="_blank" rel="noopener noreferrer">Spark</a></p>
      </footer>
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}
