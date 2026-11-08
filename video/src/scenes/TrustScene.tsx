import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { Headline } from "../components/Headline";
import { Checklist, Counter, Typewriter } from "../components/motion";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

function at(fraction: number): number {
  const scene = sceneById("trust");
  return Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * fraction);
}

export function TrustScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const terminalIn = springIn(frame, fps, at(0.5), 80);
  const shieldPulse = 1 + 0.03 * Math.sin(frame / 9);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div style={{ position: "absolute", left: 120, top: 150, width: 760 }}>
        <Headline eyebrow="09 · Built for trust" title={<>Trust is<br />built in.</>} subtitle="Security decisions are made once, in the backend, and proven by tests — not promised in a slide." width={640} delay={4} />
        <div style={{ marginTop: 36 }}>
          <Checklist
            width={700}
            items={[
              { at: at(0.1), text: <><b>Argon2id</b> password hashing</> },
              { at: at(0.2), text: <>Sessions <b>rotate</b> on every refresh; a replayed token revokes the family</> },
              { at: at(0.34), text: <>Access <b>re-checked against the database</b> on every request</> },
              { at: at(0.46), text: <>Row locks on approvals · idempotency keys on every workflow step</> },
            ]}
          />
        </div>
      </div>

      {/* Shield */}
      <div style={{ position: "absolute", left: 1290, top: 150, width: 420, height: 300, display: "flex", alignItems: "center", justifyContent: "center", opacity: fadeIn(frame, 10, 20) }}>
        <div style={{ position: "absolute", width: 360, height: 360, borderRadius: "50%", background: `radial-gradient(circle, rgba(52,211,153,${0.18 + 0.06 * Math.sin(frame / 12)}) 0%, transparent 65%)`, filter: "blur(10px)" }} />
        <svg width="190" height="190" viewBox="0 0 24 24" fill="none" stroke={colors.success} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" style={{ transform: `scale(${shieldPulse})` }}>
          <path d="M12 3l8 3.5v5c0 5-3.4 8.6-8 9.5-4.6-.9-8-4.5-8-9.5v-5z" fill="rgba(52,211,153,0.08)" />
          <path d="M8.5 12.2l2.3 2.3 4.7-5" strokeWidth="2" strokeDasharray="20" strokeDashoffset={20 - 20 * springIn(frame, fps, at(0.12), 120)} />
        </svg>
      </div>

      {/* Terminal with the real test results */}
      <div
        style={{
          position: "absolute",
          left: 1040,
          top: 500,
          width: 740,
          borderRadius: 16,
          background: "rgba(6, 10, 24, 0.92)",
          border: `1px solid ${colors.cardBorder}`,
          boxShadow: "0 30px 80px rgba(2,6,23,0.6)",
          opacity: terminalIn,
          transform: `translateY(${(1 - terminalIn) * 30}px)`,
          fontFamily: fonts.mono,
          fontSize: 19,
          lineHeight: 1.6,
          padding: "22px 26px",
          color: colors.textSoft,
        }}
      >
        <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
          {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => (
            <span key={c} style={{ width: 11, height: 11, borderRadius: "50%", background: c }} />
          ))}
        </div>
        <div style={{ color: colors.muted }}>
          <Typewriter text="$ uv run pytest" start={at(0.56)} speed={1.2} caret={false} />
        </div>
        <div style={{ color: colors.success, opacity: fadeIn(frame, at(0.66), 8) }}>
          <Counter to={241} start={at(0.66)} duration={28} /> passed, 1 skipped in 117.30s
        </div>
        <div style={{ color: colors.muted, marginTop: 6 }}>
          <Typewriter text="$ npm test -- --run" start={at(0.74)} speed={1.2} caret={false} />
        </div>
        <div style={{ color: colors.success, opacity: fadeIn(frame, at(0.84), 8) }}>
          Test Files 25 passed · Tests <Counter to={108} start={at(0.84)} duration={24} /> passed
        </div>
        <div style={{ color: colors.muted, marginTop: 6, opacity: fadeIn(frame, at(0.92), 8) }}>$ ruff check · mypy --strict · eslint · tsc → clean</div>
      </div>
    </AbsoluteFill>
  );
}
