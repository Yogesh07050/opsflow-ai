import type { PurchaseStatus } from "@/types/api";

/** Mirrors the backend's `_ALLOWED_STATUS_CHANGES`; the server is the authority. */
export const NEXT_PURCHASE_STATUSES: Record<PurchaseStatus, PurchaseStatus[]> = {
  APPROVED: ["ORDERED", "CANCELLED"],
  ORDERED: ["RECEIVED", "CANCELLED"],
  RECEIVED: [],
  CANCELLED: [],
};

export const PURCHASE_ACTION_LABELS: Record<PurchaseStatus, string> = {
  APPROVED: "Mark approved",
  ORDERED: "Mark ordered",
  RECEIVED: "Mark received",
  CANCELLED: "Cancel purchase",
};
