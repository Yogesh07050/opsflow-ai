import type { ComponentType } from "react";
import { AbsoluteFill, Audio, Sequence, interpolate, staticFile, useCurrentFrame } from "remotion";

import { Background } from "./components/Background";
import { AnalyticsScene } from "./scenes/AnalyticsScene";
import { AnywhereScene } from "./scenes/AnywhereScene";
import { ApprovalsScene, WorkflowScene } from "./scenes/ApprovalScenes";
import { CtaScene } from "./scenes/CtaScene";
import { IndustriesScene } from "./scenes/IndustriesScene";
import { IntroScene } from "./scenes/IntroScene";
import { LogoScene } from "./scenes/LogoScene";
import { RequestDetailScene, RequestNeedsInfoScene, RequestNewScene } from "./scenes/OperationsScenes";
import { ProblemScene } from "./scenes/ProblemScene";
import { ServicesScene } from "./scenes/ServicesScene";
import { SettingsScene } from "./scenes/SettingsScene";
import { TrustScene } from "./scenes/TrustScene";
import { WorkspaceIntroScene } from "./scenes/WorkspaceScenes";
import { fonts, VIDEO } from "./theme";
import timeline from "./timeline.json";

export interface TimelineScene {
  id: string;
  audio: string;
  audioSeconds: number;
  leadInFrames: number;
  from: number;
  durationInFrames: number;
}

export const SCENES: TimelineScene[] = timeline.scenes;
export const TOTAL_FRAMES: number = timeline.totalFrames;

export function sceneById(id: string): TimelineScene {
  const scene = SCENES.find((s) => s.id === id);
  if (!scene) throw new Error(`Unknown scene ${id}`);
  return scene;
}

const COMPONENTS: Record<string, ComponentType> = {
  intro: IntroScene,
  problem: ProblemScene,
  logo: LogoScene,
  "workspace-intro": WorkspaceIntroScene,
  "requests-new": RequestNewScene,
  "requests-detail": RequestDetailScene,
  "requests-needs-info": RequestNeedsInfoScene,
  approvals: ApprovalsScene,
  workflow: WorkflowScene,
  analytics: AnalyticsScene,
  settings: SettingsScene,
  trust: TrustScene,
  anywhere: AnywhereScene,
  industries: IndustriesScene,
  services: ServicesScene,
  cta: CtaScene,
};

const MUSIC_HIGH = 0.2;
const MUSIC_DUCKED = 0.085;
const DUCK_RAMP = 18;

/** Music sits under the narration: ducked while someone speaks, full between scenes, out at the end. */
function musicVolume(frame: number): number {
  let duck = 0;
  for (const scene of SCENES) {
    const start = scene.from + scene.leadInFrames;
    const end = start + scene.audioSeconds * VIDEO.fps;
    const d = Math.min((frame - start + DUCK_RAMP) / DUCK_RAMP, (end + DUCK_RAMP - frame) / DUCK_RAMP, 1);
    if (d > duck) duck = Math.max(0, d);
  }
  const base = MUSIC_HIGH - (MUSIC_HIGH - MUSIC_DUCKED) * duck;
  const fadeIn = interpolate(frame, [0, 40], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const fadeOut = interpolate(frame, [TOTAL_FRAMES - 80, TOTAL_FRAMES - 4], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return base * fadeIn * fadeOut;
}

export function Showcase() {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ fontFamily: fonts.sans, color: "#fff" }}>
      <Background absoluteFrame={frame} />
      {SCENES.map((scene) => {
        const Scene = COMPONENTS[scene.id];
        if (!Scene) throw new Error(`No component registered for scene ${scene.id}`);
        return (
          <Sequence key={scene.id} from={scene.from} durationInFrames={scene.durationInFrames} name={scene.id}>
            <Scene />
            <Sequence from={scene.leadInFrames} name={`${scene.id} · voice`}>
              <Audio src={staticFile(scene.audio)} />
            </Sequence>
          </Sequence>
        );
      })}
      <Audio src={staticFile("audio/music.wav")} volume={(f) => musicVolume(f)} name="music" />
    </AbsoluteFill>
  );
}
