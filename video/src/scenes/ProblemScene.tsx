import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, progress, rise, sceneOpacity, springIn } from "../anim";
import { colors, fonts } from "../theme";

/** A generic assistant "approving" a purchase — confidently, with nobody accountable. */
export function ProblemScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();

  const cardIn = springIn(frame, fps, 6, 120);
  const strike = progress(frame, 70, 92);
  const stampIn = springIn(frame, fps, 96, 220);
  const captionAt = 120;

  return (
    <AbsoluteFill
      style={{
        opacity: sceneOpacity(frame, durationInFrames, 12, 16),
        alignItems: "center",
        justifyContent: "center",
        fontFamily: fonts.sans,
      }}
    >
      <div style={{ position: "relative", opacity: cardIn, transform: `translateY(${(1 - cardIn) * 30}px)` }}>
        <div
          style={{
            width: 920,
            background: "#FFFFFF",
            borderRadius: 18,
            padding: "28px 34px 30px",
            boxShadow: "0 40px 120px rgba(2, 6, 23, 0.6)",
          }}
        >
          <div style={{ color: "#94A3B8", fontSize: 12, fontWeight: 700, letterSpacing: "0.22em" }}>
            GENERIC AI ASSISTANT
          </div>
          <div
            style={{
              position: "relative",
              marginTop: 14,
              color: "#0F172A",
              fontSize: 28,
              lineHeight: 1.35,
              whiteSpace: "nowrap",
              display: "inline-block",
            }}
          >
            Sure! <strong>Approved</strong> ✅ — the $7,200 laptop order is marked as <strong>paid</strong>.
            <div
              style={{
                position: "absolute",
                left: 0,
                top: "50%",
                height: 4,
                width: `${strike * 100}%`,
                background: colors.danger,
                borderRadius: 2,
                transform: "translateY(-50%) rotate(-1.2deg)",
                transformOrigin: "left center",
              }}
            />
          </div>
          <div style={{ marginTop: 16, display: "flex", gap: 10 }}>
            {["No policy checked", "No approver", "No record"].map((t, i) => (
              <span
                key={t}
                style={{
                  padding: "6px 12px",
                  borderRadius: 999,
                  background: "#FEF2F2",
                  color: "#B91C1C",
                  fontSize: 14,
                  fontWeight: 600,
                  opacity: fadeIn(frame, 100 + i * 8, 10),
                }}
              >
                {t}
              </span>
            ))}
          </div>
        </div>

        <div
          style={{
            position: "absolute",
            right: -70,
            top: -48,
            padding: "10px 22px",
            border: `4px solid ${colors.danger}`,
            borderRadius: 10,
            color: colors.danger,
            fontSize: 34,
            fontWeight: 800,
            letterSpacing: "0.12em",
            background: "rgba(254, 242, 242, 0.92)",
            transform: `rotate(-12deg) scale(${1.9 - stampIn * 0.9})`,
            opacity: stampIn,
            boxShadow: "0 20px 50px rgba(127, 29, 29, 0.35)",
          }}
        >
          UNCHECKED
        </div>
      </div>

      <div
        style={{
          marginTop: 44,
          color: colors.textSoft,
          fontSize: 28,
          fontWeight: 500,
          letterSpacing: "-0.01em",
          opacity: fadeIn(frame, captionAt, 16),
          transform: `translateY(${rise(frame, captionAt, 22)}px)`,
        }}
      >
        Confident. Fast. <span style={{ color: colors.danger }}>Nobody signed off.</span>
      </div>
    </AbsoluteFill>
  );
}
