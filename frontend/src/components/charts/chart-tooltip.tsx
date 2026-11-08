import type { TooltipRow } from "./tooltip-rows";

export type TooltipValueFormatter = (value: number, seriesKey: string) => string;

export interface ChartTooltipProps {
  active?: boolean;
  rows: TooltipRow[];
  label?: string | number;
  /** Series key → human label (falls back to the key). */
  labels?: Record<string, string>;
  /** Series key → mark colour (CSS value). */
  colors?: Record<string, string>;
  /** Formats the category / x value shown as the tooltip heading. */
  labelFormatter?: (label: string | number) => string;
  valueFormatter?: TooltipValueFormatter;
  /** Line keys for line charts, swatches for bars/areas. */
  markShape?: "line" | "rect";
}

/**
 * One tooltip, every series at the hovered X. Values lead (strong), series names follow;
 * each row is keyed with a short stroke of its series colour, never with coloured text.
 */
export function ChartTooltip({
  active,
  rows,
  label,
  labels = {},
  colors = {},
  labelFormatter,
  valueFormatter,
  markShape = "line",
}: ChartTooltipProps) {
  if (!active || rows.length === 0) return null;
  const heading = label === undefined ? null : labelFormatter ? labelFormatter(label) : String(label);
  return (
    <div
      role="status"
      className="min-w-[9rem] rounded-md border bg-popover px-3 py-2 text-popover-foreground shadow-md"
    >
      {heading ? <div className="mb-1.5 text-xs font-medium text-muted-foreground">{heading}</div> : null}
      <ul className="space-y-1">
        {rows.map((row) => {
          const key = row.key;
          const numeric = row.value;
          const color = colors[key] ?? row.color ?? "currentColor";
          return (
            <li key={key} className="flex items-center justify-between gap-4 text-sm">
              <span className="flex items-center gap-2 text-muted-foreground">
                <span
                  aria-hidden="true"
                  className={markShape === "line" ? "h-0.5 w-3 rounded-full" : "size-2.5 rounded-[2px]"}
                  style={{ backgroundColor: color }}
                />
                {labels[key] ?? row.name}
              </span>
              <span className="font-semibold tabular-nums text-foreground">
                {valueFormatter ? valueFormatter(numeric, key) : new Intl.NumberFormat("en-US").format(numeric)}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
