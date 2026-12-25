<div align="center">

<img src="app/icon.svg" alt="ChiefJaggu logo" width="140" height="140" />

# ChiefJaggu

### Photo asli hai ya AI? Chief bata dega. 🐒

**Check whether a photo or video looks AI-generated or real-camera-made — and whether a WhatsApp screenshot or forward is safe to share — entirely inside your browser. Your file is never uploaded.**

[![Live Website](https://img.shields.io/badge/%F0%9F%8C%90_Live-chiefjaggu.mespark.in-0A3527?style=for-the-badge)](https://chiefjaggu.mespark.in)
[![License: MIT](https://img.shields.io/badge/License-MIT-D8FF7A?style=for-the-badge&labelColor=0A3527)](LICENSE)
[![Made by Spark](https://img.shields.io/badge/Made_by-Spark-57E6A8?style=for-the-badge&labelColor=0A3527)](https://mespark.in)

[🌐 Website](https://chiefjaggu.mespark.in) · [📸 Instagram](https://instagram.com/mespark.py) · [✈️ Telegram](https://t.me/btwspark) · [⚡ mespark.in](https://mespark.in)

</div>

---

## What is ChiefJaggu?

ChiefJaggu is a free, open-source web app that inspects a photo or video and explains — in plain words — whether it looks **AI-generated** or like a **real camera capture**.

Drop a file, press **Check file**, and you get a score out of 100, a clear verdict, and the evidence behind it. Everything runs **locally in your browser tab**: metadata reading, pixel analysis, and even an AI-detection model. Your photo or video **never leaves your device**.

> ⚠️ No tool can *prove* a file is real. Metadata can be stripped or forged, and screenshots or forwarded copies lose most clues. ChiefJaggu shows the evidence it found and how confident it is — treat "Likely real" as a good sign, never a guarantee.

## ✨ Features

- 🔍 **Evidence checks** — AI-tool metadata, C2PA Content Credentials, IPTC AI labels, camera/device data, camera grain, repeating-pattern map, and edit map, each explained in plain words
- 📲 **Screenshot & forward check** — drop a WhatsApp forward or news screenshot: ChiefJaggu reads the words inside it in your browser (OCR, English + Hindi, nothing uploaded), spots warning signs — old dates, "forward to everyone" pressure, prize bait, suspicious links, claims with no source — and combines them with the photo's AI score into clear advice: **do not forward yet / cannot confirm / no warning signs found**. It cannot prove a news claim true or false, and the site says so plainly
- 📍 **Photo location check** — [chiefjaggu.mespark.in/location](https://chiefjaggu.mespark.in/location): drop a photo or video and see the GPS coordinates, Google Map location, device model, date and camera settings hidden inside the file (EXIF / video location atom), read entirely in your browser. Forwarded or screenshotted files usually have this data removed — the page says so honestly instead of guessing a place
- 🧭 **Score guide** — what every score band (0–24 … 75–100) and the confidence level mean, written for people with no technical background
- 🤖 **In-browser AI model** — a small open-source detection model ([CommunityForensics](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT), MIT) runs on your device, lazy-loaded once and cached
- 🎬 **Photo + video** — JPG, PNG, WebP photos and MP4, MOV, WebM videos (video frames are sampled and compared)
- 📊 **Plain-language report** — score, verdict, per-check reasons, pixel maps, copy/download/share
- 🖼️ **Share card** — one tap creates a beautiful result image for WhatsApp / status / social media
- 🇮🇳 **Hindi mode** — full English ⇄ हिंदी interface
- 📱 **Installable PWA + offline** — add it to your home screen like an app; after the first visit it opens and checks files **without internet**
- 🔒 **Private by design** — no uploads, no account, no tracking of your files; only a small local history (name, score, date) stays in your browser
- 🎨 **Fun UI** — dark-green editorial theme, FoldSend paper-plane check button, recent-checks history

## 🧪 How accurate is it?

Tested on **118 labelled images** (real, AI-generated, AI-edited, plus WhatsApp-style compressed copies):

| Image type | Model result |
|---|---|
| Fully AI-generated | **92% caught** ✅ |
| Real camera photos | **100% not false-flagged** ✅ |
| AI-generated after WhatsApp compression | 64% caught |
| Light AI edits of real photos | Missed — the report says so honestly |

The model is **one clue among several**, never the whole verdict. Newest generators and heavy compression are harder — the app tells you when it can't tell.

## 🚀 Try it

👉 **[chiefjaggu.mespark.in](https://chiefjaggu.mespark.in)**

1. Drop a photo or video (or tap to choose, or paste with `Ctrl+V`)
2. Press **Check file** and watch it fly ✈️
3. Read the verdict, explore the checks, share the card

## 📱 Android app

Prefer an app on your phone? Download the ChiefJaggu Android app:

**[Download the Android app (APK)](https://chiefjaggu.mespark.in/download/apk)**

It is a lightweight WebView app that opens the live website, so every website update appears in the app automatically — no reinstall needed. First launch needs internet (the detection model downloads once and is cached); after that it works offline too. Android may show an "unknown app" warning during install because the APK is downloaded directly instead of from the Play Store — that is expected.

## 📚 Use it in your own website (library)

ChiefJaggu's detection engine is also a JavaScript library — the same metadata, pixel and in-browser AI-model checks, with one function:

```js
import { checkPhoto } from "chiefjaggu";

const result = await checkPhoto(file);
console.log(result.score, result.verdict); // 0-100, "real" ... "ai"
```

The file never leaves your visitor's device, so there is no server to run and no per-check cost. Install it from npm: `npm install chiefjaggu` — package page: [npmjs.com/package/chiefjaggu](https://www.npmjs.com/package/chiefjaggu). The source lives in the [`library/`](library/) folder of this repo. Full guide, API and honest accuracy numbers: [`library/README.md`](library/README.md).

## 🛠️ Run it yourself

```bash
git clone https://github.com/mespark/chiefjaggu.git
cd Chiefjaggu
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). To build for production:

```bash
npm run build
npm start
```

Deploy anywhere that serves a Next.js app (the live site runs on Vercel). No API keys, no server, no database needed.

## 🧩 Tech stack

- [Next.js](https://nextjs.org) + React
- [ONNX Runtime Web](https://onnxruntime.ai) — runs the detection model in the browser (WASM)
- [CommunityForensics-DeepfakeDet-ViT](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT) — int8 model (~23 MB, MIT), downloaded once from Hugging Face, patched in-browser, then cached
- Canvas API — grain / FFT / ELA pixel analysis and share-card generation
- Service worker — offline app shell and runtime caching

## 📁 Project structure

```
app/          Pages, layout, manifest, icons
components/   FoldSend check button
lib/          Metadata + pixel analysis, verdict scoring,
              AI model loader, Hindi translations, share card
public/       Service worker (offline support)
library/      chiefjaggu JavaScript library (same engine, for developers)
```

## 🤝 Contributing

Issues and pull requests are welcome! Found a photo ChiefJaggu gets wrong? Open an issue with the score and what the file actually was — that helps improve the checks.

## 📄 License

[MIT](LICENSE) — free to use, modify, and share. The detection model is also MIT-licensed by its authors.

---

<div align="center">

<img src="app/icon.svg" alt="ChiefJaggu" width="56" height="56" />

**ChiefJaggu** · [chiefjaggu.mespark.in](https://chiefjaggu.mespark.in)

Made by **[Spark](https://mespark.in)** ⚡
[Instagram @mespark.py](https://instagram.com/mespark.py) · [Telegram @btwspark](https://t.me/btwspark)

*Photo asli hai ya AI? Chief bata dega.* 🐒

</div>
