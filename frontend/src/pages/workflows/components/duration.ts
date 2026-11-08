import { differenceInSeconds, parseISO } from "date-fns";

import { formatDuration } from "@/lib/format";

/** Elapsed time between two ISO timestamps, or "—" when either is missing. */
export function durationBetween(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return "—";
  return formatDuration(differenceInSeconds(parseISO(end), parseISO(start)));
}
