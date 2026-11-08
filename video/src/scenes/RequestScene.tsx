import { useCurrentFrame, useVideoConfig } from "remotion";

import { fadeIn, springIn } from "../anim";
import { Spotlight } from "../components/motion";
import { ScreenScene, speechFrame } from "../components/ScreenScene";
import { sceneById } from "../Showcase";
import { colors, fonts } from "../theme";

/** A PDF icon that drops into the upload zone, then the processed card lights up. */
function DropAndProcess({ dropAt, processedAt }: { dropAt: number; processedAt: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fall = springIn(frame, fps, dropAt, 60);
  const visible = frame >= dropAt - 2 && frame < processedAt + 6;
  const scanning = frame >= dropAt + 22 && frame < processedAt;
  return (
    <>
      {visible ? (
        <div
          style={{
            position: "absolute",
            left: "56%",
            top: `${18 + fall * 50}%`,
            transform: `translate(-50%, -50%) rotate(${(1 - fall) * -14}deg) scale(${1.1 - fall * 0.25})`,
            opacity: fadeIn(frame, dropAt, 6) * (frame > processedAt ? 0 : 1),
            fontFamily: fonts.sans,
          }}
        >
          <div style={{ width: 92, height: 116, borderRadius: 10, background: "#fff", boxShadow: "0 24px 60px rgba(2,6,23,0.45)", border: "1px solid #E2E8F0", position: "relative", overflow: "hidden" }}>
            <div style={{ position: "absolute", left: 12, right: 12, top: 18, display: "flex", flexDirection: "column", gap: 7 }}>
              {[0.9, 0.7, 0.8, 0.5, 0.75].map((w, i) => (
                <div key={i} style={{ height: 5, width: `${w * 100}%`, borderRadius: 3, background: "#CBD5E1" }} />
              ))}
            </div>
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: "4px 0", textAlign: "center", background: "#DC2626", color: "#fff", fontSize: 12, fontWeight: 800, letterSpacing: "0.1em" }}>PDF</div>
            {scanning ? (
              <div style={{ position: "absolute", left: 0, right: 0, top: `${((frame - dropAt) * 6) % 100}%`, height: 3, background: colors.accent, boxShadow: `0 0 14px ${colors.accent}` }} />
            ) : null}
          </div>
        </div>
      ) : null}
      {scanning ? (
        <div style={{ position: "absolute", left: "56%", top: "61%", transform: "translateX(-50%)", padding: "6px 12px", borderRadius: 8, background: "rgba(15,23,42,0.9)", color: "#C7D2FE", fontSize: 14, fontWeight: 600, fontFamily: fonts.sans, whiteSpace: "nowrap" }}>
          Reading page 1 · PyMuPDF text layer · OCR if needed
        </div>
      ) : null}
      <Spotlight x={0.215} y={0.805} w={0.735} h={0.14} start={processedAt} label="Processed · vendor, totals and date extracted" tone="success" />
    </>
  );
}

export function RequestScene() {
  const scene = sceneById("request");
  const at = (f: number) => speechFrame(scene, f);
  return (
    <ScreenScene
      url="opsflow.app/requests/new?type=PURCHASE"
      cuts={[0, at(0.38)]}
      screens={[
        {
          file: "request-new.png",
          focus: { x: 0.45, y: 0.3 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: <Spotlight x={0.2} y={0.3} w={0.76} h={0.6} start={at(0.06)} until={at(0.36)} label="Purchase request · standing desks · 3,180 USD" />,
        },
        {
          file: "request-new-document.png",
          focus: { x: 0.5, y: 0.75 },
          zoomFrom: 1,
          zoomTo: 1,
          overlay: <DropAndProcess dropAt={at(0.42)} processedAt={at(0.74)} />,
        },
      ]}
      callout={{ number: "02", title: "Requests with their documents", subtitle: "Private storage · page-by-page text · Tesseract OCR for scans" }}
    />
  );
}
