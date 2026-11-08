/**
 * Chart colour roles. Marks reference CSS custom properties (defined in charts.css) so the
 * same component renders correctly on the light and the dark surface.
 *
 * Categorical hues are assigned in FIXED slot order (slot 1 → first series, …), never cycled;
 * a single-series chart always uses slot 1.
 */
import "./charts.css";

export const SERIES_SLOTS = ["var(--viz-series-1)", "var(--viz-series-2)", "var(--viz-series-3)"] as const;

/** Maximum number of categorical series a chart may carry; beyond this fold into "Other". */
export const MAX_SERIES = SERIES_SLOTS.length;

export const CHART_CHROME = {
  grid: "var(--viz-grid)",
  axis: "var(--viz-axis)",
  muted: "var(--viz-muted)",
  surface: "var(--viz-surface)",
} as const;

export const MARK = {
  /** Bars never fill the band; the leftover is air. */
  barMaxSize: 24,
  /** 4px rounded data-end, square at the baseline. */
  barRadius: 4,
  lineWidth: 2,
  /** Marker radius (≥ 8px diameter) with a 2px surface ring. */
  markerRadius: 4,
  ringWidth: 2,
} as const;

export interface SeriesSpec<K extends string = string> {
  key: K;
  label: string;
  /** 0-based slot; defaults to the index in the series array. */
  slot?: number;
}

export function seriesColor(index: number): string {
  const slot = Math.min(index, SERIES_SLOTS.length - 1);
  return SERIES_SLOTS[slot] ?? SERIES_SLOTS[0];
}
