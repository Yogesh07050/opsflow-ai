import type { Tone } from "@/lib/labels";
import type { EmailStatus, Notification, NotificationKind } from "@/types/api";

/** Where a notification leads when clicked. */
export function notificationHref(notification: Notification): string | null {
  if (notification.approval_request_id) return `/approvals/${notification.approval_request_id}`;
  if (notification.request_id) return `/requests/${notification.request_id}`;
  return null;
}

export const NOTIFICATION_KIND_LABELS: Record<NotificationKind, string> = {
  approval_requested: "Approval needed",
  request_status_changed: "Status changed",
  information_requested: "Information requested",
  request_completed: "Completed",
  request_rejected: "Rejected",
  request_failed: "Failed",
  expense_recorded: "Expense recorded",
  vendor_created: "Vendor created",
  integration_test: "Integration test",
};

export const NOTIFICATION_KIND_TONES: Record<NotificationKind, Tone> = {
  approval_requested: "warning",
  request_status_changed: "info",
  information_requested: "warning",
  request_completed: "success",
  request_rejected: "danger",
  request_failed: "danger",
  expense_recorded: "success",
  vendor_created: "success",
  integration_test: "neutral",
};

export const EMAIL_STATUS_HINTS: Record<EmailStatus, string> = {
  not_sent: "In-app only",
  queued: "E-mail queued",
  sent: "E-mail sent",
  failed: "E-mail failed",
  skipped: "No e-mail relay configured",
};

export function kindLabel(kind: string): string {
  return (NOTIFICATION_KIND_LABELS as Record<string, string>)[kind] ?? kind.replace(/_/g, " ");
}

export function kindTone(kind: string): Tone {
  return (NOTIFICATION_KIND_TONES as Record<string, Tone>)[kind] ?? "neutral";
}
