import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Callout } from "../components/Callout";
import { Checklist, FieldChips, Spotlight, Tilt } from "../components/motion";
import { speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

/** AI proposes (chips with confidence), rules validate (checklist), the amount routes (tier). */
export function IntelligenceScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("intelligence");
  const at = (f: number) => speechFrame(scene, f);
  const enter = springIn(frame, fps, 0, 80);
  const rulesAt = at(0.56);
  const panelShift = springIn(frame, fps, rulesAt, 90); // slide the AI panel up to make room for the rules

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <Tilt style={{ position: "absolute", left: 70, top: 118, opacity: enter, transform: `translateY(${(1 - enter) * 40}px)` }}>
        <BrowserFrame screen="request-detail.png" url="opsflow.app/requests/PR-0002" width={1040} zoom={1.45} focus={{ x: 0.86, y: 0.72 }}>
          <Spotlight x={0.585} y={0.65} w={0.375} h={0.34} start={at(0.06)} until={rulesAt} tone="accent" label="AI insights · assistive, never approves" />
          <Spotlight x={0.585} y={0.335} w={0.375} h={0.295} start={rulesAt} tone="success" label="Policy validation · deterministic" />
        </BrowserFrame>
      </Tilt>

      {/* Right panel: proposals, then rules */}
      <div style={{ position: "absolute", left: 1210, top: 140, width: 640 }}>
        <div style={{ transform: `translateY(${-panelShift * 10}px)` }}>
          <div style={{ color: colors.accent, fontSize: 14, fontWeight: 700, letterSpacing: "0.26em", opacity: fadeIn(frame, at(0.04), 12) }}>AI PROPOSES</div>
          <div style={{ color: colors.text, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em", marginTop: 8, marginBottom: 18, opacity: fadeIn(frame, at(0.04), 14) }}>
            Read from the quotation
          </div>
          <FieldChips
            width={600}
            start={at(0.12)}
            stagger={Math.max(6, Math.round((at(0.42) - at(0.12)) / 4))}
            items={[
              { label: "Vendor", value: "Nimbus Tech Ltd", confidence: 0.95 },
              { label: "Total", value: "7,200.00 USD", confidence: 0.94 },
              { label: "Quote date", value: "2026-11-04", confidence: 0.92 },
              { label: "Quote number", value: "Q-2026-940", confidence: 0.9 },
            ]}
          />
        </div>

        <div style={{ marginTop: 34, opacity: fadeIn(frame, rulesAt, 12), transform: `translateY(${(1 - panelShift) * 24}px)` }}>
          <div style={{ color: colors.success, fontSize: 14, fontWeight: 700, letterSpacing: "0.26em" }}>RULES VALIDATE</div>
          <div style={{ color: colors.text, fontSize: 30, fontWeight: 700, letterSpacing: "-0.02em", marginTop: 8, marginBottom: 18 }}>Checked against your policy</div>
          <Checklist
            width={620}
            items={[
              { at: at(0.62), text: <>Quote total <b>7,200.00</b> matches the request</> },
              { at: at(0.72), text: <>Category <b>Hardware</b> is in policy</> },
              { at: at(0.84), state: "route", text: <>Above 5,000 → <b>Manager</b>, then <b>Owner</b></> },
            ]}
          />
        </div>
      </div>

      <Callout number="03" title="AI proposes, rules validate" subtitle="Confidence and evidence per field · the amount decides who approves" delay={16} />
    </AbsoluteFill>
  );
}
