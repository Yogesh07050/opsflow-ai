import { AbsoluteFill, useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, keyframes, sceneOpacity, springIn } from "../anim";
import { Headline } from "../components/Headline";
import { colors, fonts } from "../theme";

const REQUESTS: Array<{ text: string; x: number; y: number; delay: number }> = [
  { text: "Need 3 laptops for the new designers", x: 150, y: 150, delay: 0 },
  { text: "Client dinner — $184, receipt attached", x: 1180, y: 120, delay: 6 },
  { text: "Can we onboard Nimbus Logistics as a vendor?", x: 620, y: 230, delay: 12 },
  { text: "Who approves this one?", x: 1480, y: 300, delay: 18 },
  { text: "Is this over my limit?", x: 120, y: 420, delay: 24 },
  { text: "Did finance already pay it?", x: 1200, y: 520, delay: 30 },
  { text: "Taxi receipts from the Berlin trip", x: 380, y: 640, delay: 36 },
  { text: "Where did the quote go?", x: 1540, y: 720, delay: 42 },
  { text: "Renewing the Figma licences", x: 820, y: 820, delay: 48 },
  { text: "Is this vendor already in the system?", x: 180, y: 880, delay: 54 },
];

export function IntroScene() {
  const frame = useCurrentFrame();
  const { fps, durationInFrames } = useVideoConfig();
  const headlineAt = 78;
  const dim = keyframes(frame, [
    [headlineAt - 10, 1],
    [headlineAt + 20, 0.28],
  ]);

  return (
    <AbsoluteFill style={{ opacity: sceneOpacity(frame, durationInFrames, 10, 18) }}>
      {REQUESTS.map((r, i) => {
        const enter = springIn(frame, fps, r.delay, 90);
        const bob = Math.sin(frame / 38 + i) * 6;
        return (
          <div
            key={r.text}
            style={{
              position: "absolute",
              left: r.x,
              top: r.y + bob,
              padding: "12px 20px",
              borderRadius: 999,
              background: "rgba(15, 23, 42, 0.78)",
              border: `1px solid ${colors.chipBorder}`,
              color: colors.textSoft,
              fontFamily: fonts.sans,
              fontSize: 20,
              fontWeight: 500,
              whiteSpace: "nowrap",
              boxShadow: "0 12px 40px rgba(2, 6, 23, 0.5)",
              opacity: enter * dim,
              transform: `translateY(${(1 - enter) * 18}px) scale(${0.96 + enter * 0.04})`,
            }}
          >
            {r.text}
          </div>
        );
      })}

      <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", opacity: fadeIn(frame, headlineAt, 1) }}>
        <Headline
          align="center"
          size="xl"
          title="Same requests."
          subtitle="Every week. Every inbox."
          delay={headlineAt}
        />
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
