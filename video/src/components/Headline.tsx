import type { CSSProperties, ReactNode } from "react";
import { useCurrentFrame } from "remotion";

import { fadeIn, rise } from "../anim";
import { colors, fonts } from "../theme";

interface HeadlineProps {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  align?: "left" | "center";
  size?: "md" | "lg" | "xl";
  width?: number;
  delay?: number;
  style?: CSSProperties;
}

const TITLE_SIZE = { md: 48, lg: 64, xl: 84 } as const;

/** Eyebrow + title + subtitle with a staggered rise-in. */
export function Headline({
  eyebrow,
  title,
  subtitle,
  align = "left",
  size = "lg",
  width,
  delay = 0,
  style,
}: HeadlineProps) {
  const frame = useCurrentFrame();
  const block = (offset: number): CSSProperties => ({
    opacity: fadeIn(frame, delay + offset, 16),
    transform: `translateY(${rise(frame, delay + offset, 24)}px)`,
  });

  return (
    <div
      style={{
        fontFamily: fonts.sans,
        textAlign: align,
        width,
        display: "flex",
        flexDirection: "column",
        alignItems: align === "center" ? "center" : "flex-start",
        ...style,
      }}
    >
      {eyebrow ? (
        <div
          style={{
            ...block(0),
            color: colors.accent,
            fontSize: 15,
            fontWeight: 700,
            letterSpacing: "0.26em",
            textTransform: "uppercase",
            marginBottom: 18,
          }}
        >
          {eyebrow}
        </div>
      ) : null}
      <div
        style={{
          ...block(6),
          color: colors.text,
          fontSize: TITLE_SIZE[size],
          fontWeight: 700,
          letterSpacing: "-0.03em",
          lineHeight: 1.08,
        }}
      >
        {title}
      </div>
      {subtitle ? (
        <div
          style={{
            ...block(14),
            color: colors.muted,
            fontSize: size === "xl" ? 26 : 22,
            fontWeight: 400,
            lineHeight: 1.45,
            marginTop: 20,
            maxWidth: width ?? 760,
          }}
        >
          {subtitle}
        </div>
      ) : null}
    </div>
  );
}
