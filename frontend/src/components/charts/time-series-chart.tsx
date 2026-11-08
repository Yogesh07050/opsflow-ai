import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip } from "./chart-tooltip";
import { toRows } from "./tooltip-rows";
import { axisTick } from "./number-format";
import { CHART_CHROME, MARK, MAX_SERIES, seriesColor, type SeriesSpec } from "./tokens";

export interface TimeSeriesPoint {
  /** ISO date (yyyy-mm-dd). */
  x: string;
  [key: string]: string | number;
}

interface TimeSeriesChartProps {
  data: TimeSeriesPoint[];
  /** In fixed slot order; at most three series share one chart. */
  series: SeriesSpec[];
  xLabel?: (iso: string) => string;
  height?: number;
}

/**
 * Multi-line trend chart: 2px lines, ≥8px end markers with a surface ring, hairline grid,
 * crosshair tooltip that lists every series at the hovered date.
 */
export function TimeSeriesChart({ data, series, xLabel, height = 240 }: TimeSeriesChartProps) {
  const visible = series.slice(0, MAX_SERIES);
  const labels = Object.fromEntries(visible.map((s) => [s.key, s.label]));
  const colors = Object.fromEntries(visible.map((s, index) => [s.key, seriesColor(s.slot ?? index)]));
  const format = xLabel ?? ((iso: string) => iso);

  return (
    <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 640, height }}>
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke={CHART_CHROME.grid} strokeWidth={1} />
        <XAxis
          dataKey="x"
          tickFormatter={format}
          tickLine={false}
          axisLine={{ stroke: CHART_CHROME.axis, strokeWidth: 1 }}
          minTickGap={24}
          tickMargin={8}
        />
        <YAxis
          allowDecimals={false}
          tickFormatter={(value: number) => axisTick(value)}
          tickLine={false}
          axisLine={false}
          width={48}
        />
        <Tooltip
          cursor={{ stroke: CHART_CHROME.axis, strokeWidth: 1 }}
          isAnimationActive={false}
          content={({ active, payload, label }) => (
            <ChartTooltip
              active={active}
              rows={toRows(payload)}
              label={typeof label === "number" || typeof label === "string" ? label : undefined}
              labels={labels}
              colors={colors}
              labelFormatter={(value) => format(String(value))}
            />
          )}
        />
        {visible.map((s, index) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={colors[s.key] ?? seriesColor(index)}
            strokeWidth={MARK.lineWidth}
            strokeLinejoin="round"
            strokeLinecap="round"
            dot={data.length <= 2 ? { r: MARK.markerRadius, strokeWidth: MARK.ringWidth, stroke: CHART_CHROME.surface } : false}
            activeDot={{ r: MARK.markerRadius + 1, strokeWidth: MARK.ringWidth, stroke: CHART_CHROME.surface }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}
