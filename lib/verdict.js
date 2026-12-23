export const LEVELS = [
  { id: "real", label: "Likely real", text: "This file shows strong signs of a real camera capture. That is a good sign, not a guarantee — always consider where it came from." },
  { id: "possibly-real", label: "Possibly real", text: "More signs point to a real camera capture than to AI, but it is not certain. Read the reasons below before trusting it." },
  { id: "unclear", label: "Can't tell", text: "This file does not give enough clues either way. That is very common with screenshots and files forwarded through apps, because forwarding removes most evidence." },
  { id: "possibly-ai", label: "Possibly AI", text: "Several signs look like AI output, but none of them is proof on its own. Ask for the original file before trusting or sharing it." },
  { id: "ai", label: "Likely AI-generated", text: "Strong signs point to this being made or edited with AI. Treat it as AI-made unless the sender can show the original file or a trusted source." },
];
const NEXT = {
  ai: "Treat it as AI-made unless the sender can show the original file or a source.",
  "possibly-ai": "Try to get the original file (not a screenshot) and test that. A reverse image search can show where it first appeared.",
  unclear: "Ask for the original file straight from the camera or phone, then test it again. Forwarded and screenshotted copies lose most clues.",
  "possibly-real": "Good sign, but check the source too. Metadata can be copied and pixels can be re-saved.",
  real: "Still confirm where it came from. No tool can be 100% sure.",
};

export function buildReport(meta, px, isVideo, model = null) {
  const checks = []; let score = 50;
  const add = (state, title, plain, w = 0) => { checks.push({ state, title, plain, w }); score += w; };
  const k = isVideo ? 0.5 : 1;
  const strong = meta.evidence.filter((e) => e.kind === "strong");

  for (const e of meta.evidence) {
    if (e.kind === "strong") add("flag", e.title, "The file itself says an AI tool made it. This is the strongest kind of evidence.");
    else if (e.kind === "real") add("ok", e.title, e.detail + " This can be faked, so it supports but does not prove authenticity.", e.title.startsWith("Camera details") ? -18 : -6);
    else if (e.kind === "info") add("info", e.title, e.detail);
    else add("flag", e.title, e.detail, e.title.startsWith("No origin") ? 12 : e.title.startsWith("Size") ? 6 : e.title.startsWith("Very short") ? 4 : 3);
  }

  if (!px) add("info", "Pixel checks skipped", "The image is smaller than 256 × 256 pixels or could not be decoded, so grain and pattern checks were not possible.");
  else {
    const { sigma, cv, peaks, maxZ } = px;
    if (sigma < 0.8) add("flag", "Almost no camera grain", "Real cameras leave tiny random grain in every photo. This file has almost none, which is common in AI images and heavily smoothed files.", Math.round(16 * k));
    else if (sigma >= 1.5 && cv >= 0.3 && model?.screenshot) add("info", "Grain not counted (screenshot)", "This looks like a screenshot, so the grain measured here is picture texture and re-compression, not camera sensor grain. It is not counted for or against the file.");
    else if (sigma >= 1.5 && cv >= 0.3) add("ok", "Natural camera-like grain", "The tiny grain varies naturally across the picture, the way a camera sensor leaves it.", Math.round(-6 * k));
    else add("info", "Moderate grain", "The grain level is neither clearly camera-like nor clearly artificial.");
    if (sigma >= 0.8 && cv < 0.2) add("flag", "Grain is unusually even", "The grain is spread almost perfectly evenly. Camera grain normally changes between bright and dark areas.", Math.round(8 * k));
    if (maxZ >= 6 && peaks >= 2) add("flag", "Repeating artificial pattern", "The pixel structure contains a regular pattern that some AI image generators leave behind when they build or enlarge an image.", Math.round(10 * k));
    else add("ok", "No artificial pattern found", "No repeating pattern typical of AI upscaling was found in the pixels.", Math.round(-1 * k));
    if (px.ela && px.ela.ratio > 3) add("flag", "Parts may be edited", "Some areas compress differently from the rest, which can mean they were edited or pasted in. Many normal edits do this too.", 10);
    else if (px.ela && px.ela.ratio > 2) add("flag", "Uneven compression", "Compression is somewhat uneven across the image, a weak sign of editing or AI retouching.", 5);
    else if (px.ela) add("info", "Compression looks uniform", "The whole image compresses in a consistent way, with no obvious pasted-in areas.");
    if (isVideo && px.frames >= 3) {
      if (px.tcv > 0.35) add("flag", "Grain changes between frames", "The grain level jumps around from frame to frame. Real video keeps it fairly steady.", 8);
      else add("ok", "Steady grain across frames", `${px.frames} frames were compared and the grain stayed consistent.`, -4);
    }
  }
  // AI model signal — deliberately ASYMMETRIC. In our own test (118 labelled
  // images) this model caught 92% of fully AI-generated images and never
  // false-flagged a clean real photo, so a high score is strong evidence.
  // But it caught 0% of AI-edited real photos, so a low score is weak
  // evidence and must not cancel metadata/pixel signs of editing.
  let modelCap = 85;
  if (model && typeof model.pAi === "number") {
    const pct = Math.round(model.pAi * 100);
    const where = isVideo ? " on a frame from this video" : "";
    const shot = model.screenshot ? " This file looks like a screenshot, so the model was also shown the picture area with the black bars and app buttons cropped away." : "";
    if (model.pAi >= 0.9) {
      add("flag", `AI model score: ${pct}% AI`, `An AI-detection model running in your browser looked at the picture${where} and is ${pct}% sure it was generated by AI.${shot} In our testing this model rarely says this about real photos. It is still one clue, not proof.`, 35);
      modelCap = 94;
    } else if (model.pAi >= 0.75) {
      add("flag", `AI model score: ${pct}% AI`, `An AI-detection model running in your browser thinks this${isVideo ? " video frame" : ""} was probably generated by AI (${pct}%).${shot} Compression and heavy filters can fool it, so read it with the other checks.`, 28);
      modelCap = 92;
    } else if (model.pAi >= 0.5) {
      add("flag", `AI model score: ${pct}% AI`, `An AI-detection model running in your browser leans towards AI-generated (${pct}%), but it is not confident.${shot} Treat this as a weak clue.`, 18);
    } else if (model.pAi >= 0.3) {
      add("info", `AI model score: ${pct}% AI`, `An AI-detection model running in your browser is unsure (${pct}% AI). That happens with compressed, filtered and AI-edited photos.`);
    } else {
      add("ok", `AI model score: ${pct}% AI`, `An AI-detection model running in your browser thinks this looks like a real capture (${pct}% AI). Careful: this model misses light AI edits of real photos, so this does not clear the file on its own.`, -4);
    }
  } else if (model && model.error) {
    add("info", "AI model check unavailable", "The AI-detection model could not be loaded this time (it downloads once, about 23 MB, then stays in your browser). The verdict below uses the metadata and pixel checks only.");
  }
  score = strong.length ? 97 : Math.min(modelCap, Math.max(5, score));
  const level = score >= 75 ? 4 : score >= 60 ? 3 : score >= 40 ? 2 : score >= 25 ? 1 : 0;
  const scored = checks.filter((c) => c.w !== 0 || c.state === "flag");
  const dir = scored.filter((c) => c.state === "flag").length, opp = scored.filter((c) => c.state === "ok").length;
  const confidence = strong.length ? "High" : scored.length >= 4 && Math.max(dir, opp) / scored.length >= 0.8 ? "Medium" : "Low";
  return { score, level: LEVELS[level], next: NEXT[LEVELS[level].id], confidence, checks, count: checks.filter((c) => c.state !== "info").length };
}
