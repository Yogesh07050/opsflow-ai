import { Badge } from "@/components/ui/badge";
import { ROLE_LABELS } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Role } from "@/types/api";

const ROLE_STYLES: Record<Role, string> = {
  OWNER: "border-transparent bg-primary/10 text-primary",
  ADMIN: "border-transparent bg-violet-100 text-violet-700",
  MANAGER: "border-transparent bg-sky-100 text-sky-700",
  EMPLOYEE: "border-border bg-muted text-muted-foreground",
};

export function RoleBadge({ role, className }: { role: Role; className?: string }) {
  return (
    <Badge variant="outline" className={cn("font-medium", ROLE_STYLES[role], className)}>
      {ROLE_LABELS[role]}
    </Badge>
  );
}
