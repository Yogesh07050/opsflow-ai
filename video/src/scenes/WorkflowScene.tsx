import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

import { clamp, easeInOut, fadeIn, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Callout } from "../components/Callout";
import { Spotlight, StepRail, Tilt } from "../components/motion";
import { speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

const STEPS = ["Documents", "AI enrich", "Validate", "Approval", "Create record", "Notify", "Finalize"];

/** The step rail runs while the narration describes it; the registers slide in on "automatically". */
export function WorkflowScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("workflow");
  const at = (f: number) => speechFrame(scene, f);
  const railIn = springIn(frame, fps, 2, 90);
  // Progress: three fast steps, a pause on approval ("human"), then the rest.
  const progress = interpolate(
    frame,
    [at(0.04), at(0.22), at(0.3), at(0.42), at(0.5), at(0.62)],
    [0, 3, 3.6, 3.6, 5, 7],
    { ...clamp, easing: easeInOut },
  );
  const retryAt = at(0.36);
  const retryBadge = springIn(frame, fps, retryAt, 160);
  const execIn = springIn(frame, fps, at(0.05), 80);
  const registersAt = at(0.66);
  const registersIn = springIn(frame, fps, registersAt, 80);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <div style={{ position: "absolute", left: 370, top: 112, opacity: railIn, transform: `translateY(${(1 - railIn) * -20}px)` }}>
        <StepRail steps={STEPS} progress={progress} width={1180} waitingIndex={3} />
        <div
          style={{
            position: "absolute",
            left: 1180 * (3.5 / 7) - 120,
            top: -46,
            padding: "6px 12px",
            borderRadius: 8,
            background: "rgba(15,23,42,0.92)",
            border: `1px solid ${colors.accent}`,
            color: colors.text,
            fontSize: 14,
            fontWeight: 600,
            whiteSpace: "nowrap",
            opacity: retryBadge * (1 - fadeIn(frame, at(0.56), 10)),
            transform: `translateY(${(1 - retryBadge) * 10}px)`,
          }}
        >
          Retry resumes here — completed steps are never re-run
        </div>
      </div>

      {/* Execution detail (left) and the register it produced (right, later) */}
      <Tilt style={{ position: "absolute", left: 110, top: 300, opacity: execIn, transform: `translateY(${(1 - execIn) * 40}px) translateX(${-registersIn * 40}px)` }}>
        <BrowserFrame screen="execution-detail.png" url="opsflow.app/workflows/executions/PR-0001" width={1100} zoom={1.2} focus={{ x: 0.45, y: 0.45 }}>
          <Spotlight x={0.235} y={0.3} w={0.45} h={0.17} start={at(0.08)} until={at(0.2)} label="Step 1 · Completed · 0s" tone="success" />
          <Spotlight x={0.235} y={0.47} w={0.45} h={0.17} start={at(0.2)} until={at(0.3)} label="Step 2 · AI enrichment · 3s" tone="success" />
          <Spotlight x={0.235} y={0.64} w={0.45} h={0.17} start={at(0.3)} until={at(0.42)} label="Step 3 · Policy validation" tone="success" />
          <Spotlight x={0.235} y={0.8} w={0.45} h={0.17} start={at(0.42)} until={at(0.62)} label="Step 4 · Human approval" tone="warning" />
          <Spotlight x={0.72} y={0.76} w={0.23} h={0.22} start={at(0.62)} label="Context · PO-0001 created" tone="accent" />
        </BrowserFrame>
      </Tilt>

      <div style={{ position: "absolute", left: 1210, top: 330, opacity: registersIn, transform: `translateX(${(1 - registersIn) * 80}px)` }}>
        <BrowserFrame screen="purchases.png" url="opsflow.app/purchases" width={640} zoom={1.35} focus={{ x: 0.5, y: 0.32 }}>
          <Spotlight x={0.2} y={0.3} w={0.78} h={0.12} start={registersAt + 10} label="PO-0001 · created exactly once" tone="success" radius={10} />
        </BrowserFrame>
        <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
          {["Purchases", "Expenses", "Vendors"].map((name, i) => {
            const enter = springIn(frame, fps, registersAt + 14 + i * 7, 170);
            return (
              <span key={name} style={{ padding: "8px 14px", borderRadius: 999, background: colors.cardActive, border: `1px solid ${colors.cardActiveBorder}`, color: "#C7D2FE", fontSize: 15, fontWeight: 600, opacity: enter, transform: `translateY(${(1 - enter) * 12}px)` }}>
                {name} register
              </span>
            );
          })}
        </div>
      </div>

      <Callout number="06" title="Visible, idempotent workflows" subtitle="Every step timed and logged · retries never duplicate a record" delay={16} />
    </AbsoluteFill>
  );
}
