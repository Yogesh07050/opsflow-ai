import { loadFont } from "@remotion/google-fonts/Inter";

const inter = loadFont("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] });

export const fonts = {
  sans: `${inter.fontFamily}, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`,
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
};

/** OpsFlow palette: navy canvas, indigo accent — the dark counterpart of the app's light theme. */
export const colors = {
  bg: "#070B18",
  glowA: "rgba(99, 102, 241, 0.42)",
  glowB: "rgba(139, 92, 246, 0.30)",
  glowC: "rgba(56, 189, 248, 0.14)",
  text: "#F8FAFC",
  textSoft: "#CBD5E1",
  muted: "#8B95AD",
  accent: "#818CF8",
  accentStrong: "#6366F1",
  accentDeep: "#4F46E5",
  chip: "rgba(13, 18, 38, 0.88)",
  chipBorder: "rgba(148, 163, 184, 0.16)",
  card: "rgba(255, 255, 255, 0.035)",
  cardBorder: "rgba(255, 255, 255, 0.09)",
  cardActive: "rgba(99, 102, 241, 0.14)",
  cardActiveBorder: "rgba(129, 140, 248, 0.55)",
  danger: "#F87171",
  success: "#34D399",
  warning: "#FBBF24",
  white: "#FFFFFF",
};

export const VIDEO = { width: 1920, height: 1080, fps: 30 } as const;

export const brand = {
  name: "OpsFlow AI",
  tagline: "Operations automation that keeps people in charge.",
  url: "opsflow.app/dashboard",
};
