import { useCurrentFrame, useVideoConfig } from "remotion";

import { fadeOut, springIn } from "../anim";
import { colors, fonts } from "../theme";

interface CalloutProps {
  number: string;
  title: string;
  subtitle?: string;
  /** Frame (within the scene) at which the chip appears. */
  delay?: number;
  /** Frame at which it leaves; omit to stay until the scene ends. */
  until?: number;
  left?: number;
  bottom?: number;
}

/** Numbered feature chip, bottom-left, like the reference film's callouts. */
export function Callout({ number, title, subtitle, delay = 0, until, left = 56, bottom = 56 }: CalloutProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = springIn(frame, fps, delay, 140);
  const leave = until === undefined ? 1 : fadeOut(frame, until, 10);
  const opacity = Math.min(enter, leave);
  if (opacity <= 0) return null;

  return (
    <div
      style={{
        position: "absolute",
        left,
        bottom,
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "12px 20px 12px 12px",
        borderRadius: 14,
        background: colors.chip,
        border: `1px solid ${colors.chipBorder}`,
        boxShadow: "0 18px 50px rgba(2, 6, 23, 0.55)",
        backdropFilter: "blur(10px)",
        fontFamily: fonts.sans,
        opacity,
        transform: `translateY(${(1 - enter) * 26}px)`,
      }}
    >
      <div
        style={{
          width: 34,
          height: 34,
          borderRadius: 9,
          background: `linear-gradient(135deg, ${colors.accentStrong}, ${colors.accentDeep})`,
          color: "#fff",
          fontSize: 13,
          fontWeight: 700,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          letterSpacing: "0.04em",
          flexShrink: 0,
        }}
      >
        {number}
      </div>
      <div>
        <div style={{ color: colors.text, fontSize: 19, fontWeight: 600, letterSpacing: "-0.01em" }}>{title}</div>
        {subtitle ? <div style={{ color: colors.muted, fontSize: 13.5, marginTop: 2 }}>{subtitle}</div> : null}
      </div>
    </div>
  );
}
