<div align="center">

<img src="https://chiefjaggu.mespark.in/icon.svg" alt="ChiefJaggu logo" width="140" height="140" />

# chiefjaggu

### Photo asli hai ya AI? Chief bata dega. 🐒

**A JavaScript library that checks whether a photo or video looks AI-generated or real-camera-made — entirely in the browser. The file is never uploaded.**

[![Live Demo](https://img.shields.io/badge/%F0%9F%8C%90_Live_Demo-chiefjaggu.mespark.in-0A3527?style=for-the-badge)](https://chiefjaggu.mespark.in)
[![License: MIT](https://img.shields.io/badge/License-MIT-D8FF7A?style=for-the-badge&labelColor=0A3527)](LICENSE)
[![Made by Spark](https://img.shields.io/badge/Made_by-Spark-57E6A8?style=for-the-badge&labelColor=0A3527)](https://mespark.in)

[🌐 Live demo](https://chiefjaggu.mespark.in) · [📸 Instagram](https://instagram.com/mespark.py) · [✈️ Telegram](https://t.me/btwspark) · [⚡ mespark.in](https://mespark.in)

</div>

---

## What is this?

`chiefjaggu` is the detection engine behind [chiefjaggu.mespark.in](https://chiefjaggu.mespark.in), packaged as a small ES-module library. Drop it into any website and your users can check a photo or video **without the file ever leaving their device** — no server, no API key, no per-check cost.

It combines three kinds of evidence and explains each one in plain words:

1. **Metadata checks** — AI-tool names hidden in the file, official IPTC AI labels, C2PA Content Credentials, camera/device EXIF data, typical AI output sizes.
2. **Pixel checks** — camera grain level and evenness, repeating patterns AI generators leave behind (FFT spectrum), and an edit map (ELA) for JPEGs.
3. **An in-browser AI model** — [CommunityForensics-DeepfakeDet-ViT](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT) (MIT, int8 ONNX, ~23 MB) runs on the user's own device via [onnxruntime-web](https://www.npmjs.com/package/onnxruntime-web). It lazy-loads on the first check and is cached afterwards. Screenshot black bars/app UI are detected and cropped away before scoring.

The three signals are fused into one score (0–100) with a plain-language verdict. The model is weighted **asymmetrically** — a high model score counts a lot, a low one counts very little — because of what our own testing showed (see [accuracy](#-how-accurate-is-it)).

> ⚠️ No tool can *prove* a file is real. Metadata can be stripped or forged, and screenshots or forwarded copies lose most clues. ChiefJaggu shows the evidence it found and how confident it is — treat "Likely real" as a good sign, never a guarantee.

## 📦 Install

> **Coming to npm soon.** Until the package is published, grab it from GitHub:

```bash
git clone https://github.com/mespark/chiefjaggu.git
npm install ./Chiefjaggu/library
```

…or copy the `library/` folder of this repo into your project and import from it. Once published, it will simply be `npm install chiefjaggu`.

Works with any modern bundler (Vite, Next.js, webpack…). For a no-build page, see [`examples/index.html`](examples/index.html) — it uses an import map for `onnxruntime-web`.

## 🚀 Usage

```js
import { checkPhoto } from "chiefjaggu";

const file = document.querySelector('input[type="file"]').files[0];
const result = await checkPhoto(file);

console.log(result.score);        // 0–100, higher = more likely AI
console.log(result.verdict);      // "real" | "possibly-real" | "unclear" | "possibly-ai" | "ai"
console.log(result.verdictLabel); // "Likely AI-generated"
console.log(result.checks);       // every check, explained in plain words
```

That's it. The first check downloads the ~23 MB model once (show progress with `onProgress`), then it stays cached in the browser.

```js
const result = await checkPhoto(file, {
  onProgress: ({ phase, percent }) => {
    if (phase === "download") bar.style.width = percent + "%";
  },
});
```

Fast mode without the model download (metadata + pixel checks only):

```js
const result = await checkPhoto(file, { useModel: false });
```

Videos work too — `checkVideo(file)` is the same function with a friendlier name; frames are sampled and one frame goes through the model.

## 🧭 API

### `checkPhoto(file, options?) → Promise<CheckResult>`

| Option | Type | Default | What it does |
|---|---|---|---|
| `useModel` | `boolean` | `true` | Run the in-browser AI model. `false` = metadata + pixels only, no download. |
| `onProgress` | `({phase, percent}) => void` | — | Model progress. `phase`: `"download"` \| `"cached"` \| `"loading"` \| `"running"`. |
| `includeMaps` | `boolean` | `false` | Also return noise/spectrum map images (data URLs) + terrain data. |
| `modelUrl` | `string` | Hugging Face | Self-host the model file instead of fetching the stock int8 ONNX. |
| `wasmPaths` | `string` | jsDelivr CDN | Self-host the onnxruntime-web WASM files. |

**Result:**

| Field | Type | Meaning |
|---|---|---|
| `score` | `number` | 0–100. Higher = more likely AI-generated. |
| `verdict` | `string` | `"real"` · `"possibly-real"` · `"unclear"` · `"possibly-ai"` · `"ai"` |
| `verdictLabel` / `verdictText` | `string` | Plain-language verdict + explanation. |
| `confidence` | `string` | `"Low"` · `"Medium"` · `"High"` |
| `next` | `string` | Suggested next step to show the user. |
| `checks` | `Array` | Every check: `{ state: "flag"\|"ok"\|"info", title, plain, w }`. |
| `facts` | `object` | File name, type, size, width, height (and duration for video). |
| `isVideo` | `boolean` | Whether the file was treated as a video. |
| `model` | `object \| null` | `{ pAi, screenshot, crops, model }` — `pAi` is the model's P(AI), 0–1. |
| `modelError` | `boolean` | `true` if the model could not load; the verdict then honestly uses metadata + pixels only. |
| `pixels` | `object \| null` | Grain/pattern numbers (`sigma`, `cv`, `peaks`, `maxZ`, `elaRatio`, …). |

### Also exported

- `checkVideo(file, options?)`, `checkFile(file, options?)` — aliases of `checkPhoto`.
- `releaseModel()` — free the model session + WASM memory (e.g. before running OCR). Next check reloads from cache.
- `LEVELS` — the five verdict levels with labels and explanations.
- `analyzeFile(file)`, `buildReport(meta, px, isVideo, model)`, `analyzeGray(gray)` — the lower-level pieces, if you want to build your own pipeline.

TypeScript types are included (`src/index.d.ts`).

## 🧪 How accurate is it?

Measured by us on **118 labelled images** (real, AI-generated, AI-edited, plus WhatsApp-style compressed copies) — the model signal on its own:

| Image type | Model result |
|---|---|
| Fully AI-generated | **92% caught** ✅ |
| Real camera photos | **100% not false-flagged** ✅ |
| AI-generated after WhatsApp compression | 64% caught |
| Light AI edits of real photos | Missed (0%) — the report says so honestly |

That last row is exactly why the fusion is asymmetric: the model can strongly accuse, but it can never fully clear a file. Newest generators and heavy compression are harder — the library tells you when it can't tell instead of guessing.

## 🔒 Privacy & cost

- The photo/video **never leaves the device**. Metadata, pixels and model inference all run in the tab.
- The only downloads are the model file (from Hugging Face, once, then cached) and the onnxruntime-web WASM runtime (CDN) — both can be self-hosted via `modelUrl` / `wasmPaths`.
- No API key, no server, no per-check cost. Your hosting bill does not grow with usage; the user's device does the work.
- Low-memory phones are handled: fewer WASM threads and fewer model framings instead of a crashed tab.

## 🛠️ Run the demo / tests

```bash
# demo (any static server, from the repo root or this folder)
npx serve .

# tests (pure logic: verdict fusion, crop planning, pixel maths)
npm test
```

Then open `examples/index.html`, pick a photo, and watch the score come up. Or just try the full app: **[chiefjaggu.mespark.in](https://chiefjaggu.mespark.in)**.

## 🤝 Contributing

Issues and pull requests are welcome on [github.com/mespark/chiefjaggu](https://github.com/mespark/chiefjaggu). If you find a photo the library gets wrong, an issue with the file type and where it came from (camera / WhatsApp / screenshot) helps a lot — please don't attach anyone's private photos.

## 📄 License

[MIT](LICENSE) — free to use, copy and build on.

---

<div align="center">

Made by **[Spark](https://mespark.in)** · [Instagram @mespark.py](https://instagram.com/mespark.py) · [Telegram @btwspark](https://t.me/btwspark)

*Photo asli hai ya AI? Chief bata dega. 🐒*

</div>
