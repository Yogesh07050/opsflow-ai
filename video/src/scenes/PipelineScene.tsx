import type { ReactNode } from "react";
import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

/** Frame (within the scene) at which a given fraction of the narration has been spoken. */
function atSpeech(fraction: number): number {
  const scene = sceneById("pipeline");
  return Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * fraction);
}

const STEPS = [
  { n: "1", label: "Request arrives", at: 0.08 },
  { n: "2", label: "AI reads & proposes", at: 0.2 },
  { n: "3", label: "Rules validate", at: 0.5 },
  { n: "4", label: "People approve", at: 0.68 },
  { n: "5", label: "Workflow executes", at: 0.76 },
  { n: "6", label: "Audit trail", at: 0.86 },
] as const;

const CAPTION_AT = 0.9;

function Row({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        fontSize: 14,
        color: muted ? colors.muted : colors.textSoft,
        lineHeight: 1.3,
      }}
    >
      {children}
    </div>
  );
}

function Tag({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "ok" | "warn" | "accent" }) {
  const palette = {
    neutral: { bg: "rgba(148,163,184,0.14)", fg: colors.textSoft },
    ok: { bg: "rgba(52,211,153,0.16)", fg: colors.success },
    warn: { bg: "rgba(251,191,36,0.16)", fg: colors.warning },
    accent: { bg: "rgba(129,140,248,0.18)", fg: "#C7D2FE" },
  }[tone];
  return (
    <span
      style={{
        padding: "3px 9px",
        borderRadius: 999,
        background: palette.bg,
        color: palette.fg,
        fontSize: 12.5,
        fontWeight: 600,
        whiteSpace: "nowrap",
      }}
    >
      {children}
    </span>
  );
}

function StepContent({ index, frame }: { index: number; frame: number }) {
  const reveal = (fraction: number) => fadeIn(frame, atSpeech(fraction), 10);
  switch (index) {
    case 0:
      return (
        <>
          <Row>
            <span style={{ color: colors.text, fontWeight: 600 }}>Purchase request · PR-0142</span>
            <Tag>Draft → Submitted</Tag>
          </Row>
          <Row muted>MacBook Pro 14&quot; × 3 for the design team</Row>
          <Row>
            <span>📎 quote-nimbus-tech.pdf</span>
            <Tag tone="accent">2 pages</Tag>
          </Row>
        </>
      );
    case 1:
      return (
        <>
          {[
            ["Vendor", "Nimbus Tech Ltd", "0.97", 0.27],
            ["Amount", "$7,200.00", "0.99", 0.3],
            ["Date", "2026-11-04", "0.95", 0.33],
            ["Line items", "3", "0.93", 0.36],
          ].map(([k, v, c, f]) => (
            <div key={String(k)} style={{ opacity: reveal(Number(f)) }}>
              <Row>
                <span>
                  <span style={{ color: colors.muted }}>{k}</span>{" "}
                  <span style={{ color: colors.text, fontWeight: 600 }}>{v}</span>
                </span>
                <Tag tone="accent">conf {c}</Tag>
              </Row>
            </div>
          ))}
          <div style={{ opacity: reveal(0.42) }}>
            <Row muted>
              <span>evidence · page 1, line 12 — &quot;Total due: $7,200.00&quot;</span>
            </Row>
          </div>
        </>
      );
    case 2:
      return (
        <>
          <div style={{ opacity: reveal(0.54) }}>
            <Row>
              <span>Mandatory fields</span>
              <Tag tone="ok">✓ complete</Tag>
            </Row>
          </div>
          <div style={{ opacity: reveal(0.58) }}>
            <Row>
              <span>Duplicate check</span>
              <Tag tone="ok">✓ none found</Tag>
            </Row>
          </div>
          <div style={{ opacity: reveal(0.62) }}>
            <Row>
              <span>Policy · over $5,000</span>
              <Tag tone="warn">Manager + Owner</Tag>
            </Row>
          </div>
        </>
      );
    case 3:
      return (
        <>
          <Row>
            <span>Maya Manager</span>
            <Tag tone="ok">Approved · 10:42</Tag>
          </Row>
          <div style={{ opacity: reveal(0.73) }}>
            <Row>
              <span>Olivia Owner</span>
              <Tag tone="ok">Approved · 11:05</Tag>
            </Row>
          </div>
          <Row muted>
            <span>Requester cannot approve their own request</span>
          </Row>
        </>
      );
    case 4:
      return (
        <>
          <Row>
            <span>Create purchase record</span>
            <Tag tone="ok">✓ idempotent</Tag>
          </Row>
          <Row>
            <span>Notify requester &amp; finance</span>
            <Tag tone="ok">✓ delivered</Tag>
          </Row>
          <Row muted>
            <span>Retries never repeat a side effect</span>
          </Row>
        </>
      );
    default:
      return (
        <>
          <Row muted>
            <span>10:41 · request.submitted</span>
            <span>Ethan</span>
          </Row>
          <Row muted>
            <span>10:42 · approval.granted</span>
            <span>Maya</span>
          </Row>
          <Row muted>
            <span>11:05 · request.completed</span>
            <span>system</span>
          </Row>
        </>
      );
  }
}

/** "How every request is handled" — the AI → rules → people → workflow → audit pipeline. */
export function PipelineScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const captionAt = atSpeech(CAPTION_AT);

  const cardW = 500;
  const cardH = 236;
  const gapX = 60;
  const gapY = 54;
  const gridW = cardW * 3 + gapX * 2;
  const left = (VIDEO.width - gridW) / 2;
  const top = 212;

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
          opacity: fadeIn(frame, 6, 16),
        }}
      >
        02 · HOW EVERY REQUEST IS HANDLED
      </div>

      {STEPS.map((step, i) => {
        const col = i % 3;
        const row = Math.floor(i / 3);
        const x = left + col * (cardW + gapX);
        const y = top + row * (cardH + gapY);
        const enter = springIn(frame, fps, atSpeech(step.at), 110);
        const active = frame >= atSpeech(step.at) && (i === STEPS.length - 1 || frame < atSpeech(STEPS[i + 1]!.at) + 20);
        return (
          <div key={step.n}>
            {i < STEPS.length - 1 && i !== 2 ? (
              <div
                style={{
                  position: "absolute",
                  left: x + cardW + 8,
                  top: y + cardH / 2 - 1,
                  width: gapX - 16,
                  borderTop: `2px dashed rgba(129,140,248,0.45)`,
                  opacity: springIn(frame, fps, atSpeech(STEPS[i + 1]!.at) - 8, 110),
                }}
              />
            ) : null}
            {i === 2 ? (
              <div
                style={{
                  position: "absolute",
                  left: x + cardW / 2,
                  top: y + cardH + 8,
                  height: gapY - 16,
                  borderLeft: `2px dashed rgba(129,140,248,0.45)`,
                  opacity: springIn(frame, fps, atSpeech(STEPS[3]!.at) - 8, 110),
                }}
              />
            ) : null}
            <div
              style={{
                position: "absolute",
                left: x,
                top: y,
                width: cardW,
                height: cardH,
                borderRadius: 18,
                padding: "18px 22px",
                background: active ? colors.cardActive : colors.card,
                border: `1px solid ${active ? colors.cardActiveBorder : colors.cardBorder}`,
                boxShadow: active ? "0 24px 70px rgba(79,70,229,0.25)" : "0 18px 50px rgba(2,6,23,0.4)",
                opacity: enter,
                transform: `translateY(${(1 - enter) * 26}px)`,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 4 }}>
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 8,
                    background: `linear-gradient(135deg, ${colors.accentStrong}, ${colors.accentDeep})`,
                    color: "#fff",
                    fontSize: 13,
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {step.n}
                </span>
                <span style={{ color: colors.text, fontSize: 19, fontWeight: 600, letterSpacing: "-0.01em" }}>
                  {step.label}
                </span>
                {i === 1 ? (
                  <span style={{ marginLeft: "auto" }}>
                    <Tag tone="accent">proposal only</Tag>
                  </span>
                ) : null}
                {i === 3 ? (
                  <span style={{ marginLeft: "auto" }}>
                    <Tag tone="warn">human</Tag>
                  </span>
                ) : null}
              </div>
              <StepContent index={i} frame={frame} />
            </div>
          </div>
        );
      })}

      <div
        style={{
          position: "absolute",
          bottom: 78,
          width: "100%",
          textAlign: "center",
          color: colors.text,
          fontSize: 40,
          fontWeight: 700,
          letterSpacing: "-0.02em",
          opacity: fadeIn(frame, captionAt, 16),
          transform: `translateY(${rise(frame, captionAt, 22)}px)`,
        }}
      >
        AI proposes. <span style={{ color: colors.accent }}>Rules validate.</span> People approve.
      </div>
    </AbsoluteFill>
  );
}
