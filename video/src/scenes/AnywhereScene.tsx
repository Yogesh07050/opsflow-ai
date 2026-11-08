import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Callout } from "../components/Callout";
import { PhoneFrame } from "../components/PhoneFrame";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

const STACK = ["Docker Compose", "Render Blueprint", "PostgreSQL", "Redis", "Celery", "S3 storage", "Nginx"];

export function AnywhereScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("anywhere");
  const stackAt = Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * 0.5);

  const desktopIn = springIn(frame, fps, 4, 70);
  const phoneIn = springIn(frame, fps, 16, 80);
  const phone2In = springIn(frame, fps, 26, 80);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div
        style={{
          position: "absolute",
          top: 118,
          width: "100%",
          textAlign: "center",
          color: colors.accent,
          fontSize: 15,
          fontWeight: 700,
          letterSpacing: "0.3em",
          opacity: fadeIn(frame, 4, 14),
        }}
      >
        10 · ANYWHERE
      </div>

      <div
        style={{
          position: "absolute",
          left: 150,
          top: 190,
          opacity: desktopIn,
          transform: `translateY(${(1 - desktopIn) * 40}px) scale(${0.96 + desktopIn * 0.04})`,
          transformOrigin: "center bottom",
        }}
      >
        <BrowserFrame screen="requests.png" url="opsflow.app/requests" width={1120} />
      </div>

      <div
        style={{
          position: "absolute",
          left: 1250,
          top: 230,
          opacity: phone2In * 0.9,
          transform: `translateY(${(1 - phone2In) * 50}px) rotate(-4deg)`,
        }}
      >
        <PhoneFrame screen="mobile-request.png" width={270} />
      </div>
      <div
        style={{
          position: "absolute",
          left: 1440,
          top: 170,
          opacity: phoneIn,
          transform: `translateY(${(1 - phoneIn) * 50}px) rotate(3deg)`,
        }}
      >
        <PhoneFrame screen="mobile-approvals.png" width={300} />
      </div>

      <div
        style={{
          position: "absolute",
          bottom: 56,
          left: 0,
          width: "100%",
          display: "flex",
          justifyContent: "center",
          gap: 12,
        }}
      >
        {STACK.map((item, i) => (
          <span
            key={item}
            style={{
              padding: "9px 16px",
              borderRadius: 999,
              background: colors.chip,
              border: `1px solid ${colors.chipBorder}`,
              color: colors.textSoft,
              fontSize: 16,
              fontWeight: 600,
              opacity: fadeIn(frame, stackAt + i * 5, 10),
              transform: `translateY(${rise(frame, stackAt + i * 5, 16, 14)}px)`,
            }}
          >
            {item}
          </span>
        ))}
      </div>

      <Callout number="05" title="Desktop, tablet, phone" subtitle="Responsive, accessible, one Docker Compose stack" delay={18} />
    </AbsoluteFill>
  );
}
