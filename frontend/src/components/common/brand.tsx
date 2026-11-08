import { Workflow } from "lucide-react";

import { cn } from "@/lib/utils";

export function BrandMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-sm",
        className,
      )}
      aria-hidden="true"
    >
      <Workflow className="size-5" />
    </div>
  );
}

export function Brand({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark />
      {!compact ? (
        <div className="leading-tight">
          <div className="text-sm font-semibold tracking-tight text-foreground">OpsFlow AI</div>
          <div className="text-[11px] text-muted-foreground">Operations automation</div>
        </div>
      ) : null}
    </div>
  );
}
