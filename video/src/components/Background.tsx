import { AbsoluteFill, random, useCurrentFrame } from "remotion";

import { colors, VIDEO } from "../theme";

const PARTICLES = Array.from({ length: 70 }, (_, i) => ({
  x: random(`px-${i}`) * VIDEO.width,
  y: random(`py-${i}`) * VIDEO.height,
  size: 1.5 + random(`ps-${i}`) * 2.5,
  speed: 0.12 + random(`pv-${i}`) * 0.25,
  phase: random(`pp-${i}`) * Math.PI * 2,
  alpha: 0.25 + random(`pa-${i}`) * 0.5,
}));

interface BackgroundProps {
  /** Absolute frame of the whole film so the glow drifts continuously across scenes. */
  absoluteFrame: number;
}

export function Background({ absoluteFrame }: BackgroundProps) {
  const frame = useCurrentFrame();
  const t = absoluteFrame / VIDEO.fps;
  const gx = 22 + Math.sin(t / 19) * 10;
  const gy = 18 + Math.cos(t / 23) * 8;
  const hx = 82 - Math.sin(t / 17) * 9;
  const hy = 86 + Math.cos(t / 21) * 6;

  return (
    <AbsoluteFill style={{ backgroundColor: colors.bg, overflow: "hidden" }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(60rem 36rem at ${gx}% ${gy}%, ${colors.glowA}, transparent 62%),
                       radial-gradient(52rem 34rem at ${hx}% ${hy}%, ${colors.glowB}, transparent 64%),
                       radial-gradient(40rem 26rem at 55% 50%, ${colors.glowC}, transparent 70%)`,
        }}
      />
      {PARTICLES.map((p, i) => {
        const y = ((p.y - absoluteFrame * p.speed) % (VIDEO.height + 40) + VIDEO.height + 40) % (VIDEO.height + 40) - 20;
        const twinkle = 0.6 + 0.4 * Math.sin(frame / 18 + p.phase);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: p.x,
              top: y,
              width: p.size,
              height: p.size,
              borderRadius: "50%",
              backgroundColor: "#C7D2FE",
              opacity: p.alpha * twinkle,
              boxShadow: `0 0 ${p.size * 3}px rgba(165, 180, 252, 0.6)`,
            }}
          />
        );
      })}
      <AbsoluteFill
        style={{
          background: "radial-gradient(120rem 70rem at 50% 50%, transparent 55%, rgba(3, 6, 18, 0.65) 100%)",
        }}
      />
    </AbsoluteFill>
  );
}
