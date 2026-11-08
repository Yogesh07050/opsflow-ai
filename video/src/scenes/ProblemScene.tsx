import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, progress, rise, sceneOpacity, springIn } from "../anim";
import { Typewriter } from "../components/motion";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

function at(fraction: number): number {
  const scene = sceneById("problem");
  return Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * fraction);
}

const THREADS = [
  { from: "Ethan", text: "Re: Re: laptops — can someone approve? (quote attached again)", x: 120, y: 150, rot: -4 },
  { from: "Finance", text: "Which sheet is the live one? v7_final_FINAL.xlsx", x: 1180, y: 190, rot: 3 },
  { from: "Maya", text: "I thought you approved this last week?", x: 240, y: 760, rot: 2 },
  { from: "Vendor", text: "Still waiting for the PO number", x: 1260, y: 740, rot: -3 },
] as const;

/** Email chaos, then a generic assistant "approving" with nobody accountable. */
export function ProblemScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const cardAt = at(0.42);
  const cardIn = springIn(frame, fps, cardAt, 120);
  const typeAt = cardAt + 10;
  const strike = progress(frame, at(0.82), at(0.9));
  const stampIn = springIn(frame, fps, at(0.86), 220);
  const captionAt = at(0.9);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames, 12, 16), alignItems: "center", justifyContent: "center", fontFamily: fonts.sans }}>
      {THREADS.map((t, i) => {
        const enter = springIn(frame, fps, 4 + i * 7, 110);
        const dim = cardIn;
        return (
          <div
            key={t.text}
            style={{
              position: "absolute",
              left: t.x,
              top: t.y + Math.sin(frame / 30 + i) * 5,
              width: 480,
              padding: "14px 18px",
              borderRadius: 14,
              background: "rgba(255,255,255,0.96)",
              color: "#0F172A",
              boxShadow: "0 24px 60px rgba(2,6,23,0.5)",
              opacity: enter * (1 - dim * 0.75),
              transform: `rotate(${t.rot}deg) translateY(${(1 - enter) * 30}px) scale(${1 - dim * 0.06})`,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 700, color: "#64748B", letterSpacing: "0.12em" }}>{t.from.toUpperCase()}</div>
            <div style={{ fontSize: 18, marginTop: 4, lineHeight: 1.3 }}>{t.text}</div>
          </div>
        );
      })}

      <div style={{ position: "relative", opacity: cardIn, transform: `translateY(${(1 - cardIn) * 30}px) scale(${0.96 + cardIn * 0.04})` }}>
        <div style={{ width: 960, background: "#FFFFFF", borderRadius: 20, padding: "26px 34px 28px", boxShadow: "0 40px 120px rgba(2, 6, 23, 0.65)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, color: "#94A3B8", fontSize: 12, fontWeight: 700, letterSpacing: "0.22em" }}>
            <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#22C55E", boxShadow: "0 0 10px #22C55E" }} />
            GENERIC AI ASSISTANT
          </div>
          <div style={{ position: "relative", marginTop: 14, color: "#0F172A", fontSize: 28, lineHeight: 1.35, minHeight: 40 }}>
            <Typewriter text="Sure! Approved ✅ — the $7,200 laptop order is marked as paid." start={typeAt} speed={1.4} />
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
              <span key={t} style={{ padding: "6px 12px", borderRadius: 999, background: "#FEF2F2", color: "#B91C1C", fontSize: 14, fontWeight: 600, opacity: fadeIn(frame, at(0.84) + i * 6, 10) }}>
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

      <div style={{ position: "absolute", bottom: 110, color: colors.textSoft, fontSize: 30, fontWeight: 500, letterSpacing: "-0.01em", opacity: fadeIn(frame, captionAt, 14), transform: `translateY(${rise(frame, captionAt, 20)}px)` }}>
        Confident. Fast. <span style={{ color: colors.danger }}>Nobody accountable.</span>
      </div>
    </AbsoluteFill>
  );
}
