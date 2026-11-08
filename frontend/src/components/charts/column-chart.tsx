import { Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip, type TooltipValueFormatter } from "./chart-tooltip";
import { toRows, type TooltipRow } from "./tooltip-rows";
import { axisTick } from "./number-format";
import { CHART_CHROME, MARK, seriesColor } from "./tokens";

export interface CategoryPoint {
  label: string;
  value: number;
  /** Extra values surfaced in the tooltip (e.g. amount). */
  extra?: Record<string, string | number>;
}

interface ColumnChartProps {
  data: CategoryPoint[];
  /** Name of the measure (tooltip row label). */
  measure: string;
  valueFormatter?: TooltipValueFormatter;
  /** Labels for the `extra` keys, in the order they should appear in the tooltip. */
  extraLabels?: Record<string, string>;
  height?: number;
}

/**
 * Single-series columns: one hue (slot 1) for every bar because the categories are nominal
 * (a value ramp would double-encode length as hue). ≤24px thick, 4px rounded cap,
 * square at the baseline, hovered bar lifts slightly.
 */
export function ColumnChart({ data, measure, valueFormatter, extraLabels = {}, height = 240 }: ColumnChartProps) {
  const color = seriesColor(0);
  const labels: Record<string, string> = { value: measure, ...extraLabels };
  return (
    <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 640, height }}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }} barCategoryGap="30%">
        <CartesianGrid vertical={false} stroke={CHART_CHROME.grid} strokeWidth={1} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={{ stroke: CHART_CHROME.axis, strokeWidth: 1 }}
          interval={0}
          tickMargin={8}
          tickFormatter={(value: string) => (value.length > 14 ? `${value.slice(0, 13)}…` : value)}
        />
        <YAxis allowDecimals={false} tickFormatter={(value: number) => axisTick(value)} tickLine={false} axisLine={false} width={48} />
        <Tooltip
          cursor={false}
          isAnimationActive={false}
          content={({ active, payload, label }) => {
            const point = payload?.[0]?.payload as CategoryPoint | undefined;
            const extraRows: TooltipRow[] = point?.extra
              ? Object.entries(point.extra).map(([key, value]) => ({ key, name: key, value: Number(value), color }))
              : [];
            return (
              <ChartTooltip
                active={active}
                rows={[...toRows(payload), ...extraRows]}
                label={typeof label === "number" || typeof label === "string" ? label : undefined}
                labels={labels}
                colors={{ value: color }}
                valueFormatter={valueFormatter}
                markShape="rect"
              />
            );
          }}
        />
        <Bar
          dataKey="value"
          name={measure}
          fill={color}
          maxBarSize={MARK.barMaxSize}
          radius={[MARK.barRadius, MARK.barRadius, 0, 0]}
          isAnimationActive={false}
          activeBar={{ fillOpacity: 0.8 }}
        >
          {data.map((point) => (
            <Cell key={point.label} fill={color} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
