// Generates a 1080x1350 share-card PNG entirely in the browser.
import { LOGO } from "./logo";

function loadImage(src) {
  return new Promise((resolve) => {
    if (!src) return resolve(null);
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function videoFrame(url) {
  return new Promise((resolve) => {
    if (!url) return resolve(null);
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
    const done = (val) => { try { v.removeAttribute("src"); v.load(); } catch {} resolve(val); };
    const timer = setTimeout(() => done(null), 4000);
    v.onloadeddata = () => { try { v.currentTime = Math.min(1, (v.duration || 2) / 4); } catch { clearTimeout(timer); done(v); } };
    v.onseeked = () => { clearTimeout(timer); done(v); };
    v.onerror = () => { clearTimeout(timer); done(null); };
  });
}

function wrap(ctx, text, x, y, maxW, lineH, maxLines) {
  const words = String(text || "").split(/\s+/);
  let line = "", lines = 0;
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) {
      ctx.fillText(line, x, y); y += lineH; lines++; line = w;
      if (lines >= maxLines - 1) break;
    } else line = test;
  }
  if (line && lines < maxLines) ctx.fillText(line, x, y);
  return y;
}

export async function makeShareCard({ score, label, reason, thumbUrl, video }) {
  const W = 1080, H = 1350;
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, "#0A3527"); bg.addColorStop(1, "#04180F");
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.85, 0, 50, W * 0.85, 0, 700);
  glow.addColorStop(0, "rgba(184,241,53,.28)"); glow.addColorStop(1, "rgba(184,241,53,0)");
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);

  // Header: logo + name
  const logo = await loadImage(LOGO);
  ctx.textAlign = "left";
  if (logo) {
    ctx.save();
    ctx.beginPath(); ctx.arc(110, 105, 58, 0, Math.PI * 2); ctx.clip();
    ctx.drawImage(logo, 52, 47, 116, 116);
    ctx.restore();
    ctx.beginPath(); ctx.arc(110, 105, 58, 0, Math.PI * 2);
    ctx.strokeStyle = "#D8FF7A"; ctx.lineWidth = 5; ctx.stroke();
  }
  ctx.fillStyle = "#EAF5EC";
  ctx.font = "700 64px system-ui, sans-serif";
  ctx.fillText("ChiefJaggu", 195, 118);
  ctx.fillStyle = "#9DBFA8";
  ctx.font = "500 32px system-ui, sans-serif";
  ctx.fillText("AI photo & video detector", 198, 162);

  // Checked photo / video frame / placeholder
  const box = { x: 70, y: 215, w: W - 140, h: 560, r: 36 };
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, box.r);
  ctx.clip();
  ctx.fillStyle = "rgba(234,245,236,.08)";
  ctx.fillRect(box.x, box.y, box.w, box.h);
  const media = video ? await videoFrame(thumbUrl) : await loadImage(thumbUrl);
  if (media) {
    const mw = media.videoWidth || media.naturalWidth || media.width;
    const mh = media.videoHeight || media.naturalHeight || media.height;
    const s = Math.max(box.w / mw, box.h / mh);
    const dw = mw * s, dh = mh * s;
    ctx.drawImage(media, box.x + (box.w - dw) / 2, box.y + (box.h - dh) / 2, dw, dh);
  } else if (logo) {
    ctx.globalAlpha = 0.9;
    ctx.drawImage(logo, W / 2 - 170, box.y + 110, 340, 340);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.w, box.h, box.r);
  ctx.strokeStyle = "rgba(157,220,180,.5)"; ctx.lineWidth = 3; ctx.stroke();

  // Score + verdict
  const color = score >= 60 ? "#FF6B6F" : score >= 40 ? "#FFB224" : "#57E6A8";
  ctx.textAlign = "center";
  ctx.fillStyle = color;
  ctx.font = "800 190px system-ui, sans-serif";
  ctx.fillText(String(score), W / 2 - 60, 985);
  ctx.fillStyle = "#9DBFA8";
  ctx.font = "600 44px system-ui, sans-serif";
  ctx.fillText("/ 100 AI score", W / 2 + 215, 985);
  ctx.fillStyle = "#EAF5EC";
  ctx.font = "700 68px system-ui, sans-serif";
  ctx.fillText(label, W / 2, 1075);
  ctx.fillStyle = "#C4DEC9";
  ctx.font = "400 36px system-ui, sans-serif";
  wrap(ctx, reason, W / 2, 1135, W - 180, 46, 2);

  // Footer
  ctx.fillStyle = "#D8FF7A";
  ctx.font = "700 38px system-ui, sans-serif";
  ctx.fillText("chiefjaggu.mespark.in", W / 2, 1265);
  ctx.fillStyle = "#9DBFA8";
  ctx.font = "400 32px system-ui, sans-serif";
  ctx.fillText("Photo asli hai ya AI? Chief bata dega.", W / 2, 1312);

  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob failed"))), "image/png"));
}
