import { ChevronDown } from "lucide-react";

import { StatusBadge } from "@/components/common/status-badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import { STEP_STATUS_TONES } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { WorkflowStep } from "@/types/api";

import { durationBetween } from "./duration";
import { STEP_TYPE_META } from "./step-meta";

function JsonBlock({ label, value }: { label: string; value: Record<string, unknown> | null }) {
  if (!value || Object.keys(value).length === 0) return null;
  return (
    <Collapsible>
      <CollapsibleTrigger className="group flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
        <ChevronDown className="size-3.5 transition-transform group-data-[state=open]:rotate-180" aria-hidden="true" />
        {label}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <pre className="mt-2 max-h-72 overflow-auto rounded-md bg-muted/60 p-3 font-mono text-[11px] leading-relaxed">
          {JSON.stringify(value, null, 2)}
        </pre>
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Vertical, step-by-step view of one execution. */
export function StepList({ steps, currentIndex }: { steps: WorkflowStep[]; currentIndex: number }) {
  const ordered = [...steps].sort((a, b) => a.index - b.index);
  return (
    <ol className="relative space-y-4 border-l pl-6" aria-label="Execution steps">
      {ordered.map((step) => {
        const meta = STEP_TYPE_META[step.step_type];
        const Icon = meta.icon;
        const active = step.index === currentIndex && (step.status === "RUNNING" || step.status === "WAITING");
        return (
          <li key={step.id} className="relative" data-testid="execution-step">
            <span
              className={cn(
                "absolute -left-[2.05rem] flex size-7 items-center justify-center rounded-full ring-4 ring-background",
                step.status === "COMPLETED" && "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
                step.status === "FAILED" && "bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
                (step.status === "RUNNING" || step.status === "WAITING") && "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200",
                (step.status === "PENDING" || step.status === "SKIPPED") && "bg-muted text-muted-foreground",
              )}
              aria-hidden="true"
            >
              <Icon className="size-3.5" />
            </span>
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    <span className="text-muted-foreground">{step.index + 1}.</span> {step.name.replace(/_/g, " ")}
                  </div>
                  <div className="text-xs text-muted-foreground">{meta.label}</div>
                </div>
                <StatusBadge label={humanizeEnum(step.status)} tone={STEP_STATUS_TONES[step.status]} live={active} />
              </div>
              <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs text-muted-foreground sm:grid-cols-3">
                <div>
                  <dt className="inline">Started: </dt>
                  <dd className="inline text-foreground">{formatDateTime(step.started_at)}</dd>
                </div>
                <div>
                  <dt className="inline">Completed: </dt>
                  <dd className="inline text-foreground">{formatDateTime(step.completed_at)}</dd>
                </div>
                <div>
                  <dt className="inline">Duration: </dt>
                  <dd className="inline text-foreground">{durationBetween(step.started_at, step.completed_at)}</dd>
                </div>
                {step.retry_count > 0 ? (
                  <div>
                    <dt className="inline">Retries: </dt>
                    <dd className="inline text-foreground">{step.retry_count}</dd>
                  </div>
                ) : null}
              </dl>
              {step.error ? (
                <p className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 font-mono text-xs text-destructive">
                  {step.error}
                </p>
              ) : null}
              <div className="mt-3 flex flex-col gap-2">
                <JsonBlock label="Input" value={step.input_ref} />
                <JsonBlock label="Output" value={step.output_ref} />
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
