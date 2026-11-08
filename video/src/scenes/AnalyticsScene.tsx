import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from "remotion";

import { clamp, easeOut, fadeIn, sceneOpacity, springIn } from "../anim";
import { BrandLockup } from "../components/BrandLockup";
import { BrowserFrame } from "../components/BrowserFrame";
import { Callout } from "../components/Callout";
import { Counter, Tilt } from "../components/motion";
import { speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

// Figures from the seeded demo organisation (what the analytics page shows for the last 30 days).
const KPIS = [
  { label: "Requests", value: 10, suffix: "", hint: "5 in progress" },
  { label: "Approval rate", value: 80, suffix: "%", hint: "approved / decided" },
  { label: "Completed spend", value: 634, prefix: "$", hint: "purchases + expenses" },
  { label: "Avg. processing", value: 17, suffix: "s", hint: "submitted → completed" },
] as const;

const BARS = [
  { label: "Purchase", value: 5 },
  { label: "Expense", value: 3 },
  { label: "Vendor", value: 2 },
] as const;

export function AnalyticsScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("analytics");
  const at = (f: number) => speechFrame(scene, f);
  const enter = springIn(frame, fps, 0, 80);
  const kpiAt = at(0.1);
  const barsAt = at(0.45);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <BrandLockup />
      <Tilt style={{ position: "absolute", left: 70, top: 118, opacity: enter, transform: `translateY(${(1 - enter) * 40}px)` }}>
        <BrowserFrame screen="analytics.png" url="opsflow.app/analytics" width={1120} zoom={1.12} focus={{ x: 0.55, y: 0.42 }} />
      </Tilt>

      <div style={{ position: "absolute", left: 1250, top: 150, width: 600 }}>
        <div style={{ color: colors.accent, fontSize: 14, fontWeight: 700, letterSpacing: "0.26em", opacity: fadeIn(frame, kpiAt - 6, 12) }}>LAST 30 DAYS · LIVE</div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 16 }}>
          {KPIS.map((kpi, i) => {
            const tileIn = springIn(frame, fps, kpiAt + i * 7, 150);
            return (
              <div key={kpi.label} style={{ padding: "18px 20px", borderRadius: 16, background: colors.card, border: `1px solid ${colors.cardBorder}`, opacity: tileIn, transform: `translateY(${(1 - tileIn) * 20}px)` }}>
                <div style={{ color: colors.muted, fontSize: 14 }}>{kpi.label}</div>
                <div style={{ color: colors.text, fontSize: 42, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.1, marginTop: 4 }}>
                  <Counter to={kpi.value} start={kpiAt + i * 7 + 4} duration={36} prefix={"prefix" in kpi ? kpi.prefix : ""} suffix={"suffix" in kpi ? kpi.suffix : ""} />
                </div>
                <div style={{ color: colors.muted, fontSize: 13, marginTop: 4 }}>{kpi.hint}</div>
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 22, padding: "18px 20px", borderRadius: 16, background: colors.card, border: `1px solid ${colors.cardBorder}`, opacity: fadeIn(frame, barsAt, 14) }}>
          <div style={{ color: colors.muted, fontSize: 14, marginBottom: 12 }}>Requests by type</div>
          {BARS.map((bar, i) => {
            const width = interpolate(frame, [barsAt + 6 + i * 6, barsAt + 40 + i * 6], [0, bar.value / 5], { ...clamp, easing: easeOut });
            return (
              <div key={bar.label} style={{ display: "grid", gridTemplateColumns: "90px 1fr 30px", alignItems: "center", gap: 12, marginBottom: 10 }}>
                <span style={{ color: colors.textSoft, fontSize: 15 }}>{bar.label}</span>
                <span style={{ height: 14, borderRadius: 7, background: "rgba(148,163,184,0.16)", overflow: "hidden" }}>
                  <span style={{ display: "block", height: "100%", width: `${width * 100}%`, borderRadius: 7, background: `linear-gradient(90deg, ${colors.accentDeep}, ${colors.accent})` }} />
                </span>
                <span style={{ color: colors.text, fontSize: 15, fontWeight: 700, textAlign: "right" }}>{bar.value}</span>
              </div>
            );
          })}
        </div>

        <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
          {["Approval turnaround", "Oldest pending", "Per approver", "By category"].map((chip, i) => {
            const chipIn = springIn(frame, fps, at(0.72) + i * 6, 170);
            return (
              <span key={chip} style={{ padding: "7px 12px", borderRadius: 999, background: "rgba(15,23,42,0.8)", border: `1px solid ${colors.cardBorder}`, color: colors.textSoft, fontSize: 14, opacity: chipIn, transform: `translateY(${(1 - chipIn) * 10}px)` }}>
                {chip}
              </span>
            );
          })}
        </div>
      </div>

      <Callout number="07" title="Analytics from real records" subtitle="Volume, spend, turnaround, workload per approver — no sample data" delay={16} />
    </AbsoluteFill>
  );
}
