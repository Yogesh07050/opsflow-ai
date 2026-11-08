/**
 * Display labels and badge styling for the domain enums. Kept in one place so every
 * screen renders a status the same way.
 */
import type {
  ApprovalStatus,
  DeliveryStatus,
  DocumentType,
  ExecutionStatus,
  ExpenseStatus,
  ProcessingStatus,
  PurchaseStatus,
  RequestPriority,
  RequestStatus,
  RequestType,
  StepStatus,
  VendorStatus,
} from "@/types/api";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "muted";

/** Tailwind classes per tone; apply to a `Badge variant="outline"`. */
export const TONE_CLASSES: Record<Tone, string> = {
  neutral: "border-border bg-muted/60 text-foreground",
  info: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950/60 dark:text-sky-200",
  success:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200",
  warning:
    "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-200",
  danger: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200",
  muted: "border-border bg-transparent text-muted-foreground",
};

export const REQUEST_TYPE_LABELS: Record<RequestType, string> = {
  PURCHASE: "Purchase request",
  EXPENSE: "Expense claim",
  VENDOR_ONBOARDING: "Vendor onboarding",
};

export const REQUEST_TYPE_SHORT: Record<RequestType, string> = {
  PURCHASE: "Purchase",
  EXPENSE: "Expense",
  VENDOR_ONBOARDING: "Vendor",
};

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
  DRAFT: "Draft",
  SUBMITTED: "Submitted",
  PROCESSING: "Processing",
  VALIDATING: "Validating",
  NEEDS_INFORMATION: "Needs information",
  PENDING_APPROVAL: "Pending approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  COMPLETED: "Completed",
  FAILED: "Failed",
  CANCELLED: "Cancelled",
};

export const REQUEST_STATUS_TONES: Record<RequestStatus, Tone> = {
  DRAFT: "muted",
  SUBMITTED: "info",
  PROCESSING: "info",
  VALIDATING: "info",
  NEEDS_INFORMATION: "warning",
  PENDING_APPROVAL: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  COMPLETED: "success",
  FAILED: "danger",
  CANCELLED: "muted",
};

export const PRIORITY_LABELS: Record<RequestPriority, string> = {
  LOW: "Low",
  NORMAL: "Normal",
  HIGH: "High",
  URGENT: "Urgent",
};

export const PRIORITY_TONES: Record<RequestPriority, Tone> = {
  LOW: "muted",
  NORMAL: "neutral",
  HIGH: "warning",
  URGENT: "danger",
};

export const APPROVAL_STATUS_LABELS: Record<ApprovalStatus, string> = {
  PENDING: "Pending",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  INFO_REQUESTED: "Information requested",
  CANCELLED: "Cancelled",
};

export const APPROVAL_STATUS_TONES: Record<ApprovalStatus, Tone> = {
  PENDING: "warning",
  APPROVED: "success",
  REJECTED: "danger",
  INFO_REQUESTED: "info",
  CANCELLED: "muted",
};

export const EXECUTION_STATUS_TONES: Record<ExecutionStatus, Tone> = {
  PENDING: "muted",
  RUNNING: "info",
  WAITING: "warning",
  COMPLETED: "success",
  FAILED: "danger",
  CANCELLED: "muted",
};

export const STEP_STATUS_TONES: Record<StepStatus, Tone> = {
  PENDING: "muted",
  RUNNING: "info",
  WAITING: "warning",
  COMPLETED: "success",
  FAILED: "danger",
  SKIPPED: "muted",
};

export const DOCUMENT_TYPE_LABELS: Record<DocumentType, string> = {
  INVOICE: "Invoice",
  PURCHASE_QUOTATION: "Quotation",
  EXPENSE_RECEIPT: "Receipt",
  VENDOR_REGISTRATION: "Vendor registration",
  SUPPORTING: "Supporting document",
  UNKNOWN: "Unknown",
};

export const PROCESSING_STATUS_LABELS: Record<ProcessingStatus, string> = {
  uploaded: "Uploaded",
  queued: "Queued",
  processing: "Processing",
  completed: "Processed",
  failed: "Failed",
  needs_review: "Needs review",
};

export const PROCESSING_STATUS_TONES: Record<ProcessingStatus, Tone> = {
  uploaded: "muted",
  queued: "info",
  processing: "info",
  completed: "success",
  failed: "danger",
  needs_review: "warning",
};

export const PURCHASE_STATUS_TONES: Record<PurchaseStatus, Tone> = {
  APPROVED: "success",
  ORDERED: "info",
  RECEIVED: "success",
  CANCELLED: "muted",
};

export const EXPENSE_STATUS_TONES: Record<ExpenseStatus, Tone> = {
  RECORDED: "info",
  REIMBURSED: "success",
};

export const VENDOR_STATUS_TONES: Record<VendorStatus, Tone> = {
  ACTIVE: "success",
  INACTIVE: "muted",
};

export const DELIVERY_STATUS_TONES: Record<DeliveryStatus, Tone> = {
  PENDING: "muted",
  DELIVERED: "success",
  RETRYING: "warning",
  FAILED: "danger",
};

/** Which document types make sense to attach to each request type (first = default). */
export const SUGGESTED_DOCUMENT_TYPES: Record<RequestType, DocumentType[]> = {
  PURCHASE: ["PURCHASE_QUOTATION", "INVOICE", "SUPPORTING"],
  EXPENSE: ["EXPENSE_RECEIPT", "INVOICE", "SUPPORTING"],
  VENDOR_ONBOARDING: ["VENDOR_REGISTRATION", "SUPPORTING"],
};
