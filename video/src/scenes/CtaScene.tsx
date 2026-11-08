import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { BrandMark } from "../components/BrandLockup";
import { colors, fonts } from "../theme";

export function CtaScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const enter = springIn(frame, fps, 6, 80);
  const glow = 0.5 + 0.5 * Math.sin(frame / 16);

  return (
    <AbsoluteFill
      style={{
        opacity: sceneOpacity(frame, durationInFrames, 14, 40),
        alignItems: "center",
        justifyContent: "center",
        fontFamily: fonts.sans,
      }}
    >
      <div
        style={{
          position: "absolute",
          width: 900,
          height: 500,
          borderRadius: "50%",
          background: `radial-gradient(ellipse, rgba(99,102,241,${0.22 + glow * 0.1}) 0%, transparent 65%)`,
          filter: "blur(12px)",
        }}
      />
      <div
        style={{
          color: colors.text,
          fontSize: 104,
          fontWeight: 800,
          letterSpacing: "-0.04em",
          opacity: enter,
          transform: `translateY(${(1 - enter) * 30}px)`,
        }}
      >
        Let&apos;s build <span style={{ color: colors.accent }}>yours.</span>
      </div>
      <div
        style={{
          marginTop: 40,
          display: "flex",
          alignItems: "center",
          gap: 14,
          opacity: fadeIn(frame, 40, 18),
          transform: `translateY(${rise(frame, 40, 22)}px)`,
        }}
      >
        <BrandMark size={34} radius={9} />
        <span style={{ color: colors.textSoft, fontSize: 22, fontWeight: 600, letterSpacing: "0.02em" }}>OpsFlow AI</span>
        <span style={{ color: colors.muted, fontSize: 20 }}>· production-grade AI operations, delivered end to end</span>
      </div>
    </AbsoluteFill>
  );
}
