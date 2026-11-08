import type { TooltipPayloadEntry } from "recharts";

export interface TooltipRow {
  key: string;
  name: string;
  value: number;
  color?: string;
}

/** Recharts payload entries → plain rows (labels are untrusted data: rendered as text only). */
export function toRows(payload: ReadonlyArray<TooltipPayloadEntry> | undefined): TooltipRow[] {
  return (payload ?? []).map((entry) => {
    const key = String(entry.dataKey ?? entry.name ?? "");
    const value = typeof entry.value === "number" ? entry.value : Number(entry.value ?? 0);
    return { key, name: String(entry.name ?? key), value, color: entry.color };
  });
}
