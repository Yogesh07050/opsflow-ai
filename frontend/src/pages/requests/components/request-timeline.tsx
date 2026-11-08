import { useQuery } from "@tanstack/react-query";
import { Activity, FileText, History, UserCheck, Workflow, type LucideIcon } from "lucide-react";

import { ErrorState } from "@/components/common/error-state";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, formatRelative, humanizeEnum } from "@/lib/format";
import type { Tone } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { operationsApi } from "@/services/operations";
import type { TimelineEntry } from "@/types/api";

const ICONS: Record<TimelineEntry["kind"], LucideIcon> = {
  audit: Activity,
  step: Workflow,
  approval: UserCheck,
  document: FileText,
};

function toneFor(status: string | null): Tone {
  if (!status) return "neutral";
  const upper = status.toUpperCase();
  if (["COMPLETED", "APPROVED", "DELIVERED"].includes(upper)) return "success";
  if (["FAILED", "REJECTED", "CANCELLED"].includes(upper)) return upper === "CANCELLED" ? "muted" : "danger";
  if (["WAITING", "PENDING", "INFO_REQUESTED", "NEEDS_REVIEW"].includes(upper)) return "warning";
  if (["RUNNING", "PROCESSING"].includes(upper)) return "info";
  return "neutral";
}

function summarize(entry: TimelineEntry): string | null {
  if (entry.kind === "audit") return entry.detail; // the event type, e.g. request.submitted
  if (entry.kind === "step" && entry.detail) return entry.detail; // step error, if any
  if (entry.kind === "approval") return entry.detail;
  return entry.detail;
}

/** Audit events, workflow steps, approvals and document events in one chronological list. */
export function RequestTimeline({ requestId, refreshKey }: { requestId: string; refreshKey?: string }) {
  const timeline = useQuery({
    queryKey: [...queryKeys.requests.timeline(requestId), refreshKey ?? ""],
    queryFn: () => operationsApi.timeline(requestId),
  });

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="size-4 text-primary" aria-hidden="true" />
          Timeline
        </CardTitle>
        <CardDescription>Everything that happened to this request, oldest first.</CardDescription>
      </CardHeader>
      <CardContent>
        {timeline.isPending ? (
          <div className="space-y-3">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : timeline.isError ? (
          <ErrorState error={timeline.error} onRetry={() => void timeline.refetch()} />
        ) : timeline.data.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nothing recorded yet.</p>
        ) : (
          <ol className="relative space-y-4 border-l pl-6" aria-label="Request timeline">
            {timeline.data.entries.map((entry, index) => {
              const Icon = ICONS[entry.kind];
              const detail = summarize(entry);
              return (
                <li key={`${entry.at}-${entry.title}-${index}`} className="relative">
                  <span className="absolute -left-[31px] flex size-6 items-center justify-center rounded-full border bg-background">
                    <Icon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  </span>
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-medium">{entry.title}</span>
                    {entry.status ? <StatusBadge label={humanizeEnum(entry.status)} tone={toneFor(entry.status)} /> : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <time dateTime={entry.at} title={formatDateTime(entry.at)}>
                      {formatRelative(entry.at)}
                    </time>
                    {entry.actor ? <span>· {entry.actor.full_name}</span> : null}
                    {detail && detail !== entry.title ? <span className="font-mono">· {detail}</span> : null}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  );
}
