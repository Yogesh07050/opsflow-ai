/** TypeScript mirrors of the backend response/request schemas (Phase 1). */

export type Role = "OWNER" | "ADMIN" | "MANAGER" | "EMPLOYEE";
export const ROLES: readonly Role[] = ["OWNER", "ADMIN", "MANAGER", "EMPLOYEE"] as const;

export type Permission =
  | "organization:view"
  | "organization:manage"
  | "members:view"
  | "members:manage"
  | "policies:manage"
  | "requests:create"
  | "requests:view_own"
  | "requests:view_all"
  | "requests:manage"
  | "documents:view_all"
  | "approvals:decide"
  | "approvals:view_all"
  | "workflows:view"
  | "workflows:manage"
  | "expenses:view_all"
  | "purchases:view_all"
  | "vendors:view"
  | "vendors:manage"
  | "integrations:manage"
  | "analytics:view"
  | "audit:view";

export interface User {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  created_at: string;
  last_login_at: string | null;
}

export interface UserBrief {
  id: string;
  email: string;
  full_name: string;
}

export interface OrganizationBrief {
  id: string;
  name: string;
  slug: string;
}

export interface Organization extends OrganizationBrief {
  settings: Record<string, unknown>;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface Membership {
  organization: OrganizationBrief;
  role: Role;
  status: string;
  joined_at: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: "bearer";
  expires_in: number;
  refresh_token: string;
  refresh_expires_at: string;
  user: User;
  organization: OrganizationBrief | null;
  role: Role | null;
}

export interface MeResponse {
  user: User;
  organization: OrganizationBrief | null;
  role: Role | null;
  permissions: Permission[];
  organizations: Membership[];
}

export interface Page<T> {
  items: T[];
  page: number;
  page_size: number;
  total: number;
  pages: number;
}

export interface Member {
  id: string;
  user: UserBrief;
  role: Role;
  status: string;
  joined_at: string;
  invited_by: UserBrief | null;
}

export type InvitationStatus = "PENDING" | "ACCEPTED" | "REVOKED" | "EXPIRED";

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  status: InvitationStatus;
  expires_at: string;
  created_at: string;
  invited_by: UserBrief | null;
}

export interface InvitationCreated extends Invitation {
  token: string;
  accept_url: string;
}

export interface InvitationPreview {
  organization: OrganizationBrief;
  email: string;
  role: Role;
  status: InvitationStatus;
  expires_at: string;
}

export interface OrganizationSummary {
  members_total: number;
  members_by_role: Record<Role, number>;
  pending_invitations: number;
  created_at: string;
}

export interface AuditLog {
  id: string;
  organization_id: string | null;
  actor: UserBrief | null;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

/* ── Request payloads ─────────────────────────────────────────────────────── */

export interface RegisterPayload {
  email: string;
  password: string;
  full_name: string;
}

export interface LoginPayload {
  email: string;
  password: string;
  organization_id?: string;
}

export interface OrganizationCreatePayload {
  name: string;
  slug?: string;
}

export interface OrganizationUpdatePayload {
  name?: string;
  settings?: Record<string, unknown>;
}

export interface InvitePayload {
  email: string;
  role: Role;
}

/** Type alias (not interface) so it is assignable to the client's query record. */
export type PageQuery = {
  page?: number;
  page_size?: number;
};

/* ═══════════════════════════════════════════════════════════════════════════
 * Phase 2–6: operations, documents, approvals, workflows, registers,
 * notifications, integrations, analytics, policies.
 * ═══════════════════════════════════════════════════════════════════════════ */

export type RequestType = "PURCHASE" | "EXPENSE" | "VENDOR_ONBOARDING";
export const REQUEST_TYPES: readonly RequestType[] = ["PURCHASE", "EXPENSE", "VENDOR_ONBOARDING"] as const;

export type RequestStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "PROCESSING"
  | "VALIDATING"
  | "NEEDS_INFORMATION"
  | "PENDING_APPROVAL"
  | "APPROVED"
  | "REJECTED"
  | "COMPLETED"
  | "FAILED"
  | "CANCELLED";
export const REQUEST_STATUSES: readonly RequestStatus[] = [
  "DRAFT",
  "SUBMITTED",
  "PROCESSING",
  "VALIDATING",
  "NEEDS_INFORMATION",
  "PENDING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "COMPLETED",
  "FAILED",
  "CANCELLED",
] as const;

export type RequestPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";
export const REQUEST_PRIORITIES: readonly RequestPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

/** Server-computed actions the *current user* may perform on a request. */
export type RequestAction = "edit" | "submit" | "resubmit" | "cancel" | "request_information" | "retry";

export interface LineItem {
  description: string;
  quantity: string | number;
  unit_price?: string | number | null;
}

export interface PurchaseData {
  estimated_amount: string;
  currency: string;
  category: string;
  business_justification: string;
  vendor_name?: string | null;
  needed_by?: string | null;
  items?: LineItem[];
}

export interface ExpenseData {
  amount: string;
  currency: string;
  merchant: string;
  expense_date: string;
  category: string;
  tax_amount?: string | null;
  payment_method?: string | null;
  notes?: string | null;
}

export interface VendorData {
  legal_name: string;
  trading_name?: string | null;
  registration_number?: string | null;
  tax_id?: string | null;
  country: string;
  category?: string | null;
  contact_name?: string | null;
  contact_email: string;
  contact_phone?: string | null;
  address?: string | null;
  website?: string | null;
  payment_terms?: string | null;
  services_description?: string | null;
}

export type RequestData = PurchaseData | ExpenseData | VendorData;

export interface ValidationIssue {
  code: string;
  message: string;
  field: string | null;
  severity: "error" | "warning";
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
  approval_roles: Role[];
  computed: Record<string, unknown>;
  explanation: string | null;
  evaluated_at: string | null;
}

export interface AIClassification {
  request_type: RequestType;
  matches_declared_type: boolean;
  category: string | null;
  suggested_priority: RequestPriority | null;
  confidence: number;
  reasoning: string;
}

export interface AIMissingInformation {
  complete: boolean;
  missing: { field: string; reason: string }[] | string[];
  questions_for_submitter: string[];
}

export interface RequestListItem {
  id: string;
  reference: string;
  request_type: RequestType;
  status: RequestStatus;
  priority: RequestPriority;
  title: string;
  amount: string | null;
  currency: string | null;
  category: string | null;
  submitted_by: UserBrief;
  submitted_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OperationRequest extends RequestListItem {
  description: string;
  data: Record<string, unknown>;
  ai_summary: string | null;
  ai_classification: AIClassification | Record<string, unknown> | null;
  ai_missing_information: AIMissingInformation | Record<string, unknown> | null;
  validation_result: ValidationResult | null;
  information_request: string | null;
  information_requested_at: string | null;
  resubmission_count: number;
  current_execution_id: string | null;
  failure_reason: string | null;
  decided_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  allowed_actions: RequestAction[];
}

export interface TimelineEntry {
  at: string;
  kind: "audit" | "step" | "approval" | "document";
  title: string;
  detail: string | null;
  actor: UserBrief | null;
  status: string | null;
  data: Record<string, unknown> | null;
}

export interface RequestTimeline {
  request_id: string;
  entries: TimelineEntry[];
}

export interface RequestCreatePayload {
  request_type: RequestType;
  title: string;
  description?: string;
  priority?: RequestPriority;
  data: Record<string, unknown>;
  document_ids?: string[];
  submit?: boolean;
}

export interface RequestUpdatePayload {
  title?: string;
  description?: string;
  priority?: RequestPriority;
  data?: Record<string, unknown>;
  document_ids?: string[];
}

export interface ResubmitPayload extends RequestUpdatePayload {
  message?: string;
}

/* ── Documents ────────────────────────────────────────────────────────────── */

export type DocumentType =
  | "INVOICE"
  | "PURCHASE_QUOTATION"
  | "EXPENSE_RECEIPT"
  | "VENDOR_REGISTRATION"
  | "SUPPORTING"
  | "UNKNOWN";
export const DOCUMENT_TYPES: readonly DocumentType[] = [
  "INVOICE",
  "PURCHASE_QUOTATION",
  "EXPENSE_RECEIPT",
  "VENDOR_REGISTRATION",
  "SUPPORTING",
] as const;

export type ProcessingStatus = "uploaded" | "queued" | "processing" | "completed" | "failed" | "needs_review";
export type ExtractionMethod = "pymupdf" | "tesseract" | "pymupdf+tesseract" | "none";

export interface ExtractedField {
  value: string | number | null;
  confidence: number;
  evidence: string | null;
}

export interface DocumentAnalysis {
  classification?: {
    document_type: DocumentType;
    confidence: number;
    language?: string | null;
    reasoning?: string;
  };
  extraction?: {
    document_type: DocumentType;
    fields: Record<string, ExtractedField>;
    line_items: Record<string, unknown>[];
    missing_fields: string[];
    warnings: string[];
  };
  normalized?: {
    amounts?: Record<string, string>;
    dates?: Record<string, string>;
    texts?: Record<string, string>;
    currency?: string | null;
    [key: string]: unknown;
  };
  review_reasons?: string[];
  [key: string]: unknown;
}

export interface Document {
  id: string;
  request_id: string | null;
  document_type: DocumentType;
  detected_document_type: DocumentType | null;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  sha256: string;
  processing_status: ProcessingStatus;
  extraction_method: ExtractionMethod | null;
  text_char_count: number | null;
  page_count: number | null;
  processing_error: string | null;
  processing_attempts: number;
  processed_at: string | null;
  analysis: DocumentAnalysis | null;
  uploaded_by: UserBrief;
  created_at: string;
  updated_at: string;
}

export interface DocumentText {
  id: string;
  extracted_text: string | null;
  extraction_method: ExtractionMethod | null;
  text_char_count: number | null;
}

/* ── Approvals ────────────────────────────────────────────────────────────── */

export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED" | "INFO_REQUESTED" | "CANCELLED";
export type ApprovalAction = "CREATED" | "APPROVED" | "REJECTED" | "INFO_REQUESTED" | "COMMENTED" | "CANCELLED";

export interface ApprovalRequestBrief {
  id: string;
  reference: string;
  title: string;
  request_type: RequestType;
  status: RequestStatus;
  priority: RequestPriority;
  amount: string | null;
  currency: string | null;
  category: string | null;
  submitted_by: UserBrief;
  submitted_at: string | null;
}

export interface ApprovalHistoryEntry {
  id: string;
  action: ApprovalAction;
  actor: UserBrief | null;
  comment: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface ApprovalListItem {
  id: string;
  request: ApprovalRequestBrief;
  sequence: number;
  required_role: Role;
  assigned_to: UserBrief | null;
  status: ApprovalStatus;
  policy_rule: Record<string, unknown> | null;
  decided_by: UserBrief | null;
  decided_at: string | null;
  decision_reason: string | null;
  due_at: string | null;
  created_at: string;
  updated_at: string;
  can_decide: boolean;
}

export interface Approval extends ApprovalListItem {
  history: ApprovalHistoryEntry[];
}

/* ── Workflows ────────────────────────────────────────────────────────────── */

export type StepType =
  | "process_documents"
  | "ai_enrich"
  | "validate"
  | "approval"
  | "create_record"
  | "notify"
  | "finalize";
export type ExecutionStatus = "PENDING" | "RUNNING" | "WAITING" | "COMPLETED" | "FAILED" | "CANCELLED";
export type StepStatus = "PENDING" | "RUNNING" | "WAITING" | "COMPLETED" | "FAILED" | "SKIPPED";

export interface WorkflowStepDefinition {
  name: string;
  type: StepType;
  config: Record<string, unknown>;
}

export interface WorkflowDefinition {
  id: string;
  key: string;
  name: string;
  description: string;
  request_type: RequestType;
  version: number;
  is_active: boolean;
  steps: WorkflowStepDefinition[];
  created_at: string;
  updated_at: string;
}

export interface WorkflowDefinitionUpdatePayload {
  name?: string;
  description?: string;
  is_active?: boolean;
}

export interface WorkflowStep {
  id: string;
  index: number;
  name: string;
  step_type: StepType;
  status: StepStatus;
  input_ref: Record<string, unknown> | null;
  output_ref: Record<string, unknown> | null;
  error: string | null;
  retry_count: number;
  started_at: string | null;
  completed_at: string | null;
}

export interface ExecutionRequestBrief {
  id: string;
  reference: string;
  title: string;
  request_type: RequestType;
  status: RequestStatus;
}

export interface ExecutionListItem {
  id: string;
  request: ExecutionRequestBrief;
  definition: { id: string; key: string; name: string; version: number };
  status: ExecutionStatus;
  current_step_index: number;
  outcome: string | null;
  error: string | null;
  retry_count: number;
  started_at: string | null;
  finished_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface Execution extends ExecutionListItem {
  context: Record<string, unknown>;
  steps: WorkflowStep[];
}

/* ── Registers ────────────────────────────────────────────────────────────── */

export type PurchaseStatus = "APPROVED" | "ORDERED" | "RECEIVED" | "CANCELLED";

export interface PurchaseRecord {
  id: string;
  request_id: string;
  reference: string;
  title: string;
  description: string | null;
  vendor_name: string | null;
  vendor_id: string | null;
  amount: string;
  currency: string;
  category: string | null;
  line_items: Record<string, unknown>[];
  requested_by_user_id: string;
  approvals: { role: Role; name: string; user_id?: string; decided_at?: string; [key: string]: unknown }[];
  approved_at: string | null;
  status: PurchaseStatus;
  created_at: string;
  updated_at: string;
}

export type ExpenseStatus = "RECORDED" | "REIMBURSED";

export interface Expense {
  id: string;
  request_id: string;
  reference: string;
  employee_user_id: string;
  merchant: string;
  expense_date: string;
  amount: string;
  currency: string;
  tax_amount: string | null;
  category: string | null;
  payment_method: string | null;
  notes: string | null;
  receipt_document_id: string | null;
  status: ExpenseStatus;
  approved_by_user_id: string | null;
  approved_at: string | null;
  reimbursed_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ExpenseTotals = Record<string, { count: number; amount: string }>;

export type VendorStatus = "ACTIVE" | "INACTIVE";

export interface Vendor {
  id: string;
  legal_name: string;
  trading_name: string | null;
  registration_number: string | null;
  tax_id: string | null;
  country: string | null;
  category: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  address: string | null;
  website: string | null;
  payment_terms: string | null;
  status: VendorStatus;
  details: Record<string, unknown>;
  source_request_id: string | null;
  created_at: string;
  updated_at: string;
}

/* ── Notifications ────────────────────────────────────────────────────────── */

export type NotificationKind =
  | "approval_requested"
  | "request_status_changed"
  | "information_requested"
  | "request_completed"
  | "request_rejected"
  | "request_failed"
  | "expense_recorded"
  | "vendor_created"
  | "integration_test";
export type EmailStatus = "not_sent" | "queued" | "sent" | "failed" | "skipped";

export interface Notification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  request_id: string | null;
  approval_request_id: string | null;
  payload: Record<string, unknown> | null;
  read_at: string | null;
  email_status: EmailStatus;
  created_at: string;
}

/* ── Integrations ─────────────────────────────────────────────────────────── */

export type IntegrationKind = "SMTP" | "WEBHOOK";
export type DeliveryStatus = "PENDING" | "DELIVERED" | "RETRYING" | "FAILED";

export interface SMTPConfig {
  host: string;
  port: number;
  username?: string | null;
  from_email: string;
  from_name?: string | null;
  use_tls: boolean;
  use_ssl: boolean;
}

export interface WebhookConfig {
  url: string;
  events: string[];
  description?: string | null;
  accept_inbound: boolean;
}

export interface Integration {
  id: string;
  kind: IntegrationKind;
  name: string;
  is_enabled: boolean;
  config: SMTPConfig | WebhookConfig | Record<string, unknown>;
  has_secret: boolean;
  last_tested_at: string | null;
  last_test_ok: boolean | null;
  last_test_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationCreatePayload {
  kind: IntegrationKind;
  name: string;
  config: Record<string, unknown>;
  secret?: string;
  is_enabled?: boolean;
}

export interface IntegrationUpdatePayload {
  name?: string;
  config?: Record<string, unknown>;
  secret?: string;
  is_enabled?: boolean;
}

export interface IntegrationTestResult {
  ok: boolean;
  message: string;
  details: Record<string, unknown> | null;
}

export interface WebhookDelivery {
  id: string;
  integration_id: string;
  event_type: string;
  event_id: string;
  status: DeliveryStatus;
  attempts: number;
  max_attempts: number;
  last_attempt_at: string | null;
  next_attempt_at: string | null;
  response_status: number | null;
  error: string | null;
  delivered_at: string | null;
  created_at: string;
}

/* ── Analytics ────────────────────────────────────────────────────────────── */

export interface CountByKey {
  key: string;
  count: number;
  amount: string | null;
}

export interface OverviewMetrics {
  total_requests: number;
  pending_approval: number;
  completed: number;
  failed: number;
  rejected: number;
  in_progress: number;
  avg_processing_seconds: number | null;
  avg_approval_turnaround_seconds: number | null;
  approval_rate: number | null;
  total_amount_completed: string;
  by_type: CountByKey[];
  by_status: CountByKey[];
  period_start: string | null;
  period_end: string | null;
}

export interface DailyPoint {
  day: string;
  created: number;
  completed: number;
  rejected: number;
}

export interface OperationsMetrics {
  series: DailyPoint[];
  by_category: CountByKey[];
  by_priority: CountByKey[];
  top_submitters: CountByKey[];
}

export interface ApproverStat {
  user_id: string;
  name: string;
  decided: number;
  approved: number;
  rejected: number;
  avg_turnaround_seconds: number | null;
}

export interface ApprovalMetrics {
  pending: number;
  decided: number;
  approved: number;
  rejected: number;
  info_requested: number;
  avg_turnaround_seconds: number | null;
  median_turnaround_seconds: number | null;
  oldest_pending_age_seconds: number | null;
  by_approver: ApproverStat[];
  pending_by_role: CountByKey[];
}

/** Type alias (not interface) so it is assignable to the client's query record. */
export type AnalyticsQuery = {
  date_from?: string;
  date_to?: string;
  request_type?: RequestType;
};

/* ── Policies ─────────────────────────────────────────────────────────────── */

export interface ApprovalTier {
  max_amount: string | null;
  roles: Role[];
  label?: string | null;
}

export interface PurchasePolicy {
  currency: string;
  approval_tiers: ApprovalTier[];
  quotation_required_above: string | null;
  max_amount: string | null;
  allowed_categories: string[];
  quotation_variance_tolerance: string;
}

export interface ExpensePolicy {
  currency: string;
  max_amount: string;
  receipt_required_above: string;
  max_age_days: number;
  duplicate_window_days: number;
  approval_roles: Role[];
  allowed_categories: string[];
}

export interface VendorPolicy {
  required_documents: DocumentType[];
  required_fields: string[];
  approval_roles: Role[];
  categories: string[];
}

export interface OrganizationPolicies {
  purchase: PurchasePolicy;
  expense: ExpensePolicy;
  vendor: VendorPolicy;
}

/* ── AI status ────────────────────────────────────────────────────────────── */

export interface ProviderStatus {
  provider: string;
  model: string;
  base_url: string | null;
  configured: boolean;
  timeout_seconds: number;
  max_retries: number;
}
