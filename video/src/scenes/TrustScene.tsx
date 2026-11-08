import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Headline } from "../components/Headline";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

function atSpeech(fraction: number): number {
  const scene = sceneById("trust");
  return Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * fraction);
}

const FACTS = [
  { at: 0.09, title: "Argon2id password hashing", detail: "Memory-hard, salted, tuned per environment" },
  { at: 0.2, title: "Rotating sessions", detail: "Refresh tokens rotate on use; a replayed token revokes the whole family" },
  { at: 0.36, title: "Checked against the database on every request", detail: "The role in the token is informational only; rate limits on sign-in" },
  { at: 0.5, title: "Humans decide, idempotently", detail: "Row locks on approvals; idempotency keys on every workflow side effect" },
  { at: 0.6, title: "Isolation, approvals and workflows under test", detail: "Cross-organisation access, double approvals and retries are part of the suite" },
] as const;

const TERMINAL = [
  { at: 0.72, text: "$ uv run pytest", tone: "cmd" },
  { at: 0.78, text: "237 passed, 1 skipped in 97.86s", tone: "ok" },
  { at: 0.86, text: "$ npm test -- --run", tone: "cmd" },
  { at: 0.92, text: "Test Files 25 passed · Tests 108 passed", tone: "ok" },
] as const;

export function TrustScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const windowIn = springIn(frame, fps, 20, 70);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div style={{ position: "absolute", left: 120, top: 190, width: 700 }}>
        <Headline
          eyebrow="07 · Built for trust"
          title={
            <>
              Trust is
              <br />
              built in.
            </>
          }
          subtitle="Security decisions are made once, in the backend, and proven by tests — not promised in a slide."
          width={600}
          delay={4}
        />
      </div>
      <div
        style={{
          position: "absolute",
          left: 120,
          top: 640,
          opacity: windowIn * 0.95,
          transform: `translateY(${(1 - windowIn) * 30}px)`,
        }}
      >
        <BrowserFrame screen="login.png" url="opsflow.app/login" width={640} zoom={1.3} focus={{ x: 0.78, y: 0.5 }} />
      </div>

      <div style={{ position: "absolute", left: 900, top: 176, width: 900, display: "flex", flexDirection: "column", gap: 14 }}>
        {FACTS.map((fact, i) => {
          const enter = springIn(frame, fps, atSpeech(fact.at), 120);
          return (
            <div
              key={fact.title}
              style={{
                display: "flex",
                gap: 16,
                alignItems: "flex-start",
                padding: "16px 20px",
                borderRadius: 16,
                background: colors.card,
                border: `1px solid ${colors.cardBorder}`,
                opacity: enter,
                transform: `translateX(${(1 - enter) * 40}px)`,
              }}
            >
              <span
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 9,
                  background: "rgba(52,211,153,0.16)",
                  color: colors.success,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 16,
                  fontWeight: 800,
                  flexShrink: 0,
                }}
              >
                ✓
              </span>
              <div>
                <div style={{ color: colors.text, fontSize: 21, fontWeight: 600, letterSpacing: "-0.01em" }}>{fact.title}</div>
                <div style={{ color: colors.muted, fontSize: 15, marginTop: 3 }}>{fact.detail}</div>
              </div>
              <span style={{ marginLeft: "auto", color: colors.muted, fontSize: 13, fontWeight: 600 }}>0{i + 1}</span>
            </div>
          );
        })}

        <div
          style={{
            marginTop: 10,
            borderRadius: 16,
            background: "#0B1222",
            border: `1px solid ${colors.cardBorder}`,
            padding: "16px 20px",
            fontFamily: fonts.mono,
            fontSize: 16,
            lineHeight: 1.7,
            opacity: fadeIn(frame, atSpeech(0.78), 12),
            boxShadow: "0 24px 60px rgba(2,6,23,0.5)",
          }}
        >
          {TERMINAL.map((line) => (
            <div
              key={line.text}
              style={{
                color: line.tone === "cmd" ? colors.textSoft : colors.success,
                opacity: fadeIn(frame, atSpeech(line.at), 6),
              }}
            >
              {line.text}
            </div>
          ))}
        </div>
      </div>
    </AbsoluteFill>
  );
}
