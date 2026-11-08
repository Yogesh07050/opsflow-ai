import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { sceneOpacity, springIn } from "../anim";
import { BrowserFrame } from "../components/BrowserFrame";
import { Headline } from "../components/Headline";
import { PhoneFrame } from "../components/PhoneFrame";
import { sceneById } from "../Showcase";
import { colors, fonts, VIDEO } from "../theme";

const INDUSTRIES = [
  { at: 0.17, title: "Agencies", blurb: "Freelancer invoices & client spend", ask: "Approve the illustrator's invoice for the Q4 campaign?" },
  { at: 0.36, title: "Construction", blurb: "Site expenses with receipts", ask: "Fuel and materials from the Riverside site — $612" },
  { at: 0.53, title: "Professional services", blurb: "Client entertainment under policy", ask: "Dinner with the Hartley account, 4 guests, $184" },
  { at: 0.7, title: "SaaS companies", blurb: "Equipment & licences for new hires", ask: "3 laptops + Figma seats for the design team" },
  { at: 0.86, title: "Distribution", blurb: "Vendor onboarding without duplicates", ask: "Onboard Nimbus Logistics — W-9 and bank letter attached" },
] as const;

function Icon({ index }: { index: number }) {
  const paths = [
    "M4 7h16v12H4z M9 7V5h6v2", // briefcase
    "M3 20h18 M6 20V10l6-4 6 4v10 M10 20v-5h4v5", // site
    "M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z", // shield
    "M4 6h16v10H4z M8 20h8", // laptop
    "M3 7h11v9H3z M14 10h4l3 3v3h-7z M7 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z M17 19a1.5 1.5 0 100-3 1.5 1.5 0 000 3z", // truck
  ];
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[index] ?? paths[0]!} />
    </svg>
  );
}

export function IndustriesScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const scene = sceneById("industries");
  const atSpeech = (f: number) => Math.round(scene.leadInFrames + scene.audioSeconds * VIDEO.fps * f);
  const activeIndex = INDUSTRIES.reduce((acc, item, i) => (frame >= atSpeech(item.at) ? i : acc), -1);

  const cardW = 320;
  const gap = 24;
  const left = (VIDEO.width - (cardW * INDUSTRIES.length + gap * (INDUSTRIES.length - 1))) / 2;

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      {/* Blurred product behind, as in the reference film. */}
      <div style={{ position: "absolute", left: 250, top: 140, opacity: 0.18, filter: "blur(10px)", transform: "scale(0.9)" }}>
        <BrowserFrame screen="members.png" width={1000} />
      </div>
      <div style={{ position: "absolute", left: 1330, top: 120, opacity: 0.16, filter: "blur(10px)" }}>
        <PhoneFrame screen="mobile-dashboard.png" width={260} />
      </div>

      <AbsoluteFill style={{ alignItems: "center", paddingTop: 190 }}>
        <Headline
          align="center"
          size="xl"
          title="Same engine. Your business."
          subtitle="Purchase requests, expenses and vendor onboarding — adapted to your policies and your approvers."
          width={900}
          delay={4}
        />
      </AbsoluteFill>

      {INDUSTRIES.map((item, i) => {
        const enter = springIn(frame, fps, 30 + i * 6, 110);
        const active = i === activeIndex;
        return (
          <div
            key={item.title}
            style={{
              position: "absolute",
              left: left + i * (cardW + gap),
              top: 560,
              width: cardW,
              height: 290,
              borderRadius: 20,
              padding: "22px 22px 20px",
              background: active ? colors.cardActive : "rgba(10, 15, 32, 0.78)",
              border: `1px solid ${active ? colors.cardActiveBorder : colors.cardBorder}`,
              boxShadow: active ? "0 28px 80px rgba(79,70,229,0.3)" : "0 18px 50px rgba(2,6,23,0.4)",
              backdropFilter: "blur(8px)",
              opacity: enter,
              transform: `translateY(${(1 - enter) * 40 + (active ? -10 : 0)}px)`,
              transition: "transform 200ms",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: active ? "rgba(129,140,248,0.25)" : "rgba(148,163,184,0.12)",
                color: active ? "#C7D2FE" : colors.textSoft,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon index={i} />
            </div>
            <div style={{ color: colors.text, fontSize: 22, fontWeight: 700, marginTop: 16, letterSpacing: "-0.01em" }}>
              {item.title}
            </div>
            <div style={{ color: colors.muted, fontSize: 14.5, marginTop: 4 }}>{item.blurb}</div>
            <div
              style={{
                marginTop: "auto",
                padding: "12px 14px",
                borderRadius: 12,
                background: active ? colors.accentDeep : "rgba(255,255,255,0.06)",
                color: active ? "#fff" : colors.textSoft,
                fontSize: 14.5,
                lineHeight: 1.4,
              }}
            >
              {item.ask}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
}
