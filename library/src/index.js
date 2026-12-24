// ChiefJaggu — check whether a photo or video looks AI-generated or
// real-camera-made, entirely in the browser. The file is never uploaded.
//
//   import { checkPhoto } from "chiefjaggu";
//   const result = await checkPhoto(file);
//   console.log(result.score, result.verdict); // 0-100, "ai" | "possibly-ai" | ...
//
// How it works (same engine as https://chiefjaggu.mespark.in):
//   1. Metadata checks — AI-tool names, IPTC AI labels, C2PA, camera EXIF.
//   2. Pixel checks — camera grain, repeating AI patterns, edit (ELA) map.
//   3. An in-browser AI-detection model (CommunityForensics, MIT, ~23 MB),
//      lazy-loaded on the first check and cached afterwards.
// The three signals are fused into one honest score. The model is weighted
// asymmetrically: a high model score counts a lot, a low one counts very
// little, because in our own testing it caught 92% of fully AI-generated
// images and 100% of real photos, but 0% of light AI edits of real photos.
// No tool can prove a file is real — this library shows evidence, not proof.

import { analyzeFile } from "./analyze.js";
import { analyzeImageFile, analyzeVideoFile } from "./pixels.js";
import { buildReport, LEVELS } from "./verdict.js";

export { LEVELS, buildReport };
export { analyzeFile } from "./analyze.js";
export { analyzeGray } from "./pixels.js";

/**
 * Check a photo (or video) file in the browser. Nothing is uploaded.
 *
 * @param {File|Blob} file - the photo/video to check (e.g. from an
 *   <input type="file">, drag-and-drop, or clipboard paste).
 * @param {object} [options]
 * @param {boolean} [options.useModel=true] - run the in-browser AI model.
 *   Set false for a fast metadata + pixel-only check (no ~23 MB download).
 * @param {(p: {phase: string, percent: number}) => void} [options.onProgress]
 *   - model download/load progress: phase is "download" | "cached" |
 *     "loading" | "running", percent is 0-100.
 * @param {boolean} [options.includeMaps=false] - also return the noise /
 *   spectrum map images (data URLs) and terrain data used by the website UI.
 * @param {string} [options.modelUrl] - self-host the model file instead of
 *   fetching the stock int8 ONNX from Hugging Face.
 * @param {string} [options.wasmPaths] - self-host the onnxruntime-web WASM
 *   files instead of loading them from the jsDelivr CDN.
 * @returns {Promise<{
 *   score: number,            // 0-100, higher = more likely AI-generated
 *   verdict: string,          // "real" | "possibly-real" | "unclear" | "possibly-ai" | "ai"
 *   verdictLabel: string,     // "Likely real" ... "Likely AI-generated"
 *   verdictText: string,      // plain-language explanation of the verdict
 *   confidence: string,       // "Low" | "Medium" | "High"
 *   next: string,             // suggested next step for the user
 *   checks: Array<{state: string, title: string, plain: string, w: number}>,
 *   facts: object,            // name, type, size, width, height (, duration)
 *   isVideo: boolean,
 *   model: null | { pAi: number, screenshot: boolean, crops: Array, model: string },
 *   modelError: boolean,      // true if the model could not load (verdict
 *                             // then uses metadata + pixel checks only)
 *   pixels: null | object,    // grain/pattern numbers (+ maps if requested)
 * }>}
 */
export async function checkPhoto(file, options = {}) {
  if (!file || typeof file.arrayBuffer !== "function") {
    throw new TypeError("checkPhoto(file): file must be a File or Blob");
  }
  const {
    useModel = true,
    onProgress,
    includeMaps = false,
    modelUrl,
    wasmPaths,
  } = options;

  const isVideo = (file.type || "").startsWith("video/");

  // 1) Metadata evidence, 2) pixel evidence — both local, no network.
  const meta = await analyzeFile(file);
  const px = isVideo ? await analyzeVideoFile(file) : await analyzeImageFile(file);

  // 3) AI model signal — lazy-loaded so importing this library stays light
  //    and the ~23 MB model only downloads when a check actually runs.
  let model = null;
  let modelError = false;
  if (useModel) {
    try {
      const { runModelCheck } = await import("./model.js");
      model = await runModelCheck(file, isVideo, onProgress, meta.facts, {
        modelUrl,
        wasmPaths,
      });
    } catch {
      // Honest fallback: the report says the model check was unavailable
      // instead of silently pretending it ran.
      model = { error: true };
      modelError = true;
    }
  }

  const report = buildReport(meta, px, isVideo, model);

  let pixels = null;
  if (px) {
    const { sigma, cv, peaks, maxZ, frames, tcv, ela, maps, terrain } = px;
    pixels = {
      sigma, cv, peaks, maxZ,
      ...(frames !== undefined ? { frames, tcv } : {}),
      elaRatio: ela ? ela.ratio : null,
      ...(includeMaps ? { maps, terrain } : {}),
    };
  }

  return {
    score: report.score,
    verdict: report.level.id,
    verdictLabel: report.level.label,
    verdictText: report.level.text,
    confidence: report.confidence,
    next: report.next,
    checks: report.checks,
    facts: meta.facts,
    isVideo,
    model: model && !model.error ? model : null,
    modelError,
    pixels,
  };
}

/** Same as checkPhoto — reads better when the file is a video. */
export const checkVideo = checkPhoto;

/** Same as checkPhoto — for when you don't know the file type up front. */
export const checkFile = checkPhoto;

/**
 * Free the AI model session and its WASM memory (e.g. before running
 * another heavy in-browser engine like OCR). The next check reloads the
 * model from cache — no re-download.
 */
export async function releaseModel() {
  const { releaseModelSession } = await import("./model.js");
  return releaseModelSession();
}

export default checkPhoto;
