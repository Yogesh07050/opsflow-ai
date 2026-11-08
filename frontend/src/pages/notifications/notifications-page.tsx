import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Check, CheckCheck, Loader2 } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import {
  EMAIL_STATUS_HINTS,
  kindLabel,
  kindTone,
  notificationHref,
} from "@/components/notifications/notification-utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { formatDateTime, formatRelative } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api-client";
import { notificationsApi, type NotificationsQuery } from "@/services/notifications";
import type { Notification } from "@/types/api";

const PAGE_SIZE = 20;

export function NotificationsPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const unreadOnly = params.get("unread") === "1";
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);

  const query: NotificationsQuery = { page, page_size: PAGE_SIZE, unread_only: unreadOnly || undefined };
  const notifications = useQuery({
    queryKey: queryKeys.notifications.list(query),
    queryFn: () => notificationsApi.list(query),
  });
  const unread = useQuery({ queryKey: queryKeys.notifications.unreadCount, queryFn: notificationsApi.unreadCount });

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

  const update = (next: Record<string, string | null>) => {
    const copy = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null) copy.delete(key);
      else copy.set(key, value);
    }
    setParams(copy, { replace: true });
  };

  const open = (notification: Notification) => {
    if (!notification.read_at) markRead.mutate(notification.id);
    const href = notificationHref(notification);
    if (href) void navigate(href);
  };

  const unreadCount = unread.data?.unread ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description={unreadCount > 0 ? `${unreadCount} unread.` : "You are all caught up."}
        actions={
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <Switch
                id="unread-only"
                checked={unreadOnly}
                onCheckedChange={(checked) => update({ unread: checked ? "1" : null, page: null })}
              />
              <Label htmlFor="unread-only">Unread only</Label>
            </div>
            <Button variant="outline" onClick={() => markAll.mutate()} disabled={markAll.isPending || unreadCount === 0}>
              {markAll.isPending ? (
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="size-4" aria-hidden="true" />
              )}
              Mark all read
            </Button>
          </div>
        }
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          {notifications.isPending ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-14 w-full" />
              ))}
            </div>
          ) : notifications.isError ? (
            <ErrorState error={notifications.error} onRetry={() => void notifications.refetch()} />
          ) : notifications.data.items.length === 0 ? (
            <EmptyState
              icon={Bell}
              title={unreadOnly ? "No unread notifications" : "No notifications yet"}
              description={
                unreadOnly
                  ? "Everything has been read. Switch the filter off to see older notifications."
                  : "Approvals, status changes and completed requests will show up here."
              }
            />
          ) : (
            <ul className="divide-y" aria-label="Notifications">
              {notifications.data.items.map((notification) => {
                const isUnread = !notification.read_at;
                const href = notificationHref(notification);
                return (
                  <li
                    key={notification.id}
                    className={cn("flex flex-col gap-3 py-4 sm:flex-row sm:items-start", isUnread && "bg-primary/5 -mx-6 px-6")}
                  >
                    <span
                      className={cn("mt-2 hidden size-2 shrink-0 rounded-full sm:block", isUnread ? "bg-primary" : "bg-transparent")}
                      aria-label={isUnread ? "Unread" : undefined}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge label={kindLabel(notification.kind)} tone={kindTone(notification.kind)} />
                        <span className={cn("text-sm", isUnread ? "font-semibold" : "font-medium")}>{notification.title}</span>
                      </div>
                      <p className="mt-1 text-sm text-muted-foreground">{notification.body}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span title={formatDateTime(notification.created_at)}>{formatRelative(notification.created_at)}</span>
                        <span>{EMAIL_STATUS_HINTS[notification.email_status]}</span>
                        {notification.read_at ? <span>Read {formatRelative(notification.read_at)}</span> : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {href ? (
                        <Button variant="outline" size="sm" asChild>
                          <Link
                            to={href}
                            onClick={(event) => {
                              event.preventDefault();
                              open(notification);
                            }}
                          >
                            Open
                          </Link>
                        </Button>
                      ) : null}
                      {isUnread ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => markRead.mutate(notification.id)}
                          disabled={markRead.isPending && markRead.variables === notification.id}
                          aria-label={`Mark "${notification.title}" as read`}
                        >
                          <Check className="size-4" aria-hidden="true" />
                          Mark read
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          {notifications.data ? (
            <PaginationControls
              page={notifications.data.page}
              pages={notifications.data.pages}
              total={notifications.data.total}
              pageSize={notifications.data.page_size}
              onPageChange={(next) => update({ page: String(next) })}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
