/**
 * Motion primitives shared by the chapters: animated numbers, typewriter text, pulsing
 * highlights over screenshots, a choreographed cursor, field chips with confidence meters,
 * animated checklists and a step rail with a travelling spark. All are pure functions of the
 * current frame, so renders are deterministic.
 */
import type { CSSProperties, ReactNode } from "react";
import { interpolate, useCurrentFrame, useVideoConfig } from "remotion";

import { clamp, easeInOut, easeOut, fadeIn, springIn } from "../anim";
import { colors, fonts } from "../theme";

/* ── Counter ─────────────────────────────────────────────────────────────── */

interface CounterProps {
  to: number;
  from?: number;
  start: number;
  duration?: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  style?: CSSProperties;
}

/** Number that counts up with an ease-out, formatted with thousands separators. */
export function Counter({ to, from = 0, start, duration = 40, decimals = 0, prefix = "", suffix = "", style }: CounterProps) {
  const frame = useCurrentFrame();
  const value = interpolate(frame, [start, start + duration], [from, to], { ...clamp, easing: easeOut });
  const text = value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  return (
    <span style={{ fontVariantNumeric: "tabular-nums", opacity: fadeIn(frame, start, 8), ...style }}>
      {prefix}
      {text}
      {suffix}
    </span>
  );
}

/* ── Typewriter ──────────────────────────────────────────────────────────── */

interface TypewriterProps {
  text: string;
  start: number;
  /** Characters per frame. */
  speed?: number;
  caret?: boolean;
  style?: CSSProperties;
}

export function Typewriter({ text, start, speed = 0.9, caret = true, style }: TypewriterProps) {
  const frame = useCurrentFrame();
  const shown = Math.max(0, Math.min(text.length, Math.floor((frame - start) * speed)));
  const done = shown >= text.length;
  const blink = Math.floor(frame / 14) % 2 === 0;
  return (
    <span style={{ whiteSpace: "pre-wrap", ...style }}>
      {text.slice(0, shown)}
      {caret && (!done || blink) && frame >= start ? (
        <span style={{ display: "inline-block", width: 2, height: "1em", background: "currentColor", marginLeft: 1, verticalAlign: "-0.15em", opacity: done && !blink ? 0 : 1 }} />
      ) : null}
    </span>
  );
}

/* ── Spotlight (pulsing highlight over a screenshot region) ──────────────── */

interface SpotlightProps {
  /** Region in fractions of the parent (0–1). */
  x: number;
  y: number;
  w: number;
  h: number;
  start: number;
  until?: number;
  label?: string;
  tone?: "accent" | "success" | "warning" | "danger";
  radius?: number;
}

const TONES = {
  accent: { stroke: "#818CF8", glow: "rgba(99,102,241,0.55)", chip: "linear-gradient(135deg,#6366F1,#4F46E5)" },
  success: { stroke: "#34D399", glow: "rgba(52,211,153,0.5)", chip: "linear-gradient(135deg,#10B981,#059669)" },
  warning: { stroke: "#FBBF24", glow: "rgba(251,191,36,0.5)", chip: "linear-gradient(135deg,#F59E0B,#D97706)" },
  danger: { stroke: "#F87171", glow: "rgba(248,113,113,0.5)", chip: "linear-gradient(135deg,#EF4444,#B91C1C)" },
} as const;

/** Rounded outline that springs in, breathes, and dims everything else slightly. */
export function Spotlight({ x, y, w, h, start, until, label, tone = "accent", radius = 14 }: SpotlightProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const enter = springIn(frame, fps, start, 150);
  const leave = until === undefined ? 1 : interpolate(frame, [until - 8, until], [1, 0], clamp);
  const opacity = Math.min(enter, leave);
  if (opacity <= 0) return null;
  const breathe = 1 + 0.012 * Math.sin((frame - start) / 7);
  const palette = TONES[tone];
  return (
    <>
      {/* soft vignette outside the region */}
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: 0.28 * opacity,
          background: "rgba(2,6,23,1)",
          maskImage: `radial-gradient(ellipse ${w * 100 + 12}% ${h * 100 + 14}% at ${(x + w / 2) * 100}% ${(y + h / 2) * 100}%, transparent 60%, black 100%)`,
          WebkitMaskImage: `radial-gradient(ellipse ${w * 100 + 12}% ${h * 100 + 14}% at ${(x + w / 2) * 100}% ${(y + h / 2) * 100}%, transparent 60%, black 100%)`,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: `${x * 100}%`,
          top: `${y * 100}%`,
          width: `${w * 100}%`,
          height: `${h * 100}%`,
          border: `3px solid ${palette.stroke}`,
          borderRadius: radius,
          boxShadow: `0 0 0 6px ${palette.glow.replace("0.5", "0.18").replace("0.55", "0.2")}, 0 0 40px ${palette.glow}`,
          opacity,
          transform: `scale(${(0.92 + enter * 0.08) * breathe})`,
          pointerEvents: "none",
        }}
      >
        {label ? (
          <div
            style={{
              position: "absolute",
              left: -3,
              top: -40,
              padding: "6px 12px",
              borderRadius: 8,
              background: palette.chip,
              color: "#fff",
              fontFamily: fonts.sans,
              fontSize: 15,
              fontWeight: 700,
              letterSpacing: "0.01em",
              whiteSpace: "nowrap",
              boxShadow: "0 10px 30px rgba(2,6,23,0.45)",
              opacity: fadeIn(frame, start + 6, 10),
            }}
          >
            {label}
          </div>
        ) : null}
      </div>
    </>
  );
}

/* ── Cursor with click ripples ───────────────────────────────────────────── */

export interface CursorKeyframe {
  frame: number;
  x: number;
  y: number;
  click?: boolean;
}

interface CursorProps {
  path: CursorKeyframe[];
  /** Hide before the first keyframe / after the last + 40 frames. */
  size?: number;
}

/** Pointer that eases between keyframes (pixels inside the parent) and ripples on clicks. */
export function Cursor({ path, size = 30 }: CursorProps) {
  const frame = useCurrentFrame();
  if (path.length === 0) return null;
  const first = path[0]!;
  const last = path[path.length - 1]!;
  if (frame < first.frame - 1 || frame > last.frame + 45) return null;
  const xs = path.map((p) => p.frame);
  const x = interpolate(frame, xs, path.map((p) => p.x), { ...clamp, easing: easeInOut });
  const y = interpolate(frame, xs, path.map((p) => p.y), { ...clamp, easing: easeInOut });
  const appear = fadeIn(frame, first.frame, 8);
  const clicks = path.filter((p) => p.click);
  return (
    <>
      {clicks.map((c) => {
        const t = frame - c.frame;
        if (t < 0 || t > 26) return null;
        const r = 10 + t * 2.6;
        return (
          <div
            key={c.frame}
            style={{
              position: "absolute",
              left: c.x - r,
              top: c.y - r,
              width: r * 2,
              height: r * 2,
              borderRadius: "50%",
              border: "3px solid rgba(99,102,241,0.9)",
              opacity: 1 - t / 26,
              pointerEvents: "none",
            }}
          />
        );
      })}
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        style={{
          position: "absolute",
          left: x - 3,
          top: y - 2,
          opacity: appear,
          filter: "drop-shadow(0 4px 10px rgba(2,6,23,0.55))",
          transform: `scale(${clicks.some((c) => frame - c.frame >= 0 && frame - c.frame < 6) ? 0.86 : 1})`,
          transformOrigin: "top left",
          pointerEvents: "none",
        }}
      >
        <path d="M4 2l16 9.5-7.2 1.3L17 20.5 14.2 22 10 14.8 5.3 20z" fill="#0F172A" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" />
      </svg>
    </>
  );
}

/* ── Field chips with confidence meters ──────────────────────────────────── */

export interface FieldChipItem {
  label: string;
  value: string;
  confidence: number; // 0–1
}

interface FieldChipsProps {
  items: FieldChipItem[];
  start: number;
  stagger?: number;
  width?: number;
}

export function FieldChips({ items, start, stagger = 9, width = 420 }: FieldChipsProps) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10, width, fontFamily: fonts.sans }}>
      {items.map((item, i) => {
        const at = start + i * stagger;
        const enter = springIn(frame, fps, at, 160);
        const meter = interpolate(frame, [at + 6, at + 30], [0, item.confidence], { ...clamp, easing: easeOut });
        return (
          <div
            key={item.label}
            style={{
              display: "grid",
              gridTemplateColumns: "118px 1fr 64px",
              alignItems: "center",
              gap: 12,
              padding: "10px 14px",
              borderRadius: 12,
              background: colors.card,
              border: `1px solid ${colors.cardBorder}`,
              opacity: enter,
              transform: `translateX(${(1 - enter) * 30}px)`,
            }}
          >
            <span style={{ color: colors.muted, fontSize: 13.5, letterSpacing: "0.02em" }}>{item.label}</span>
            <span style={{ color: colors.text, fontSize: 17, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {item.value}
            </span>
            <span style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "flex-end" }}>
              <span style={{ width: 34, height: 5, borderRadius: 3, background: "rgba(148,163,184,0.22)", overflow: "hidden" }}>
                <span style={{ display: "block", width: `${meter * 100}%`, height: "100%", background: meter > 0.85 ? colors.success : colors.warning }} />
              </span>
              <span style={{ color: colors.textSoft, fontSize: 12.5, fontVariantNumeric: "tabular-nums", minWidth: 28, textAlign: "right" }}>
                {Math.round(meter * 100)}%
              </span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Checklist ───────────────────────────────────────────────────────────── */

export interface CheckItem {
  text: ReactNode;
  at: number;
  state?: "ok" | "warn" | "route";
}

export function Checklist({ items, width = 440 }: { items: CheckItem[]; width?: number }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, width, fontFamily: fonts.sans }}>
      {items.map((item, i) => {
        const enter = springIn(frame, fps, item.at, 140);
        const pop = springIn(frame, fps, item.at + 6, 260);
        const state = item.state ?? "ok";
        const color = state === "ok" ? colors.success : state === "warn" ? colors.warning : colors.accent;
        return (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 14, opacity: enter, transform: `translateX(${(1 - enter) * 24}px)` }}>
            <span
              style={{
                width: 30,
                height: 30,
                borderRadius: "50%",
                border: `2px solid ${color}`,
                background: `${color}22`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transform: `scale(${0.6 + pop * 0.4})`,
                flexShrink: 0,
              }}
            >
              {state === "route" ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" style={{ opacity: pop }}>
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12.5l5 5L20 7" strokeDasharray="30" strokeDashoffset={30 - 30 * pop} />
                </svg>
              )}
            </span>
            <span style={{ color: colors.text, fontSize: 19, lineHeight: 1.3 }}>{item.text}</span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Step rail with travelling spark ─────────────────────────────────────── */

interface StepRailProps {
  steps: string[];
  /** Fractional progress along the rail (0 = nothing, steps.length = all done). */
  progress: number;
  width?: number;
  waitingIndex?: number;
}

export function StepRail({ steps, progress, width = 1180, waitingIndex }: StepRailProps) {
  const frame = useCurrentFrame();
  const n = steps.length;
  const slot = width / n;
  const sparkX = Math.min(progress, n - 1) * slot + slot / 2;
  return (
    <div style={{ position: "relative", width, height: 120, fontFamily: fonts.sans }}>
      <div style={{ position: "absolute", left: slot / 2, right: slot / 2, top: 28, height: 4, background: "rgba(148,163,184,0.18)", borderRadius: 2 }} />
      <div
        style={{
          position: "absolute",
          left: slot / 2,
          width: Math.max(0, Math.min(progress, n - 1) * slot),
          top: 28,
          height: 4,
          background: `linear-gradient(90deg, ${colors.accentDeep}, ${colors.accent})`,
          borderRadius: 2,
          boxShadow: `0 0 18px ${colors.glowA}`,
        }}
      />
      {progress > 0 && progress < n ? (
        <div
          style={{
            position: "absolute",
            left: sparkX - 9,
            top: 21,
            width: 18,
            height: 18,
            borderRadius: "50%",
            background: "#fff",
            boxShadow: `0 0 24px 6px ${colors.glowA}`,
            opacity: 0.85 + 0.15 * Math.sin(frame / 3),
          }}
        />
      ) : null}
      {steps.map((label, i) => {
        const done = progress >= i + 1;
        const active = !done && progress > i;
        const waiting = waitingIndex === i && active;
        const color = done ? colors.success : active ? (waiting ? colors.warning : colors.accent) : "rgba(148,163,184,0.35)";
        const pulse = active ? 1 + 0.08 * Math.sin(frame / 5) : 1;
        return (
          <div key={label} style={{ position: "absolute", left: i * slot, width: slot, top: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 14 }}>
            <div
              style={{
                width: 60,
                height: 60,
                borderRadius: "50%",
                background: done ? `${colors.success}22` : active ? `${color}22` : "rgba(15,23,42,0.9)",
                border: `3px solid ${color}`,
                boxShadow: active || done ? `0 0 26px ${color}66` : "none",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transform: `scale(${pulse})`,
                color,
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              {done ? (
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke={colors.success} strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M4 12.5l5 5L20 7" />
                </svg>
              ) : waiting ? (
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 7v5l3 2" />
                </svg>
              ) : (
                i + 1
              )}
            </div>
            <span style={{ color: done || active ? colors.text : colors.muted, fontSize: 15.5, fontWeight: 600, textAlign: "center", lineHeight: 1.2, maxWidth: slot - 12 }}>
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/* ── Tilt (gentle 3D drift for framed screens) ───────────────────────────── */

export function Tilt({ children, intensity = 1, style }: { children: ReactNode; intensity?: number; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  const ry = Math.sin(frame / 95) * 2.2 * intensity;
  const rx = Math.cos(frame / 110) * 1.4 * intensity;
  return (
    <div style={{ perspective: 2200, ...style }}>
      <div style={{ transform: `rotateY(${ry}deg) rotateX(${rx}deg)`, transformStyle: "preserve-3d" }}>{children}</div>
    </div>
  );
}

/* ── Kinetic word reveal ─────────────────────────────────────────────────── */

export function Words({ text, start, stagger = 4, style }: { text: string; start: number; stagger?: number; style?: CSSProperties }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  return (
    <span style={style}>
      {text.split(" ").map((word, i) => {
        const enter = springIn(frame, fps, start + i * stagger, 170);
        return (
          <span key={i} style={{ display: "inline-block", opacity: enter, transform: `translateY(${(1 - enter) * 22}px)`, marginRight: "0.26em" }}>
            {word}
          </span>
        );
      })}
    </span>
  );
}
