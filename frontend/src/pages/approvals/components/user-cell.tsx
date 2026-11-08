import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { UserBrief } from "@/types/api";

interface UserCellProps {
  user: UserBrief | null | undefined;
  /** Shown when `user` is null (e.g. "Unassigned", "System"). */
  fallback?: string;
  compact?: boolean;
  className?: string;
}

/** Name + e-mail with an avatar, used in tables and detail cards. */
export function UserCell({ user, fallback = "—", compact = false, className }: UserCellProps) {
  if (!user) return <span className={cn("text-sm text-muted-foreground", className)}>{fallback}</span>;
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      <Avatar className={compact ? "size-6" : "size-8"}>
        <AvatarFallback className="bg-muted text-[11px] font-semibold text-muted-foreground">
          {initials(user.full_name)}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0">
        <div className="truncate text-sm font-medium text-foreground">{user.full_name}</div>
        {compact ? null : <div className="truncate text-xs text-muted-foreground">{user.email}</div>}
      </div>
    </div>
  );
}
