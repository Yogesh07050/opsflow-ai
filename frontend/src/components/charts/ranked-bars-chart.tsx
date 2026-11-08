import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartTooltip, type TooltipValueFormatter } from "./chart-tooltip";
import { toRows } from "./tooltip-rows";
import type { CategoryPoint } from "./column-chart";
import { axisTick } from "./number-format";
import { CHART_CHROME, MARK, seriesColor } from "./tokens";

interface RankedBarsChartProps {
  /** Rendered in the order given; callers sort largest-first for a ranking. */
  data: CategoryPoint[];
  measure: string;
  valueFormatter?: TooltipValueFormatter;
  /** Width reserved for category labels. */
  labelWidth?: number;
  height?: number;
}

/**
 * Horizontal ranked bars, one hue, on a single baseline: the honest form for comparing
 * parts of a whole (never a pie). 4px rounded data-end, square at the baseline.
 */
export function RankedBarsChart({ data, measure, valueFormatter, labelWidth = 132, height = 240 }: RankedBarsChartProps) {
  const color = seriesColor(0);
  return (
    <ResponsiveContainer width="100%" height={height} initialDimension={{ width: 640, height }}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, bottom: 0, left: 0 }} barCategoryGap="30%">
        <CartesianGrid horizontal={false} stroke={CHART_CHROME.grid} strokeWidth={1} />
        <XAxis
          type="number"
          allowDecimals={false}
          tickFormatter={(value: number) => axisTick(value)}
          tickLine={false}
          axisLine={{ stroke: CHART_CHROME.axis, strokeWidth: 1 }}
          tickMargin={6}
        />
        <YAxis
          type="category"
          dataKey="label"
          width={labelWidth}
          tickLine={false}
          axisLine={false}
          interval={0}
          tickFormatter={(value: string) => (value.length > 18 ? `${value.slice(0, 17)}…` : value)}
        />
        <Tooltip
          cursor={false}
          isAnimationActive={false}
          content={({ active, payload, label }) => (
            <ChartTooltip
              active={active}
              rows={toRows(payload)}
              label={typeof label === "number" || typeof label === "string" ? label : undefined}
              labels={{ value: measure }}
              colors={{ value: color }}
              valueFormatter={valueFormatter}
              markShape="rect"
            />
          )}
        />
        <Bar
          dataKey="value"
          name={measure}
          fill={color}
          maxBarSize={MARK.barMaxSize}
          radius={[0, MARK.barRadius, MARK.barRadius, 0]}
          isAnimationActive={false}
          activeBar={{ fillOpacity: 0.8 }}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
