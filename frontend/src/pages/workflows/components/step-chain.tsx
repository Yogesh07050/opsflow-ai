import { ChevronRight } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { WorkflowStepDefinition } from "@/types/api";

import { STEP_TYPE_META, configHints } from "./step-meta";

/** Ordered chips showing a template's steps and their configuration hints. */
export function StepChain({ steps }: { steps: WorkflowStepDefinition[] }) {
  return (
    <ol className="flex flex-wrap items-center gap-y-2" aria-label="Workflow steps">
      {steps.map((step, index) => {
        const meta = STEP_TYPE_META[step.type];
        const Icon = meta.icon;
        const hints = configHints(step.config ?? {});
        return (
          <li key={`${step.name}-${index}`} className="flex items-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium">
                  <Icon className="size-3.5 text-primary" aria-hidden="true" />
                  <span>{step.name.replace(/_/g, " ")}</span>
                  {hints.length ? <span className="text-muted-foreground">· {hints.join(" · ")}</span> : null}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <div className="font-medium">{meta.label}</div>
                <div className="text-xs opacity-90">{meta.description}</div>
              </TooltipContent>
            </Tooltip>
            {index < steps.length - 1 ? (
              <ChevronRight className="mx-1 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
