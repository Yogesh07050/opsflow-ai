import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { formatRelative } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api-client";
import { notificationsApi } from "@/services/notifications";
import type { Notification } from "@/types/api";

import { EMAIL_STATUS_HINTS, kindLabel, kindTone, notificationHref } from "./notification-utils";

const PREVIEW_QUERY = { page: 1, page_size: 8 };
const UNREAD_REFRESH_MS = 30_000;

export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const unread = useQuery({
    queryKey: queryKeys.notifications.unreadCount,
    queryFn: notificationsApi.unreadCount,
    refetchInterval: UNREAD_REFRESH_MS,
  });
  const latest = useQuery({
    queryKey: queryKeys.notifications.list(PREVIEW_QUERY),
    queryFn: () => notificationsApi.list(PREVIEW_QUERY),
    enabled: open,
  });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all });

  const markRead = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: invalidate,
    onError: (error) => toast.error(errorMessage(error, "Could not update the notification")),
  });
  const markAll = useMutation({
    mutationFn: notificationsApi.markAllRead,
    onSuccess: async () => {
      await invalidate();
      toast.success("All notifications marked as read");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not mark notifications as read")),
  });

  const count = unread.data?.unread ?? 0;
  const label = count > 0 ? `Notifications, ${count} unread` : "Notifications";

  const openItem = (notification: Notification) => {
    if (!notification.read_at) markRead.mutate(notification.id);
    setOpen(false);
    const href = notificationHref(notification);
    if (href) void navigate(href);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={label}>
          <Bell className="size-5" aria-hidden="true" />
          {count > 0 ? (
            <span
              className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold tabular-nums text-primary-foreground"
              aria-hidden="true"
            >
              {count > 99 ? "99+" : count}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0 sm:w-96">
        <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <div className="text-sm font-semibold">Notifications</div>
            <div className="text-xs text-muted-foreground">{count > 0 ? `${count} unread` : "You are all caught up"}</div>
          </div>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => markAll.mutate()}
            disabled={markAll.isPending || count === 0}
            aria-label="Mark all notifications as read"
          >
            {markAll.isPending ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <CheckCheck className="size-4" aria-hidden="true" />
            )}
            Mark all read
          </Button>
        </div>

        <div className="max-h-[26rem] overflow-y-auto">
          {latest.isPending ? (
            <div className="space-y-3 p-4" aria-busy="true">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="space-y-1.5">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-full" />
                </div>
              ))}
            </div>
          ) : latest.isError ? (
            <p className="p-4 text-sm text-destructive" role="alert">
              {errorMessage(latest.error, "Could not load notifications")}
            </p>
          ) : latest.data.items.length === 0 ? (
            <p className="p-6 text-center text-sm text-muted-foreground">
              Nothing here yet. Approvals, status changes and completed requests will show up here.
            </p>
          ) : (
            <ul className="divide-y" aria-label="Latest notifications">
              {latest.data.items.map((notification) => {
                const isUnread = !notification.read_at;
                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => openItem(notification)}
                      className={cn(
                        "flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none",
                        isUnread && "bg-primary/5",
                      )}
                    >
                      <span
                        className={cn("mt-1.5 size-2 shrink-0 rounded-full", isUnread ? "bg-primary" : "bg-transparent")}
                        aria-label={isUnread ? "Unread" : undefined}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center justify-between gap-2">
                          <span className={cn("truncate text-sm", isUnread ? "font-semibold" : "font-medium")}>
                            {notification.title}
                          </span>
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {formatRelative(notification.created_at)}
                          </span>
                        </span>
                        <span className="mt-0.5 line-clamp-2 block text-xs text-muted-foreground">{notification.body}</span>
                        <span className="mt-1.5 flex items-center gap-2">
                          <StatusBadge label={kindLabel(notification.kind)} tone={kindTone(notification.kind)} className="text-[10px]" />
                          <span className="text-[11px] text-muted-foreground">
                            {EMAIL_STATUS_HINTS[notification.email_status]}
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="border-t px-4 py-2 text-center">
          <Button asChild variant="link" size="sm" className="h-auto p-0">
            <Link to="/notifications" onClick={() => setOpen(false)}>
              All notifications
            </Link>
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
