import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { BrowserFrame } from "../components/BrowserFrame";
import { Headline } from "../components/Headline";
import { PhoneFrame } from "../components/PhoneFrame";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

const INDUSTRIES = [
  { at: 0.12, title: "Agencies", blurb: "Freelancer invoices & client spend" },
  { at: 0.2, title: "Construction", blurb: "Site expenses with receipts" },
  { at: 0.28, title: "Professional services", blurb: "Client entertainment within policy" },
  { at: 0.36, title: "SaaS teams", blurb: "Equipment & licences for new hires" },
  { at: 0.44, title: "Distribution", blurb: "Vendor onboarding without duplicates" },
] as const;

const SERVICES = [
  { at: 0.6, title: "AI-powered applications", blurb: "FastAPI · React · PostgreSQL, built to production standards" },
  { at: 0.72, title: "Human-in-the-loop automation", blurb: "Deterministic rules, approvals, workers, webhooks, audit trails" },
  { at: 0.84, title: "Document intelligence", blurb: "OCR and structured extraction, validated against your rules" },
] as const;

function Icon({ index }: { index: number }) {
  const paths = [
    "M4 7h16v12H4z M9 7V5h6v2",
    "M3 20h18 M6 20V10l6-4 6 4v10 M10 20v-5h4v5",
    "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z",
    "M4 6h16v10H4z M8 20h8",
    "M3 7h11v9H3z M14 10h4l3 3v3h-7z M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z M17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  ];
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[index] ?? paths[0]!} />
    </svg>
  );
}

/** Industries the engine adapts to, then what I build. */
export function IndustriesScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("industries");
  const at = (f: number) => Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * f);
  const activeIndex = INDUSTRIES.reduce((acc, item, i) => (frame >= at(item.at) ? i : acc), -1);
  const cardW = 300;
  const gap = 22;
  const left = (VIDEO.width - (cardW * INDUSTRIES.length + gap * (INDUSTRIES.length - 1))) / 2;
  const servicesAt = at(0.55);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <div style={{ position: "absolute", left: 250, top: 140, opacity: 0.14, filter: "blur(10px)", transform: "scale(0.9)" }}>
        <BrowserFrame screen="requests.png" width={1000} />
      </div>
      <div style={{ position: "absolute", left: 1330, top: 120, opacity: 0.14, filter: "blur(10px)" }}>
        <PhoneFrame screen="mobile-approvals.png" width={260} />
      </div>

      <AbsoluteFill style={{ alignItems: "center", paddingTop: 120 }}>
        <Headline align="center" size="lg" title="Same engine. Your business." subtitle="Purchase requests, expenses and vendor onboarding — adapted to your policies and your approvers." width={900} delay={2} />
      </AbsoluteFill>

      <div style={{ position: "absolute", top: 400, left, display: "flex", gap }}>
        {INDUSTRIES.map((item, i) => {
          const enter = springIn(frame, fps, at(item.at), 140);
          const active = i === activeIndex;
          return (
            <div
              key={item.title}
              style={{
                width: cardW,
                padding: "22px 22px 20px",
                borderRadius: 18,
                background: active ? colors.cardActive : colors.card,
                border: `1px solid ${active ? colors.cardActiveBorder : colors.cardBorder}`,
                boxShadow: active ? `0 20px 60px ${colors.glowA}` : "none",
                opacity: enter,
                transform: `translateY(${(1 - enter) * 40}px) scale(${active ? 1.04 : 1})`,
                color: colors.text,
              }}
            >
              <div style={{ width: 44, height: 44, borderRadius: 12, background: "rgba(99,102,241,0.18)", color: "#C7D2FE", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Icon index={i} />
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, marginTop: 16, letterSpacing: "-0.01em" }}>{item.title}</div>
              <div style={{ fontSize: 15, color: colors.muted, marginTop: 6, lineHeight: 1.35 }}>{item.blurb}</div>
            </div>
          );
        })}
      </div>

      <div style={{ position: "absolute", left: 0, right: 0, top: 690, display: "flex", flexDirection: "column", alignItems: "center", opacity: fadeIn(frame, servicesAt, 14), transform: `translateY(${rise(frame, servicesAt, 20)}px)` }}>
        <div style={{ color: colors.accent, fontSize: 14, fontWeight: 700, letterSpacing: "0.28em" }}>WHAT I BUILD</div>
        <div style={{ display: "flex", gap: 22, marginTop: 20 }}>
          {SERVICES.map((s) => {
            const enter = springIn(frame, fps, at(s.at), 150);
            return (
              <div key={s.title} style={{ width: 460, padding: "16px 20px", borderRadius: 14, background: "rgba(15,23,42,0.75)", border: `1px solid ${colors.cardBorder}`, opacity: enter, transform: `translateY(${(1 - enter) * 24}px)` }}>
                <div style={{ color: colors.text, fontSize: 19, fontWeight: 700 }}>{s.title}</div>
                <div style={{ color: colors.muted, fontSize: 14.5, marginTop: 4, lineHeight: 1.35 }}>{s.blurb}</div>
              </div>
            );
          })}
        </div>
      </div>
    </AbsoluteFill>
  );
}
