import { cn } from "@/lib/utils";

export interface LegendItem {
  key: string;
  label: string;
  color: string;
}

interface ChartLegendProps {
  items: LegendItem[];
  /** Mirrors the mark: a short line for line charts, a small rect for bars/areas. */
  shape?: "line" | "rect";
  className?: string;
}

/**
 * Always present for two or more series (identity must never be colour-alone);
 * a single series needs no legend — the chart title already names it.
 */
export function ChartLegend({ items, shape = "line", className }: ChartLegendProps) {
  if (items.length < 2) return null;
  return (
    <ul className={cn("mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)} aria-label="Legend">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={shape === "line" ? "h-0.5 w-4 rounded-full" : "size-2.5 rounded-[2px]"}
            style={{ backgroundColor: item.color }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}
