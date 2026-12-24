// Node tests for the pure logic: verdict fusion, crop planning/aggregation,
// and pixel maths. The browser-only parts (canvas decode, ONNX inference)
// are exercised by examples/index.html and the live site.
import { test } from "node:test";
import assert from "node:assert/strict";

import { buildReport, LEVELS } from "../src/verdict.js";
import { planCrops, aggregateCrops } from "../src/model.js";
import { analyzeGray, N } from "../src/pixels.js";

const meta = (evidence = []) => ({ verdict: "unknown", evidence, facts: {} });
const ev = (kind, title) => ({ kind, title, detail: "detail" });
const px = (over = {}) => ({ sigma: 1.0, cv: 0.25, peaks: 0, maxZ: 3, ela: null, ...over });

test("strong AI metadata evidence scores 97, High confidence", () => {
  const r = buildReport(meta([ev("strong", "AI tool named in the file: Midjourney")]), px(), false, null);
  assert.equal(r.score, 97);
  assert.equal(r.level.id, "ai");
  assert.equal(r.confidence, "High");
});

test("camera metadata + natural grain leans real", () => {
  const r = buildReport(
    meta([ev("real", "Camera details found in the file"), ev("real", "Photo date stored in the file")]),
    px({ sigma: 2.0, cv: 0.5 }),
    false,
    { pAi: 0.02 }
  );
  assert.ok(r.score < 25, `score ${r.score}`);
  assert.equal(r.level.id, "real");
});

test("no metadata alone is 'Can't tell', not an AI accusation", () => {
  // A Google/WhatsApp download: no origin details, model says 2% AI.
  const r = buildReport(meta([ev("weak", "No origin details in the file")]), px(), false, { pAi: 0.02 });
  assert.equal(r.level.id, "unclear");
  assert.ok(r.score >= 40 && r.score < 60, `score ${r.score}`);
});

test("high model score is strong evidence, capped at 94", () => {
  const r = buildReport(meta([ev("weak", "No origin details in the file")]), px(), false, { pAi: 0.99 });
  assert.equal(r.score, 94);
  assert.equal(r.level.id, "ai");
});

test("low model score barely moves the score (asymmetric fusion)", () => {
  // The model misses light AI edits (0% in our test), so a low score must
  // not cancel other signs: only -4.
  const base = buildReport(meta([ev("weak", "No origin details in the file")]), px(), false, null);
  const withModel = buildReport(meta([ev("weak", "No origin details in the file")]), px(), false, { pAi: 0.01 });
  assert.equal(base.score - withModel.score, 4);
});

test("model failure is reported honestly, verdict still produced", () => {
  const r = buildReport(meta([]), px(), false, { error: true });
  assert.ok(r.checks.some((c) => c.title === "AI model check unavailable"));
  assert.ok(r.score >= 5 && r.score <= 85);
});

test("score bands map to the five verdict levels", () => {
  assert.deepEqual(LEVELS.map((l) => l.id), ["real", "possibly-real", "unclear", "possibly-ai", "ai"]);
  const ai = buildReport(meta([ev("weak", "No origin details in the file")]), px({ sigma: 0.2, cv: 0.1, peaks: 3, maxZ: 8 }), false, { pAi: 0.8 });
  assert.equal(ai.level.id, "ai");
});

test("planCrops: plain photo gets one full framing", () => {
  const crops = planCrops(1200, 900, { x: 0, y: 0, w: 1200, h: 900, screenshot: false });
  assert.deepEqual(crops.map((c) => c.name), ["full"]);
});

test("planCrops: screenshot gets content band + end tiles", () => {
  const rect = { x: 0, y: 300, w: 1080, h: 1080, screenshot: true };
  const crops = planCrops(1080, 1920, rect);
  assert.equal(crops[0].name, "full");
  assert.ok(crops.some((c) => c.name === "content"));
});

test("aggregateCrops: max wins, lone tile is dampened", () => {
  assert.equal(aggregateCrops([{ name: "full", p: 0.2 }, { name: "content", p: 0.95 }]), 0.95);
  const lone = aggregateCrops([{ name: "full", p: 0.1 }, { name: "tile-top", p: 0.95 }]);
  assert.ok(lone < 0.95 && lone > 0.5, `lone tile dampened to ${lone}`);
});

test("analyzeGray: flat image has ~no grain, noisy image has grain", () => {
  const flat = new Float32Array(N * N).fill(128);
  const a = analyzeGray(flat);
  assert.ok(a.sigma < 0.8, `flat sigma ${a.sigma}`);

  // Deterministic pseudo-noise so the test never flakes.
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const noisy = new Float32Array(N * N);
  for (let i = 0; i < noisy.length; i++) noisy[i] = 128 + (rand() - 0.5) * 30;
  const b = analyzeGray(noisy);
  assert.ok(b.sigma > 1.5, `noisy sigma ${b.sigma}`);
});
