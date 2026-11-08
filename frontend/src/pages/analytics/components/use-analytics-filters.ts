import { format, subDays } from "date-fns";
import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

import type { AnalyticsQuery, RequestType } from "@/types/api";
import { REQUEST_TYPES } from "@/types/api";

export type RangePreset = "7" | "30" | "90" | "all" | "custom";

export const RANGE_PRESETS: { value: RangePreset; label: string }[] = [
  { value: "7", label: "Last 7 days" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
  { value: "all", label: "All time" },
];

export interface AnalyticsFilters {
  range: RangePreset;
  dateFrom: string;
  dateTo: string;
  requestType: RequestType | "";
}

const ISO = "yyyy-MM-dd";

export function presetDateFrom(preset: RangePreset, today = new Date()): string | undefined {
  if (preset === "7" || preset === "30" || preset === "90") return format(subDays(today, Number(preset)), ISO);
  return undefined;
}

function isRequestType(value: string | null): value is RequestType {
  return value !== null && (REQUEST_TYPES as readonly string[]).includes(value);
}

function isPreset(value: string | null): value is RangePreset {
  return value === "7" || value === "30" || value === "90" || value === "all" || value === "custom";
}

/** Filters live in the URL so a view can be shared; everything below the filter row uses them. */
export function useAnalyticsFilters(defaultRange: RangePreset = "30") {
  const [params, setParams] = useSearchParams();

  const filters = useMemo<AnalyticsFilters>(() => {
    const rangeParam = params.get("range");
    const dateFrom = params.get("date_from") ?? "";
    const dateTo = params.get("date_to") ?? "";
    const range: RangePreset = isPreset(rangeParam) ? rangeParam : dateFrom || dateTo ? "custom" : defaultRange;
    const type = params.get("request_type");
    return { range, dateFrom, dateTo, requestType: isRequestType(type) ? type : "" };
  }, [params, defaultRange]);

  const query = useMemo<AnalyticsQuery>(() => {
    const result: AnalyticsQuery = {};
    if (filters.range === "custom") {
      if (filters.dateFrom) result.date_from = filters.dateFrom;
      if (filters.dateTo) result.date_to = filters.dateTo;
    } else {
      const from = presetDateFrom(filters.range);
      if (from) result.date_from = from;
    }
    if (filters.requestType) result.request_type = filters.requestType;
    return result;
  }, [filters]);

  const update = useCallback(
    (patch: Partial<AnalyticsFilters>) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          const merged = { ...filters, ...patch };
          next.set("range", merged.range);
          if (merged.range === "custom") {
            if (merged.dateFrom) next.set("date_from", merged.dateFrom);
            else next.delete("date_from");
            if (merged.dateTo) next.set("date_to", merged.dateTo);
            else next.delete("date_to");
          } else {
            next.delete("date_from");
            next.delete("date_to");
          }
          if (merged.requestType) next.set("request_type", merged.requestType);
          else next.delete("request_type");
          return next;
        },
        { replace: true },
      );
    },
    [filters, setParams],
  );

  return { filters, query, update };
}

export function describeRange(filters: AnalyticsFilters): string {
  if (filters.range === "custom") {
    if (filters.dateFrom && filters.dateTo) return `${filters.dateFrom} – ${filters.dateTo}`;
    if (filters.dateFrom) return `From ${filters.dateFrom}`;
    if (filters.dateTo) return `Until ${filters.dateTo}`;
    return "Custom range";
  }
  return RANGE_PRESETS.find((preset) => preset.value === filters.range)?.label ?? "All time";
}
