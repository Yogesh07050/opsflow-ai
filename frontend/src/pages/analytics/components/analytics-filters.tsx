import { CalendarDays, Check } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { REQUEST_TYPE_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { REQUEST_TYPES, type RequestType } from "@/types/api";

import { RANGE_PRESETS, describeRange, type AnalyticsFilters as Filters } from "./use-analytics-filters";

const ALL_TYPES = "all";

interface AnalyticsFiltersProps {
  filters: Filters;
  onChange: (patch: Partial<Filters>) => void;
}

/**
 * One filter row above everything it scopes. Date range first (presets as rows, custom range
 * behind a hairline in the footer), then the request-type dimension filter.
 */
export function AnalyticsFilters({ filters, onChange }: AnalyticsFiltersProps) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(filters.dateFrom);
  const [to, setTo] = useState(filters.dateTo);

  const applyCustom = () => {
    if (!from && !to) return;
    onChange({ range: "custom", dateFrom: from, dateTo: to });
    setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Analytics filters">
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (next) {
            setFrom(filters.dateFrom);
            setTo(filters.dateTo);
          }
        }}
      >
        <PopoverTrigger asChild>
          <Button variant="outline" className="gap-2" aria-label={`Date range: ${describeRange(filters)}`}>
            <CalendarDays className="size-4 text-muted-foreground" aria-hidden="true" />
            {describeRange(filters)}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-0">
          <ul className="p-1" aria-label="Date range presets">
            {RANGE_PRESETS.map((preset) => {
              const selected = filters.range === preset.value;
              return (
                <li key={preset.value}>
                  <button
                    type="button"
                    className={cn(
                      "flex w-full items-center justify-between rounded-sm px-3 py-2 text-left text-sm hover:bg-accent/60",
                      selected && "font-medium",
                    )}
                    aria-pressed={selected}
                    onClick={() => {
                      onChange({ range: preset.value, dateFrom: "", dateTo: "" });
                      setOpen(false);
                    }}
                  >
                    {preset.label}
                    {selected ? <Check className="size-4 stroke-[2.5]" aria-hidden="true" /> : null}
                  </button>
                </li>
              );
            })}
          </ul>
          <form
            className="space-y-3 border-t p-3"
            onSubmit={(event) => {
              event.preventDefault();
              applyCustom();
            }}
          >
            <div className="text-xs font-medium text-muted-foreground">Custom range</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label htmlFor="analytics-date-from" className="text-xs">
                  From
                </Label>
                <Input id="analytics-date-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="analytics-date-to" className="text-xs">
                  To
                </Label>
                <Input id="analytics-date-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
              </div>
            </div>
            <Button type="submit" size="sm" className="w-full" disabled={!from && !to}>
              Apply range
            </Button>
          </form>
        </PopoverContent>
      </Popover>

      <Select
        value={filters.requestType || ALL_TYPES}
        onValueChange={(value) => onChange({ requestType: value === ALL_TYPES ? "" : (value as RequestType) })}
      >
        <SelectTrigger className="w-52" aria-label="Filter by request type">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_TYPES}>All request types</SelectItem>
          {REQUEST_TYPES.map((type) => (
            <SelectItem key={type} value={type}>
              {REQUEST_TYPE_LABELS[type]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
