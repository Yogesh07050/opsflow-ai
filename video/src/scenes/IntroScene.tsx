import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, keyframes, sceneOpacity, springIn } from "../anim";
import { Words } from "../components/motion";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

function at(fraction: number): number {
  const scene = sceneById("intro");
  return Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * fraction);
}

const ASKS = [
  { icon: "laptop", title: "A new laptop", sub: "3 × MacBook Pro · 7,200 USD · quote attached", at: 0.42, x: 190, y: 300, rot: -5 },
  { icon: "dinner", title: "A client dinner", sub: "Hartley Bistro · 184 USD · receipt", at: 0.58, x: 760, y: 420, rot: 3 },
  { icon: "vendor", title: "A vendor to set up", sub: "Nimbus Logistics GmbH · registration certificate", at: 0.74, x: 1240, y: 290, rot: -3 },
] as const;

function Icon({ kind }: { kind: string }) {
  const d =
    kind === "laptop"
      ? "M4 6h16v10H4z M2 19h20"
      : kind === "dinner"
        ? "M7 3v8M5 3v5a2 2 0 004 0V3M17 3c-2 2-2 6 0 8v10"
        : "M3 7h11v9H3z M14 10h4l3 3v3h-7z M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z M17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z";
  return (
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

/** Hook: the same three requests, arriving one by one, then the title lands between them. */
export function IntroScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const titleAt = at(0.02);
  const cardsDim = keyframes(frame, [
    [at(0.42), 1],
    [at(0.42) + 1, 1],
  ]);
  // Scattered inbox noise behind everything.
  const noise = ["Who approves this?", "Is this over my limit?", "Where did the quote go?", "Did finance pay it?", "Is this vendor already in the system?", "Receipts from the Berlin trip"];

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames, 10, 16), fontFamily: fonts.sans }}>
      {noise.map((text, i) => {
        const enter = springIn(frame, fps, 4 + i * 5, 90);
        const x = 120 + ((i * 331) % 1500);
        const y = 110 + ((i * 197) % 760);
        return (
          <div
            key={text}
            style={{
              position: "absolute",
              left: x,
              top: y + Math.sin(frame / 40 + i) * 6,
              padding: "9px 16px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.6)",
              border: `1px solid ${colors.chipBorder}`,
              color: colors.muted,
              fontSize: 17,
              whiteSpace: "nowrap",
              opacity: enter * 0.55,
              transform: `translateY(${(1 - enter) * 14}px)`,
            }}
          >
            {text}
          </div>
        );
      })}

      <div style={{ position: "absolute", left: 0, right: 0, top: 118, textAlign: "center" }}>
        <div style={{ color: colors.text, fontSize: 76, fontWeight: 800, letterSpacing: "-0.035em", lineHeight: 1.05 }}>
          <Words text="Every week, the same requests." start={titleAt} stagger={4} />
        </div>
        <div style={{ color: colors.muted, fontSize: 26, marginTop: 16, opacity: fadeIn(frame, titleAt + 26, 16) }}>
          Different people. Different inboxes. The same questions.
        </div>
      </div>

      {ASKS.map((ask, i) => {
        const start = at(ask.at);
        const enter = springIn(frame, fps, start, 130);
        const bob = Math.sin(frame / 34 + i * 1.7) * 5;
        return (
          <div
            key={ask.title}
            style={{
              position: "absolute",
              left: ask.x,
              top: ask.y + bob,
              width: 480,
              padding: "22px 24px",
              borderRadius: 20,
              background: "linear-gradient(180deg, rgba(30,41,59,0.92), rgba(15,23,42,0.92))",
              border: `1px solid ${colors.cardActiveBorder}`,
              boxShadow: "0 30px 80px rgba(2, 6, 23, 0.6), 0 0 0 1px rgba(99,102,241,0.15)",
              opacity: enter * cardsDim,
              transform: `translateY(${(1 - enter) * 60}px) rotate(${ask.rot * (1 - enter) + ask.rot * 0.35}deg) scale(${0.9 + enter * 0.1})`,
              display: "flex",
              gap: 18,
              alignItems: "center",
            }}
          >
            <div style={{ width: 58, height: 58, borderRadius: 16, background: "rgba(99,102,241,0.2)", color: "#C7D2FE", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
              <Icon kind={ask.icon} />
            </div>
            <div>
              <div style={{ color: colors.text, fontSize: 28, fontWeight: 700, letterSpacing: "-0.02em" }}>{ask.title}</div>
              <div style={{ color: colors.muted, fontSize: 16, marginTop: 4 }}>{ask.sub}</div>
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
