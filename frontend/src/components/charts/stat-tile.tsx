import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface StatTileProps {
  /** Sentence case, no trailing colon. */
  label: string;
  /** Already formatted (auto-compact) value. */
  value: ReactNode;
  /** Secondary line under the value (period, share, next step…). */
  hint?: ReactNode;
  icon?: LucideIcon;
  loading?: boolean;
  /** Makes the whole tile a link. */
  to?: string;
  className?: string;
}

/**
 * Stat tile: label · value · hint. The number is the chart, so no plot is drawn.
 * Proportional figures on purpose (tabular-nums is for columns, not headlines).
 */
export function StatTile({ label, value, hint, icon: Icon, loading = false, to, className }: StatTileProps) {
  const body = (
    <CardContent className="flex h-full items-start gap-4 pt-6">
      {Icon ? (
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-5" aria-hidden="true" />
        </div>
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="text-sm text-muted-foreground">{label}</div>
        {loading ? (
          <Skeleton className="mt-1.5 h-7 w-24" data-testid="stat-skeleton" />
        ) : (
          <div className="mt-0.5 truncate text-2xl font-semibold tracking-tight text-foreground">{value}</div>
        )}
        {hint && !loading ? <div className="mt-1 text-xs text-muted-foreground">{hint}</div> : null}
      </div>
    </CardContent>
  );

  if (to) {
    return (
      <Card className={cn("shadow-sm transition-colors hover:bg-accent/40", className)}>
        <Link to={to} className="block h-full rounded-xl focus-visible:outline-2 focus-visible:outline-ring" aria-label={label}>
          {body}
        </Link>
      </Card>
    );
  }
  return <Card className={cn("shadow-sm", className)}>{body}</Card>;
}
