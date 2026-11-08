import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, progress, sceneOpacity, springIn } from "../anim";
import { fonts } from "../theme";
import { BrandLockup } from "./BrandLockup";
import { BrowserFrame } from "./BrowserFrame";
import { Callout } from "./Callout";
import { Tilt } from "./motion";

export interface ScreenShot {
  file: string;
  focus: { x: number; y: number };
  zoomFrom: number;
  zoomTo: number;
  /** Overlays drawn on top of this screenshot (fractions of the content area). */
  overlay?: ReactNode;
}

export interface ScreenSceneProps {
  screens: ScreenShot[];
  url: string;
  callout: { number: string; title: string; subtitle: string; delay?: number };
  /** Frame at which each screenshot starts (defaults to equal segments). */
  cuts?: number[];
  width?: number;
  left?: number;
  top?: number;
  tilt?: number;
  children?: ReactNode;
}

/**
 * Framed application screen that zooms towards a region, cross-fading to further screenshots
 * at `cuts`, with a gentle 3D drift and per-screenshot overlays (spotlights, cursors, chips).
 */
export function ScreenScene({ screens, url, callout, cuts, width = 1500, left = 210, top = 118, tilt = 1, children }: ScreenSceneProps) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const enter = springIn(frame, fps, 0, 80);
  const starts = cuts ?? screens.map((_, i) => (i * durationInFrames) / screens.length);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <Tilt intensity={tilt} style={{ position: "absolute", left, top, opacity: enter, transform: `translateY(${(1 - enter) * 40}px)` }}>
        <div style={{ position: "relative" }}>
          {screens.map((screen, i) => {
            const start = starts[i] ?? 0;
            const end = starts[i + 1] ?? durationInFrames;
            const local = frame - start;
            const visible = i === 0 ? 1 : fadeIn(frame, start, 14);
            const zoom = screen.zoomFrom + (screen.zoomTo - screen.zoomFrom) * progress(local, 0, end - start);
            const show = frame >= start - 1 && (i === screens.length - 1 || frame < end + 14);
            if (!show) return null;
            return (
              <div key={`${screen.file}-${i}`} style={{ position: i === 0 ? "relative" : "absolute", inset: 0, opacity: visible }}>
                <BrowserFrame screen={screen.file} url={url} width={width} zoom={zoom} focus={screen.focus}>
                  {screen.overlay}
                </BrowserFrame>
              </div>
            );
          })}
        </div>
      </Tilt>
      {children}
      <Callout number={callout.number} title={callout.title} subtitle={callout.subtitle} delay={callout.delay ?? 16} />
    </AbsoluteFill>
  );
}

/** Frame (within a scene) at which a fraction of the narration has been spoken. */
export function speechFrame(scene: { leadInFrames: number; audioSeconds: number }, fraction: number, fps = 30): number {
  return Math.round(scene.leadInFrames + scene.audioSeconds * fps * fraction);
}
