import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { BrandMark } from "../components/BrandLockup";
import { brand, colors, fonts } from "../theme";

export function LogoScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const mark = springIn(frame, fps, 4, 90);
  const glow = 0.5 + 0.5 * Math.sin(frame / 14);

  return (
    <AbsoluteFill
      style={{
        opacity: sceneOpacity(frame, durationInFrames, 12, 18),
        alignItems: "center",
        justifyContent: "center",
        fontFamily: fonts.sans,
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 640,
          height: 640,
          borderRadius: "50%",
          background: `radial-gradient(circle, rgba(99,102,241,${0.28 + glow * 0.12}) 0%, transparent 62%)`,
          filter: "blur(8px)",
          opacity: mark,
        }}
      />
      <div style={{ display: "flex", alignItems: "center", gap: 30, transform: `scale(${0.9 + mark * 0.1})`, opacity: mark }}>
        <BrandMark size={118} radius={30} />
        <div
          style={{
            color: colors.text,
            fontSize: 112,
            fontWeight: 800,
            letterSpacing: "-0.045em",
            opacity: fadeIn(frame, 12, 16),
            transform: `translateX(${rise(frame, 12, 24, 24)}px)`,
          }}
        >
          OpsFlow <span style={{ color: colors.accent }}>AI</span>
        </div>
      </div>
      <div
        style={{
          marginTop: 34,
          color: colors.muted,
          fontSize: 28,
          fontWeight: 400,
          opacity: fadeIn(frame, 34, 18),
          transform: `translateY(${rise(frame, 34, 24)}px)`,
        }}
      >
        {brand.tagline}
      </div>
    </AbsoluteFill>
  );
}
