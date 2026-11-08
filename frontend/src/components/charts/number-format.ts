/** Axis ticks: full figures under 10,000, compact (10K / 1.2M) above. One style per axis. */
export function axisTick(value: number, compactFrom = 10_000): string {
  if (!Number.isFinite(value)) return "";
  if (Math.abs(value) >= compactFrom) {
    return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
}

/** Stat-tile values auto-compact: 1,284 / 12.9K / 4.2M. */
export function compactNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (Math.abs(value) < 10_000) return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(value);
  return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value);
}

/** Currency for tiles and tooltips: $4.2M above a million, $18,450 otherwise. */
export function compactMoney(amount: string | number | null | undefined, currency = "USD"): string {
  if (amount === null || amount === undefined || amount === "") return "—";
  const value = typeof amount === "number" ? amount : Number(amount);
  if (Number.isNaN(value)) return String(amount);
  const options: Intl.NumberFormatOptions =
    Math.abs(value) >= 1_000_000
      ? { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }
      : { style: "currency", currency, maximumFractionDigits: value % 1 === 0 ? 0 : 2 };
  try {
    return new Intl.NumberFormat("en-US", options).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function fullNumber(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}
