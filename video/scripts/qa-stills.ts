/**
 * Render one still per scene (plus a few extra moments) for visual QA without a full render.
 *
 *   npm run qa            # defaults: ~55% into every scene, plus late moments of the long ones
 *   npm run qa -- 150,900 # explicit frames
 *
 * Output: out/qa/frame-<n>.png
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { bundle } from "@remotion/bundler";
import { renderStill, selectComposition } from "@remotion/renderer";

import timeline from "../src/timeline.json" with { type: "json" };

const dir = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(dir, "../out/qa");
mkdirSync(outDir, { recursive: true });

function defaultFrames(): number[] {
  const frames: number[] = [];
  for (const scene of timeline.scenes) {
    frames.push(scene.from + Math.round(scene.durationInFrames * 0.55));
    if (scene.durationInFrames > 600) frames.push(scene.from + Math.round(scene.durationInFrames * 0.92));
    if (scene.id === "intro") frames.push(scene.from + Math.round(scene.durationInFrames * 0.3));
  }
  return frames;
}

async function main(): Promise<void> {
  const frames = process.argv[2] ? process.argv[2].split(",").map(Number) : defaultFrames();
  console.log("bundling…");
  const serveUrl = await bundle({
    entryPoint: path.resolve(dir, "../src/index.ts"),
    publicDir: path.resolve(dir, "../public"),
  });
  const composition = await selectComposition({ serveUrl, id: "Showcase" });
  for (const frame of frames) {
    const output = path.join(outDir, `frame-${String(frame).padStart(5, "0")}.png`);
    await renderStill({ composition, serveUrl, frame, output, imageFormat: "png" });
    console.log("rendered", path.relative(process.cwd(), output));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
