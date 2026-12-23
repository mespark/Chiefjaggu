# ChiefJaggu

Checks photos and videos for signs of AI generation. Everything runs in the browser; files are never uploaded.

## Run locally
    npm install
    npm run dev      # http://localhost:3000

Production build:
    npm run build
    npm start

## Deploy
    git init && git add . && git commit -m "ChiefJaggu"
    # push to a GitHub repo, then import the repo at vercel.com/new (no settings needed)

## What it checks
Metadata naming AI tools, IPTC "AI-generated" labels, C2PA Content Credentials, camera/device metadata,
camera grain (sigma / variation), FFT repeating-pattern peaks, ELA edit map (JPEG), video grain steadiness
across 6 sampled frames, weak traits (typical AI output sizes, missing metadata, very short clips), and an
in-browser AI-detection model score (see below).
It cannot prove a file is real: metadata can be stripped or forged.

## AI model check
- Model: [buildborderless/CommunityForensics-DeepfakeDet-ViT](https://huggingface.co/buildborderless/CommunityForensics-DeepfakeDet-ViT)
  (ViT-Small, 384px, single logit, sigmoid = P(AI-generated)), **MIT license**, int8 ONNX ~23 MB.
- Runs entirely in the browser via onnxruntime-web (WASM; the int8 ops are CPU-oriented).
  The model file downloads once on the first check from Hugging Face, is kept in Cache Storage,
  and the photo/video being checked never leaves the device. For videos it scores one sampled frame.
- Browser-compatibility note: the stock Hugging Face int8 file does not run in onnxruntime-web
  1.20.1 (its ConvInteger patch-embedding node has no WASM implementation, so the model silently
  never ran). On first download the app rewrites that one conv in-browser as
  DequantizeLinear -> Conv (`lib/onnxPatch.js`, a minimal protobuf splicer; same int8 weights,
  patched output byte-identical to our verified offline copy, scores identical) and caches the
  patched bytes. Runtime patching is used because the 23 MB binary cannot be committed through
  our GitHub connector (>16 MB limit). The q4 variant was tested and rejected (accuracy collapses).
- Screenshots: black bars / app UI are detected and cropped away, and the model scores up to
  four framings (full file, content band, two end tiles), taking the max with a lone-tile
  guard, because the model is very crop-sensitive and a centre crop of a screenshot can be
  mostly bars.
- It is ONE signal fused with the metadata/pixel checks, weighted asymmetrically: a high model
  score counts a lot, a low score counts very little.
- Measured by us on 118 labelled images (2026-12-22): **92% of fully AI-generated images detected,
  100% of real photos correct, 0% of AI-edited real photos detected** (light AI retouching of a real
  photo is missed, including our own test edit), and AI-generated detection fell to **64%** after
  WhatsApp-style resize + JPEG compression. Test set used older generators; newest generators may
  score lower. Do not read the model score as proof either way.

## Features (v2)
- Premium dark-glass UI with a live Three.js pixel-terrain hero that takes on your file's colours and grain
- Upload by drag & drop, tap-to-choose, or paste from clipboard (Ctrl+V), with preview, file facts,
  change/remove, and friendly error + retry states
- **FoldSend check button** (React Bits, JS-CSS variant): press it and a paper plane folds and flies
  while the analysis runs locally — success shows "Done", failure offers "Try again"
- Step-by-step analysis progress (hidden data → pixels → AI model → verdict), with model download progress on first use
- Animated AI-score gauge with count-up, verdict, confidence, check counts and a 5-level scale
- Filterable check cards: All / Points to AI / Points to real / Neutral
- Grain, FFT pattern and ELA pixel maps with tap-to-enlarge lightbox
- File facts grid including pixel metrics (sigma, cv, peaks, maxZ, ELA ratio, video frames/tcv)
- Report actions: copy summary, download .txt / .json, share (Web Share API), check another file
- Recent-checks history in localStorage (name, verdict, score, date only — no file data), with clear button;
  tap an entry to reopen its saved report
- Mobile responsive, keyboard accessible, respects `prefers-reduced-motion`

## Credits
- AI-detection model: CommunityForensics-DeepfakeDet-ViT by buildborderless (MIT license),
  via Hugging Face; inference by onnxruntime-web.
- FoldSend button component: [React Bits](https://reactbits.dev/micro/fold-send) (JS-CSS variant,
  installed from the React Bits registry; uses the `motion` package). Source lives in `components/FoldSend.jsx`
  and `components/FoldSend.css`.
- Fonts: IBM Plex Sans + Bricolage Grotesque via `next/font`.
- 3D hero: Three.js.

## Privacy
Analysis is 100% client-side. The AI model (~23 MB) downloads once from Hugging Face and is kept in
your browser's Cache Storage; the file you check is never uploaded. The only other thing stored is the
recent-checks summary in your own browser's localStorage, which you can clear from the page at any time.

## Theme & credit
Dark-green editorial theme inspired by the RBP Imageworks template (big display type with an italic serif
accent, stat row, pricing-style feature cards, FAQ accordion, generous spacing) — adapted to ChiefJaggu,
no template text or images reused. 3D: Three.js pixel-terrain hero plus pointer-tilt feature/how cards.
Footer credit: **Made by [Spark](https://mespark.in)**.
