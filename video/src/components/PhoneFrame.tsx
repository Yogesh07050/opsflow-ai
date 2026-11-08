import type { CSSProperties } from "react";
import { Img, staticFile } from "remotion";

interface PhoneFrameProps {
  /** File under public/screens captured at 390×844 css px. */
  screen: string;
  width?: number;
  style?: CSSProperties;
}

const RATIO = 844 / 390;

/** Minimal phone mockup around a mobile screenshot. */
export function PhoneFrame({ screen, width = 300, style }: PhoneFrameProps) {
  const bezel = Math.round(width * 0.04);
  const innerWidth = width - bezel * 2;
  const innerHeight = innerWidth * RATIO;
  return (
    <div
      style={{
        width,
        height: innerHeight + bezel * 2,
        borderRadius: width * 0.16,
        background: "linear-gradient(160deg, #1E293B, #0B1222)",
        boxShadow: "0 40px 100px rgba(2, 6, 23, 0.7), inset 0 0 0 1px rgba(255,255,255,0.08)",
        padding: bezel,
        position: "relative",
        ...style,
      }}
    >
      <div
        style={{
          width: innerWidth,
          height: innerHeight,
          borderRadius: width * 0.125,
          overflow: "hidden",
          background: "#F8FAFC",
          position: "relative",
        }}
      >
        <Img src={staticFile(`screens/${screen}`)} style={{ width: "100%", display: "block" }} />
        <div
          style={{
            position: "absolute",
            top: 10,
            left: "50%",
            transform: "translateX(-50%)",
            width: innerWidth * 0.3,
            height: innerWidth * 0.075,
            borderRadius: 999,
            background: "#0B1222",
          }}
        />
      </div>
    </div>
  );
}
