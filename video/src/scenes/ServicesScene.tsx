import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, rise, sceneOpacity, springIn } from "../anim";
import { Headline } from "../components/Headline";
import { colors, fonts, VIDEO } from "../theme";

const SERVICES = [
  {
    title: "AI-powered applications",
    blurb: "Custom web apps with LLM features — FastAPI, React, PostgreSQL — built to production standards.",
  },
  {
    title: "Workflow & approval automation",
    blurb: "Human-in-the-loop pipelines with deterministic rules, Celery workers, webhooks and audit trails.",
  },
  {
    title: "Document intelligence",
    blurb: "OCR and structured extraction from invoices, receipts and forms — validated against your rules.",
  },
];

const STACK = [
  "Python",
  "FastAPI",
  "PostgreSQL",
  "Redis",
  "Celery",
  "React",
  "TypeScript",
  "Tailwind",
  "Docker",
  "Nginx",
  "Claude",
  "OpenAI",
  "AWS",
];

export function ServicesScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const cardW = 480;
  const gap = 28;
  const left = (VIDEO.width - (cardW * 3 + gap * 2)) / 2;

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames), fontFamily: fonts.sans }}>
      <AbsoluteFill style={{ alignItems: "center", paddingTop: 150 }}>
        <Headline
          align="center"
          size="md"
          eyebrow="What I build for clients"
          title={
            <>
              AI Full-Stack Development · Workflow Automation
              <br />
              AI Agents · Document Intelligence
            </>
          }
          width={1300}
          delay={2}
        />
      </AbsoluteFill>

      {SERVICES.map((service, i) => {
        const enter = springIn(frame, fps, 26 + i * 8, 110);
        return (
          <div
            key={service.title}
            style={{
              position: "absolute",
              left: left + i * (cardW + gap),
              top: 470,
              width: cardW,
              height: 210,
              borderRadius: 20,
              padding: "26px 28px",
              background: colors.card,
              border: `1px solid ${colors.cardBorder}`,
              boxShadow: "0 18px 50px rgba(2,6,23,0.4)",
              opacity: enter,
              transform: `translateY(${(1 - enter) * 36}px)`,
            }}
          >
            <div style={{ color: colors.text, fontSize: 24, fontWeight: 700, letterSpacing: "-0.01em" }}>{service.title}</div>
            <div style={{ color: colors.muted, fontSize: 17, lineHeight: 1.5, marginTop: 12 }}>{service.blurb}</div>
          </div>
        );
      })}

      <div
        style={{
          position: "absolute",
          top: 740,
          left: 0,
          width: "100%",
          display: "flex",
          justifyContent: "center",
          flexWrap: "wrap",
          gap: 10,
          padding: "0 200px",
        }}
      >
        {STACK.map((item, i) => (
          <span
            key={item}
            style={{
              padding: "8px 14px",
              borderRadius: 999,
              background: "rgba(255,255,255,0.05)",
              border: `1px solid ${colors.cardBorder}`,
              color: colors.textSoft,
              fontSize: 15,
              fontWeight: 600,
              opacity: fadeIn(frame, 64 + i * 3, 10),
              transform: `translateY(${rise(frame, 64 + i * 3, 14, 10)}px)`,
            }}
          >
            {item}
          </span>
        ))}
      </div>
    </AbsoluteFill>
  );
}
