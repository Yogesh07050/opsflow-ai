import { useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, springIn } from "../anim";
import { Cursor, Spotlight } from "../components/motion";
import { ScreenScene, speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

const W = 1500;
const H = W * (1000 / 1600);

/** Big animated check that lands on the Approve button, plus the audit note. */
function Approved({ at }: { at: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = springIn(frame, fps, at, 200);
  const draw = springIn(frame, fps, at + 4, 120);
  if (pop <= 0) return null;
  return (
    <>
      <div
        style={{
          position: "absolute",
          left: `${0.248 * 100}%`,
          top: `${0.64 * 100}%`,
          width: 86,
          height: 86,
          borderRadius: "50%",
          background: colors.success,
          boxShadow: `0 0 0 ${8 * pop}px rgba(52,211,153,0.25), 0 20px 50px rgba(5,150,105,0.5)`,
          transform: `translate(-50%, -50%) scale(${0.4 + pop * 0.6})`,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12.5l5 5L20 7" strokeDasharray="30" strokeDashoffset={30 - 30 * draw} />
        </svg>
      </div>
      <div
        style={{
          position: "absolute",
          left: `${0.3 * 100}%`,
          top: `${0.69 * 100}%`,
          padding: "8px 14px",
          borderRadius: 10,
          background: "rgba(15,23,42,0.92)",
          color: colors.text,
          fontFamily: fonts.sans,
          fontSize: 16,
          fontWeight: 600,
          whiteSpace: "nowrap",
          opacity: fadeIn(frame, at + 10, 10),
          border: `1px solid ${colors.success}`,
        }}
      >
        Approved by Maya Manager · recorded in the audit trail · next tier notified
      </div>
    </>
  );
}

function Rules({ at }: { at: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const rules = ["Never your own request", "Never decided twice", "Rejections need a reason"];
  return (
    <div style={{ position: "absolute", right: 70, bottom: 64, display: "flex", flexDirection: "column", gap: 10, alignItems: "flex-end", fontFamily: fonts.sans }}>
      {rules.map((rule, i) => {
        const enter = springIn(frame, fps, at + i * 9, 160);
        return (
          <div
            key={rule}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 10,
              padding: "10px 16px",
              borderRadius: 999,
              background: "rgba(15,23,42,0.88)",
              border: `1px solid ${colors.cardActiveBorder}`,
              color: colors.text,
              fontSize: 17,
              fontWeight: 600,
              opacity: enter,
              transform: `translateX(${(1 - enter) * 40}px)`,
              boxShadow: "0 14px 40px rgba(2,6,23,0.45)",
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={colors.accent} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 3l8 3.5v5c0 5-3.4 8.6-8 9.5-4.6-.9-8-4.5-8-9.5v-5z" />
            </svg>
            {rule}
          </div>
        );
      })}
    </div>
  );
}

export function ApprovalsScene() {
  const scene = sceneById("approvals");
  const at = (f: number) => speechFrame(scene, f);
  return (
    <ScreenScene
      url="opsflow.app/approvals"
      cuts={[0, at(0.3)]}
      screens={[
        {
          file: "approvals.png",
          focus: { x: 0.5, y: 0.35 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: (
            <>
              <Spotlight x={0.215} y={0.34} w={0.73} h={0.06} start={at(0.05)} label="Assigned to Maya · requires a Manager" radius={10} />
              <Cursor path={[{ frame: at(0.1), x: W * 0.62, y: H * 0.62 }, { frame: at(0.24), x: W * 0.42, y: H * 0.372, click: true }]} />
            </>
          ),
        },
        {
          file: "approval-detail.png",
          focus: { x: 0.45, y: 0.5 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: (
            <>
              <Spotlight x={0.2} y={0.52} w={0.5} h={0.165} start={at(0.34)} label="A human decides" />
              <Cursor path={[{ frame: at(0.38), x: W * 0.45, y: H * 0.5 }, { frame: at(0.58), x: W * 0.252, y: H * 0.645, click: true }, { frame: at(0.75), x: W * 0.3, y: H * 0.72 }]} />
              <Approved at={at(0.6)} />
            </>
          ),
        },
      ]}
      callout={{ number: "05", title: "Human decisions, recorded", subtitle: "Approve · reject with a reason · request information" }}
    >
      <Rules at={at(0.78)} />
    </ScreenScene>
  );
}
