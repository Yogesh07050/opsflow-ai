import type { Notification, Page, PageQuery } from "@/types/api";

import { api } from "./api-client";

export type NotificationsQuery = PageQuery & { unread_only?: boolean };

export const notificationsApi = {
  list: (query: NotificationsQuery = {}) => api.get<Page<Notification>>("/notifications", { query }),
  unreadCount: () => api.get<{ unread: number }>("/notifications/unread-count"),
  markRead: (id: string) => api.post<Notification>(`/notifications/${id}/read`),
  markAllRead: () => api.post<{ unread: number }>("/notifications/read-all"),
};
