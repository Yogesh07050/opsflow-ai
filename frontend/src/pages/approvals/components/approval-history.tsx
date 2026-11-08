import { Ban, CircleCheck, CircleHelp, CircleX, MessageSquare, PlusCircle, type LucideIcon } from "lucide-react";

import { EmptyState } from "@/components/common/empty-state";
import { formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { ApprovalAction, ApprovalHistoryEntry } from "@/types/api";

const ACTION_META: Record<ApprovalAction, { label: string; icon: LucideIcon; className: string }> = {
  CREATED: { label: "Approval created", icon: PlusCircle, className: "bg-muted text-muted-foreground" },
  APPROVED: { label: "Approved", icon: CircleCheck, className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" },
  REJECTED: { label: "Rejected", icon: CircleX, className: "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300" },
  INFO_REQUESTED: { label: "Information requested", icon: CircleHelp, className: "bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300" },
  COMMENTED: { label: "Comment", icon: MessageSquare, className: "bg-accent text-accent-foreground" },
  CANCELLED: { label: "Cancelled", icon: Ban, className: "bg-muted text-muted-foreground" },
};

function detailsSummary(details: Record<string, unknown> | null): string | null {
  if (!details) return null;
  const parts = Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== "object")
    .map(([key, value]) => `${key.replace(/_/g, " ")}: ${String(value)}`);
  return parts.length ? parts.join(" · ") : null;
}

/** Append-only history of one approval, oldest first. */
export function ApprovalHistory({ history }: { history: ApprovalHistoryEntry[] }) {
  if (history.length === 0) {
    return <EmptyState title="No history yet" description="Decisions and comments will appear here." />;
  }
  return (
    <ol className="relative space-y-5 border-l pl-6" aria-label="Approval history">
      {history.map((entry) => {
        const meta = ACTION_META[entry.action];
        const Icon = meta.icon;
        const summary = detailsSummary(entry.details);
        return (
          <li key={entry.id} className="relative">
            <span
              className={cn(
                "absolute -left-[2.05rem] flex size-7 items-center justify-center rounded-full ring-4 ring-background",
                meta.className,
              )}
              aria-hidden="true"
            >
              <Icon className="size-3.5" />
            </span>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <div className="text-sm">
                <span className="font-medium">{entry.actor?.full_name ?? "System"}</span>{" "}
                <span className="text-muted-foreground">· {meta.label}</span>
              </div>
              <time
                dateTime={entry.created_at}
                title={formatDateTime(entry.created_at)}
                className="text-xs text-muted-foreground"
              >
                {formatRelative(entry.created_at)}
              </time>
            </div>
            {entry.comment ? (
              <p className="mt-1.5 whitespace-pre-wrap rounded-md bg-muted/60 px-3 py-2 text-sm">{entry.comment}</p>
            ) : null}
            {summary ? <p className="mt-1 text-xs text-muted-foreground">{summary}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
