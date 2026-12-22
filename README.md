# Spitejom

Checks photos and videos for signs of AI generation. Everything runs in the browser; files are never uploaded.

## Run locally
    npm install
    npm run dev      # http://localhost:3000

Production build:
    npm run build
    npm start

## Deploy
    git init && git add . && git commit -m "Spitejom"
    # push to a GitHub repo, then import the repo at vercel.com/new (no settings needed)

## What it checks
Metadata naming AI tools, IPTC "AI-generated" labels, C2PA Content Credentials, camera/device metadata,
camera grain (sigma / variation), FFT repeating-pattern peaks, ELA edit map (JPEG), video grain steadiness
across 6 sampled frames, and weak traits (typical AI output sizes, missing metadata, very short clips).
It cannot prove a file is real: metadata can be stripped or forged.

## Features (v2)
- Premium dark-glass UI with a live Three.js pixel-terrain hero that takes on your file's colours and grain
- Upload by drag & drop, tap-to-choose, or paste from clipboard (Ctrl+V), with preview, file facts,
  change/remove, and friendly error + retry states
- **FoldSend check button** (React Bits, JS-CSS variant): press it and a paper plane folds and flies
  while the analysis runs locally — success shows "Done", failure offers "Try again"
- Step-by-step analysis progress (hidden data → pixels → verdict)
- Animated AI-score gauge with count-up, verdict, confidence, check counts and a 5-level scale
- Filterable check cards: All / Points to AI / Points to real / Neutral
- Grain, FFT pattern and ELA pixel maps with tap-to-enlarge lightbox
- File facts grid including pixel metrics (sigma, cv, peaks, maxZ, ELA ratio, video frames/tcv)
- Report actions: copy summary, download .txt / .json, share (Web Share API), check another file
- Recent-checks history in localStorage (name, verdict, score, date only — no file data), with clear button;
  tap an entry to reopen its saved report
- Mobile responsive, keyboard accessible, respects `prefers-reduced-motion`

## Credits
- FoldSend button component: [React Bits](https://reactbits.dev/micro/fold-send) (JS-CSS variant,
  installed from the React Bits registry; uses the `motion` package). Source lives in `components/FoldSend.jsx`
  and `components/FoldSend.css`.
- Fonts: IBM Plex Sans + Bricolage Grotesque via `next/font`.
- 3D hero: Three.js.

## Privacy
Analysis is 100% client-side. The only thing stored is the recent-checks summary in your own browser's
localStorage, which you can clear from the page at any time.

## Theme & credit
Dark-green editorial theme inspired by the RBP Imageworks template (big display type with an italic serif
accent, stat row, pricing-style feature cards, FAQ accordion, generous spacing) — adapted to Spitejom,
no template text or images reused. 3D: Three.js pixel-terrain hero plus pointer-tilt feature/how cards.
Footer credit: **Made by [Spark](https://mespark.in)**.
