import { useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, springIn } from "../anim";
import { Spotlight, Typewriter } from "../components/motion";
import { ScreenScene, speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

/** Signed webhook card typed over the integrations screen. */
function SignedDelivery({ at }: { at: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = springIn(frame, fps, at, 140);
  const delivered = springIn(frame, fps, at + 58, 200);
  if (enter <= 0) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: "36%",
        top: "22%",
        width: 760,
        borderRadius: 16,
        background: "rgba(6,10,24,0.94)",
        border: `1px solid ${colors.cardBorder}`,
        boxShadow: "0 30px 80px rgba(2,6,23,0.6)",
        padding: "20px 24px",
        fontFamily: fonts.mono,
        fontSize: 17,
        lineHeight: 1.65,
        color: colors.textSoft,
        opacity: enter,
        transform: `translateY(${(1 - enter) * 24}px)`,
      }}
    >
      <div style={{ fontFamily: fonts.sans, color: colors.accent, fontSize: 13, fontWeight: 700, letterSpacing: "0.24em", marginBottom: 10 }}>OUTBOUND WEBHOOK · request.completed</div>
      <div style={{ color: colors.muted }}>
        <Typewriter text="POST https://erp.partner.example/hooks/opsflow" start={at + 6} speed={1.6} caret={false} />
      </div>
      <div>
        <Typewriter text='X-OpsFlow-Signature: t=1762599360,v1=9f3a7c…e21b' start={at + 24} speed={1.6} caret={false} />
      </div>
      <div style={{ color: colors.muted }}>
        <Typewriter text='{"event":"request.completed","data":{"reference":"PR-0001"}}' start={at + 42} speed={2} caret={false} />
      </div>
      <div style={{ display: "flex", gap: 10, marginTop: 10, fontFamily: fonts.sans, opacity: delivered, transform: `scale(${0.9 + delivered * 0.1})`, transformOrigin: "left center" }}>
        <span style={{ padding: "5px 11px", borderRadius: 999, background: "rgba(52,211,153,0.16)", color: colors.success, fontSize: 14, fontWeight: 700 }}>Delivered · HTTP 200</span>
        <span style={{ padding: "5px 11px", borderRadius: 999, background: colors.card, color: colors.textSoft, fontSize: 14 }}>HMAC-SHA256 · retried 5× with backoff</span>
        <span style={{ padding: "5px 11px", borderRadius: 999, background: colors.card, color: colors.textSoft, fontSize: 14 }}>Inbound endpoint verified</span>
      </div>
    </div>
  );
}

function Tiers({ at }: { at: number }) {
  const frame = useCurrentFrame();
  const tiers = [
    { y: 0.375, label: "≤ 500 → Manager" },
    { y: 0.48, label: "≤ 5,000 → Manager" },
    { y: 0.585, label: "above → Owner + Manager" },
  ];
  return (
    <>
      {tiers.map((tier, i) => (
        <Spotlight key={tier.label} x={0.215} y={tier.y} w={0.73} h={0.095} start={at + i * 10} until={at + 40 + i * 10} label={tier.label} radius={10} />
      ))}
      <div style={{ position: "absolute", left: "22%", top: "70%", fontFamily: fonts.sans, color: colors.text, fontSize: 18, fontWeight: 600, padding: "8px 14px", borderRadius: 10, background: "rgba(15,23,42,0.9)", border: `1px solid ${colors.cardActiveBorder}`, opacity: fadeIn(frame, at + 36, 12) }}>
        Edit a number here → routing changes everywhere. No code.
      </div>
    </>
  );
}

export function ControlScene() {
  const scene = sceneById("control");
  const at = (f: number) => speechFrame(scene, f);
  return (
    <ScreenScene
      url="opsflow.app/settings"
      cuts={[0, at(0.42), at(0.66)]}
      screens={[
        { file: "policies.png", focus: { x: 0.5, y: 0.45 }, zoomFrom: 1, zoomTo: 1, overlay: <Tiers at={at(0.04)} /> },
        {
          file: "notifications.png",
          focus: { x: 0.75, y: 0.3 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: <Spotlight x={0.64} y={0.055} w={0.24} h={0.52} start={at(0.45)} label="In-app · e-mail status per message" tone="accent" />,
        },
        { file: "integrations.png", focus: { x: 0.5, y: 0.4 }, zoomFrom: 1, zoomTo: 1, overlay: <SignedDelivery at={at(0.7)} /> },
      ]}
      callout={{ number: "08", title: "Policies, notifications, integrations", subtitle: "Editable thresholds and routes · signed webhooks with a delivery log" }}
    />
  );
}
