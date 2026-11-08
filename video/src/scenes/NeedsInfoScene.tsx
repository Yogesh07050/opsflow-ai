import { useCurrentFrame, useVideoConfig } from "remotion";

import { springIn } from "../anim";
import { Cursor, Spotlight } from "../components/motion";
import { ScreenScene, speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

const W = 1500;
const H = W * (1000 / 1600);

function SentBackBadge({ at }: { at: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = springIn(frame, fps, at, 170);
  if (enter <= 0) return null;
  return (
    <div
      style={{
        position: "absolute",
        left: "60%",
        top: "27%",
        display: "flex",
        alignItems: "center",
        gap: 10,
        padding: "10px 16px",
        borderRadius: 12,
        background: "rgba(15,23,42,0.92)",
        border: `1px solid ${colors.warning}`,
        color: colors.text,
        fontFamily: fonts.sans,
        fontSize: 17,
        fontWeight: 600,
        boxShadow: `0 16px 40px rgba(2,6,23,0.45), 0 0 30px ${colors.warning}44`,
        opacity: enter,
        transform: `translateY(${(1 - enter) * -16}px)`,
        whiteSpace: "nowrap",
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={colors.warning} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M9 14l-4-4 4-4" />
        <path d="M5 10h9a5 5 0 010 10h-3" />
      </svg>
      Back to the submitter — no approver involved
    </div>
  );
}

export function NeedsInfoScene() {
  const scene = sceneById("needs-info");
  const at = (f: number) => speechFrame(scene, f);
  return (
    <ScreenScene
      url="opsflow.app/requests/PR-0003"
      screens={[
        {
          file: "request-needs-info.png",
          focus: { x: 0.5, y: 0.45 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: (
            <>
              <Spotlight x={0.2} y={0.345} w={0.76} h={0.315} start={at(0.08)} tone="warning" label="Quotation required above 1,000 USD — explained in plain language" />
              <SentBackBadge at={at(0.4)} />
              <Cursor
                path={[
                  { frame: at(0.6), x: W * 0.52, y: H * 0.5 },
                  { frame: at(0.78), x: W * 0.265, y: H * 0.632, click: true },
                  { frame: at(0.95), x: W * 0.27, y: H * 0.64 },
                ]}
              />
            </>
          ),
        },
      ]}
      callout={{ number: "04", title: "Sent back, not stuck", subtitle: "Clear instructions · attach the quote · one-click resubmit" }}
    />
  );
}
