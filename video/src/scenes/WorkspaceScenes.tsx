import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, keyframes, progress, rise, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Callout } from "../components/Callout";
import { Headline } from "../components/Headline";
import { colors, fonts } from "../theme";

const ROLES: Array<{ name: string; blurb: string }> = [
  { name: "Owner", blurb: "members · settings · policies" },
  { name: "Admin", blurb: "operations · workflows · integrations" },
  { name: "Manager", blurb: "reviews & approvals" },
  { name: "Employee", blurb: "submits & tracks requests" },
];

/** Chapter 01 opener: headline left, dashboard window entering from the right. */
export function WorkspaceIntroScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const windowIn = springIn(frame, fps, 10, 70);
  const drift = keyframes(frame, [
    [0, 1],
    [durationInFrames, 1.05],
  ]);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div style={{ position: "absolute", left: 120, top: 250, width: 640 }}>
        <Headline
          eyebrow="01 · Your workspace"
          title={
            <>
              One workspace.
              <br />
              Clear roles.
              <br />
              Nothing unaccounted for.
            </>
          }
          subtitle="Each role sees exactly what it should — and the rules live on the server, not in the interface."
          width={620}
          delay={6}
        />
        <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 34 }}>
          {ROLES.map((role, i) => (
            <div
              key={role.name}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 14,
                opacity: fadeIn(frame, 60 + i * 12, 14),
                transform: `translateX(${rise(frame, 60 + i * 12, 20, -18)}px)`,
              }}
            >
              <span
                style={{
                  minWidth: 104,
                  textAlign: "center",
                  padding: "6px 12px",
                  borderRadius: 999,
                  background: i === 0 ? "rgba(99,102,241,0.22)" : colors.card,
                  border: `1px solid ${i === 0 ? colors.cardActiveBorder : colors.cardBorder}`,
                  color: i === 0 ? "#C7D2FE" : colors.textSoft,
                  fontSize: 15,
                  fontWeight: 600,
                }}
              >
                {role.name}
              </span>
              <span style={{ color: colors.muted, fontSize: 16 }}>{role.blurb}</span>
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          position: "absolute",
          left: 790,
          top: 170,
          opacity: windowIn,
          transform: `translateX(${(1 - windowIn) * 80}px) scale(${0.96 + windowIn * 0.04})`,
          transformOrigin: "left center",
        }}
      >
        <BrowserFrame screen="dashboard.png" url="opsflow.app/dashboard" width={1090} zoom={drift} focus={{ x: 0.3, y: 0.3 }} />
      </div>
    </AbsoluteFill>
  );
}

export interface ScreenSceneProps {
  screens: Array<{ file: string; focus: { x: number; y: number }; zoomFrom: number; zoomTo: number }>;
  url: string;
  callout: { number: string; title: string; subtitle: string };
}

/** Full-width window that zooms towards a region, optionally cross-fading to further screens. */
export function ScreenScene({ screens, url, callout }: ScreenSceneProps) {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const enter = springIn(frame, fps, 0, 80);
  const segment = durationInFrames / screens.length;

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div
        style={{
          position: "absolute",
          left: 210,
          top: 118,
          opacity: enter,
          transform: `translateY(${(1 - enter) * 40}px)`,
        }}
      >
        {screens.map((screen, i) => {
          const start = i * segment;
          const end = start + segment;
          const local = frame - start;
          const visible = i === 0 ? 1 : fadeIn(frame, start, 14);
          const zoom = screen.zoomFrom + (screen.zoomTo - screen.zoomFrom) * progress(local, 0, segment);
          const show = frame >= start - 1 && (i === screens.length - 1 || frame < end + 14);
          if (!show) return null;
          return (
            <div key={screen.file} style={{ position: i === 0 ? "relative" : "absolute", inset: 0, opacity: visible }}>
              <BrowserFrame screen={screen.file} url={url} width={1500} zoom={zoom} focus={screen.focus} />
            </div>
          );
        })}
      </div>
      <Callout number={callout.number} title={callout.title} subtitle={callout.subtitle} delay={16} />
    </AbsoluteFill>
  );
}
