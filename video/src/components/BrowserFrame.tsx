import type { CSSProperties, ReactNode } from "react";
import { Img, staticFile } from "remotion";

import { colors, fonts } from "../theme";

interface BrowserFrameProps {
  /** File under public/screens, e.g. "dashboard.png". */
  screen: string;
  url?: string;
  /** Rendered width of the window in px (the screenshot is 1600×1000 css px). */
  width?: number;
  /** Zoom factor applied to the screenshot around `focus` (fractions of width/height). */
  zoom?: number;
  focus?: { x: number; y: number };
  style?: CSSProperties;
  children?: ReactNode;
}

const SCREEN_RATIO = 1000 / 1600;

/** Dark browser chrome around a real app screenshot, with optional pan/zoom. */
export function BrowserFrame({
  screen,
  url = "opsflow.app",
  width = 1240,
  zoom = 1,
  focus = { x: 0.5, y: 0.5 },
  style,
  children,
}: BrowserFrameProps) {
  const contentHeight = width * SCREEN_RATIO;
  return (
    <div
      style={{
        width,
        borderRadius: 16,
        background: "#0B1222",
        border: `1px solid rgba(255,255,255,0.10)`,
        boxShadow: "0 40px 120px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(99,102,241,0.12)",
        overflow: "hidden",
        fontFamily: fonts.sans,
        ...style,
      }}
    >
      <div
        style={{
          height: 44,
          display: "flex",
          alignItems: "center",
          padding: "0 16px",
          gap: 8,
          background: "linear-gradient(180deg, #111A30, #0D1527)",
          borderBottom: "1px solid rgba(255,255,255,0.06)",
        }}
      >
        {["#FF5F57", "#FEBC2E", "#28C840"].map((c) => (
          <span key={c} style={{ width: 11, height: 11, borderRadius: "50%", background: c, opacity: 0.9 }} />
        ))}
        <div
          style={{
            margin: "0 auto",
            minWidth: 300,
            height: 26,
            borderRadius: 7,
            background: "rgba(255,255,255,0.06)",
            color: colors.muted,
            fontSize: 12.5,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            letterSpacing: "0.01em",
          }}
        >
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="4" y="10" width="16" height="11" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3" />
          </svg>
          {url}
        </div>
        <span style={{ width: 52 }} />
      </div>
      <div style={{ position: "relative", width, height: contentHeight, overflow: "hidden", background: "#F8FAFC" }}>
        <Img
          src={staticFile(`screens/${screen}`)}
          style={{
            width: "100%",
            height: "100%",
            display: "block",
            transform: `scale(${zoom})`,
            transformOrigin: `${focus.x * 100}% ${focus.y * 100}%`,
          }}
        />
        {/* Overlays share the screenshot's transform so fractions keep pointing at the same pixels. */}
        <div
          style={{
            position: "absolute",
            inset: 0,
            transform: `scale(${zoom})`,
            transformOrigin: `${focus.x * 100}% ${focus.y * 100}%`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
