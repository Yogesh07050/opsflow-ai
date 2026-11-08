import { Badge } from "@/components/ui/badge";
import { TONE_CLASSES, type Tone } from "@/lib/labels";
import { cn } from "@/lib/utils";

interface StatusBadgeProps {
  label: string;
  tone?: Tone;
  className?: string;
  /** Pulsing dot for in-flight states. */
  live?: boolean;
}

/** Consistent coloured pill for every domain status. */
export function StatusBadge({ label, tone = "neutral", className, live = false }: StatusBadgeProps) {
  return (
    <Badge variant="outline" className={cn("gap-1.5 font-medium", TONE_CLASSES[tone], className)}>
      {live ? <span className="size-1.5 animate-pulse rounded-full bg-current" aria-hidden="true" /> : null}
      {label}
    </Badge>
  );
}
