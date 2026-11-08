/**
 * Factories for Phase 2–6 entities. Every factory returns a complete, realistic object and
 * accepts overrides, so tests only spell out what matters to them.
 */
import type {
  Approval,
  ApprovalListItem,
  ApprovalMetrics,
  Document,
  Execution,
  ExecutionListItem,
  Expense,
  Integration,
  Notification,
  OperationRequest,
  OperationsMetrics,
  OrganizationPolicies,
  OverviewMetrics,
  Page,
  PurchaseRecord,
  RequestListItem,
  UserBrief,
  Vendor,
  WebhookDelivery,
  WorkflowDefinition,
} from "@/types/api";

export const employeeBrief: UserBrief = {
  id: "55555555-5555-4555-8555-555555555555",
  email: "employee@example.com",
  full_name: "Ethan Employee",
};

export const managerBrief: UserBrief = {
  id: "66666666-6666-4666-8666-666666666666",
  email: "manager@example.com",
  full_name: "Maya Manager",
};

export function page<T>(items: T[], overrides: Partial<Page<T>> = {}): Page<T> {
  return { items, page: 1, page_size: 20, total: items.length, pages: 1, ...overrides };
}

export function requestListItem(overrides: Partial<RequestListItem> = {}): RequestListItem {
  return {
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    reference: "PR-0001",
    request_type: "PURCHASE",
    status: "PENDING_APPROVAL",
    priority: "NORMAL",
    title: "Office chairs for the design team",
    amount: "450.00",
    currency: "USD",
    category: "Hardware",
    submitted_by: employeeBrief,
    submitted_at: "2026-11-07T09:05:00Z",
    created_at: "2026-11-07T09:00:00Z",
    updated_at: "2026-11-07T09:06:00Z",
    ...overrides,
  };
}

export function operationRequest(overrides: Partial<OperationRequest> = {}): OperationRequest {
  return {
    ...requestListItem(),
    description: "Three ergonomic chairs to replace the failing ones.",
    data: {
      estimated_amount: "450.00",
      currency: "USD",
      category: "Hardware",
      business_justification: "Replacement equipment for the design team, current units are failing.",
      vendor_name: "Nimbus Tech Ltd",
      items: [{ description: "Office chair", quantity: 3, unit_price: "150.00" }],
    },
    ai_summary: "Replacement of three failing office chairs for the design team from Nimbus Tech.",
    ai_classification: {
      request_type: "PURCHASE",
      matches_declared_type: true,
      category: "Hardware",
      suggested_priority: "NORMAL",
      confidence: 0.92,
      reasoning: "The description matches a standard hardware purchase.",
    },
    ai_missing_information: { complete: true, missing: [], questions_for_submitter: [] },
    validation_result: {
      valid: true,
      issues: [],
      approval_roles: ["MANAGER"],
      computed: { amount: "450.00", currency: "USD", approval_tier: "Up to 500" },
      explanation: null,
      evaluated_at: "2026-11-07T09:05:30Z",
    },
    information_request: null,
    information_requested_at: null,
    resubmission_count: 0,
    current_execution_id: "eeeeeeee-0000-4000-8000-000000000001",
    failure_reason: null,
    decided_at: null,
    completed_at: null,
    cancelled_at: null,
    allowed_actions: ["cancel"],
    ...overrides,
  };
}

export function document(overrides: Partial<Document> = {}): Document {
  return {
    id: "dddddddd-0000-4000-8000-000000000001",
    request_id: "aaaaaaaa-0000-4000-8000-000000000001",
    document_type: "PURCHASE_QUOTATION",
    detected_document_type: "PURCHASE_QUOTATION",
    original_filename: "quotation.pdf",
    content_type: "application/pdf",
    size_bytes: 48_213,
    sha256: "f".repeat(64),
    processing_status: "completed",
    extraction_method: "pymupdf",
    text_char_count: 812,
    page_count: 1,
    processing_error: null,
    processing_attempts: 1,
    processed_at: "2026-11-07T09:01:00Z",
    analysis: {
      classification: { document_type: "PURCHASE_QUOTATION", confidence: 0.95, language: "en", reasoning: "Header says QUOTATION" },
      extraction: {
        document_type: "PURCHASE_QUOTATION",
        fields: {
          vendor_name: { value: "Nimbus Tech Ltd", confidence: 0.9, evidence: "Vendor: Nimbus Tech Ltd" },
          total_amount: { value: "7200.00", confidence: 0.9, evidence: "Total 7,200.00 USD" },
          currency: { value: "USD", confidence: 0.9, evidence: null },
          quote_date: { value: "2026-11-04", confidence: 0.9, evidence: null },
        },
        line_items: [],
        missing_fields: [],
        warnings: [],
      },
      normalized: {
        amounts: { total_amount: "7200.00" },
        dates: { quote_date: "2026-11-04" },
        texts: { vendor_name: "Nimbus Tech Ltd" },
        currency: "USD",
      },
      review_reasons: [],
    },
    uploaded_by: employeeBrief,
    created_at: "2026-11-07T09:00:30Z",
    updated_at: "2026-11-07T09:01:00Z",
    ...overrides,
  };
}

export function approvalListItem(overrides: Partial<ApprovalListItem> = {}): ApprovalListItem {
  const request = requestListItem();
  return {
    id: "bbbbbbbb-0000-4000-8000-000000000001",
    request: {
      id: request.id,
      reference: request.reference,
      title: request.title,
      request_type: request.request_type,
      status: request.status,
      priority: request.priority,
      amount: request.amount,
      currency: request.currency,
      category: request.category,
      submitted_by: request.submitted_by,
      submitted_at: request.submitted_at,
    },
    sequence: 1,
    required_role: "MANAGER",
    assigned_to: managerBrief,
    status: "PENDING",
    policy_rule: { tier: "Up to 500", max_amount: "500" },
    decided_by: null,
    decided_at: null,
    decision_reason: null,
    due_at: null,
    created_at: "2026-11-07T09:05:30Z",
    updated_at: "2026-11-07T09:05:30Z",
    can_decide: true,
    ...overrides,
  };
}

export function approval(overrides: Partial<Approval> = {}): Approval {
  return {
    ...approvalListItem(),
    history: [
      {
        id: "cccccccc-0000-4000-8000-000000000001",
        action: "CREATED",
        actor: null,
        comment: null,
        details: { required_role: "MANAGER" },
        created_at: "2026-11-07T09:05:30Z",
      },
    ],
    ...overrides,
  };
}

export function workflowDefinition(overrides: Partial<WorkflowDefinition> = {}): WorkflowDefinition {
  return {
    id: "ffffffff-0000-4000-8000-000000000001",
    key: "purchase-standard",
    name: "Purchase request",
    description: "Documents → AI enrichment → policy validation → approvals → purchase record.",
    request_type: "PURCHASE",
    version: 1,
    is_active: true,
    steps: [
      { name: "process_documents", type: "process_documents", config: {} },
      { name: "ai_enrich", type: "ai_enrich", config: {} },
      { name: "validate", type: "validate", config: { explain_with_ai: true } },
      { name: "approval", type: "approval", config: {} },
      { name: "create_purchase_record", type: "create_record", config: { record: "purchase" } },
      { name: "notify", type: "notify", config: { recipients: ["submitter"] } },
      { name: "finalize", type: "finalize", config: {} },
    ],
    created_at: "2026-11-01T10:00:00Z",
    updated_at: "2026-11-01T10:00:00Z",
    ...overrides,
  };
}

export function executionListItem(overrides: Partial<ExecutionListItem> = {}): ExecutionListItem {
  return {
    id: "eeeeeeee-0000-4000-8000-000000000001",
    request: { id: "aaaaaaaa-0000-4000-8000-000000000001", reference: "PR-0001", title: "Office chairs for the design team", request_type: "PURCHASE", status: "PENDING_APPROVAL" },
    definition: { id: "ffffffff-0000-4000-8000-000000000001", key: "purchase-standard", name: "Purchase request", version: 1 },
    status: "WAITING",
    current_step_index: 3,
    outcome: null,
    error: null,
    retry_count: 0,
    started_at: "2026-11-07T09:05:00Z",
    finished_at: null,
    created_at: "2026-11-07T09:05:00Z",
    updated_at: "2026-11-07T09:05:30Z",
    ...overrides,
  };
}

export function execution(overrides: Partial<Execution> = {}): Execution {
  const names: [string, Execution["steps"][number]["step_type"]][] = [
    ["process_documents", "process_documents"],
    ["ai_enrich", "ai_enrich"],
    ["validate", "validate"],
    ["approval", "approval"],
    ["create_purchase_record", "create_record"],
    ["notify", "notify"],
    ["finalize", "finalize"],
  ];
  return {
    ...executionListItem(),
    context: { approval_roles: ["MANAGER"] },
    steps: names.map(([name, step_type], index) => ({
      id: `99999999-0000-4000-8000-00000000000${index}`,
      index,
      name,
      step_type,
      status: index < 3 ? "COMPLETED" : index === 3 ? "WAITING" : "PENDING",
      input_ref: null,
      output_ref: index < 3 ? { ok: true } : null,
      error: null,
      retry_count: 0,
      started_at: index <= 3 ? "2026-11-07T09:05:00Z" : null,
      completed_at: index < 3 ? "2026-11-07T09:05:10Z" : null,
    })),
    ...overrides,
  };
}

export function purchaseRecord(overrides: Partial<PurchaseRecord> = {}): PurchaseRecord {
  return {
    id: "10101010-0000-4000-8000-000000000001",
    request_id: "aaaaaaaa-0000-4000-8000-000000000001",
    reference: "PO-0001",
    title: "Office chairs for the design team",
    description: "Three ergonomic chairs.",
    vendor_name: "Nimbus Tech Ltd",
    vendor_id: null,
    amount: "450.00",
    currency: "USD",
    category: "Hardware",
    line_items: [{ description: "Office chair", quantity: 3, unit_price: "150.00" }],
    requested_by_user_id: employeeBrief.id,
    approvals: [{ role: "MANAGER", name: "Maya Manager", user_id: managerBrief.id, decided_at: "2026-11-07T10:00:00Z" }],
    approved_at: "2026-11-07T10:00:00Z",
    status: "APPROVED",
    created_at: "2026-11-07T10:00:01Z",
    updated_at: "2026-11-07T10:00:01Z",
    ...overrides,
  };
}

export function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: "20202020-0000-4000-8000-000000000001",
    request_id: "aaaaaaaa-0000-4000-8000-000000000002",
    reference: "EX-0001",
    employee_user_id: employeeBrief.id,
    merchant: "Hartley Bistro",
    expense_date: "2026-11-03",
    amount: "184.00",
    currency: "USD",
    tax_amount: null,
    category: "Meals & entertainment",
    payment_method: "Corporate card",
    notes: null,
    receipt_document_id: "dddddddd-0000-4000-8000-000000000002",
    status: "RECORDED",
    approved_by_user_id: managerBrief.id,
    approved_at: "2026-11-07T10:30:00Z",
    reimbursed_at: null,
    created_at: "2026-11-07T10:30:01Z",
    updated_at: "2026-11-07T10:30:01Z",
    ...overrides,
  };
}

export function vendor(overrides: Partial<Vendor> = {}): Vendor {
  return {
    id: "30303030-0000-4000-8000-000000000001",
    legal_name: "Nimbus Logistics GmbH",
    trading_name: "Nimbus",
    registration_number: "HRB-884412",
    tax_id: null,
    country: "DE",
    category: "Logistics",
    contact_name: "Lena Vogt",
    contact_email: "ops@nimbus-logistics.example.com",
    contact_phone: null,
    address: null,
    website: null,
    payment_terms: "Net 30",
    status: "ACTIVE",
    details: {},
    source_request_id: "aaaaaaaa-0000-4000-8000-000000000003",
    created_at: "2026-11-07T11:00:00Z",
    updated_at: "2026-11-07T11:00:00Z",
    ...overrides,
  };
}

export function notification(overrides: Partial<Notification> = {}): Notification {
  return {
    id: "40404040-0000-4000-8000-000000000001",
    kind: "approval_requested",
    title: "Approval needed: PR-0001",
    body: "Ethan Employee submitted “Office chairs for the design team” (450.00 USD).",
    request_id: "aaaaaaaa-0000-4000-8000-000000000001",
    approval_request_id: "bbbbbbbb-0000-4000-8000-000000000001",
    payload: null,
    read_at: null,
    email_status: "sent",
    created_at: "2026-11-07T09:05:31Z",
    ...overrides,
  };
}

export function integration(overrides: Partial<Integration> = {}): Integration {
  return {
    id: "50505050-0000-4000-8000-000000000001",
    kind: "WEBHOOK",
    name: "Partner ERP",
    is_enabled: true,
    config: {
      url: "https://partner.example.com/hooks/opsflow",
      events: ["request.submitted", "request.completed"],
      description: null,
      accept_inbound: true,
    },
    has_secret: true,
    last_tested_at: "2026-11-07T08:00:00Z",
    last_test_ok: true,
    last_test_message: "HTTP 200",
    created_at: "2026-11-06T08:00:00Z",
    updated_at: "2026-11-07T08:00:00Z",
    ...overrides,
  };
}

export function webhookDelivery(overrides: Partial<WebhookDelivery> = {}): WebhookDelivery {
  return {
    id: "60606060-0000-4000-8000-000000000001",
    integration_id: "50505050-0000-4000-8000-000000000001",
    event_type: "request.submitted",
    event_id: "request.submitted:abc123",
    status: "DELIVERED",
    attempts: 1,
    max_attempts: 5,
    last_attempt_at: "2026-11-07T09:05:02Z",
    next_attempt_at: null,
    response_status: 200,
    error: null,
    delivered_at: "2026-11-07T09:05:02Z",
    created_at: "2026-11-07T09:05:01Z",
    ...overrides,
  };
}

export function overviewMetrics(overrides: Partial<OverviewMetrics> = {}): OverviewMetrics {
  return {
    total_requests: 42,
    pending_approval: 5,
    completed: 28,
    failed: 1,
    rejected: 4,
    in_progress: 4,
    avg_processing_seconds: 5400,
    avg_approval_turnaround_seconds: 3600,
    approval_rate: 0.875,
    total_amount_completed: "18450.00",
    by_type: [
      { key: "PURCHASE", count: 20, amount: "15200.00" },
      { key: "EXPENSE", count: 15, amount: "3250.00" },
      { key: "VENDOR_ONBOARDING", count: 7, amount: null },
    ],
    by_status: [
      { key: "COMPLETED", count: 28, amount: null },
      { key: "PENDING_APPROVAL", count: 5, amount: null },
      { key: "REJECTED", count: 4, amount: null },
    ],
    period_start: null,
    period_end: null,
    ...overrides,
  };
}

export function operationsMetrics(overrides: Partial<OperationsMetrics> = {}): OperationsMetrics {
  return {
    series: [
      { day: "2026-11-03", created: 4, completed: 2, rejected: 0 },
      { day: "2026-11-04", created: 6, completed: 4, rejected: 1 },
      { day: "2026-11-05", created: 3, completed: 3, rejected: 0 },
    ],
    by_category: [
      { key: "Hardware", count: 12, amount: "9800.00" },
      { key: "Travel", count: 8, amount: "2100.00" },
    ],
    by_priority: [
      { key: "NORMAL", count: 30, amount: null },
      { key: "HIGH", count: 9, amount: null },
      { key: "URGENT", count: 3, amount: null },
    ],
    top_submitters: [
      { key: "Ethan Employee", count: 18, amount: null },
      { key: "Maya Manager", count: 6, amount: null },
    ],
    ...overrides,
  };
}

export function approvalMetrics(overrides: Partial<ApprovalMetrics> = {}): ApprovalMetrics {
  return {
    pending: 5,
    decided: 32,
    approved: 28,
    rejected: 4,
    info_requested: 2,
    avg_turnaround_seconds: 3600,
    median_turnaround_seconds: 2700,
    oldest_pending_age_seconds: 86400,
    by_approver: [
      { user_id: managerBrief.id, name: "Maya Manager", decided: 24, approved: 21, rejected: 3, avg_turnaround_seconds: 3000 },
      { user_id: "77777777-7777-4777-8777-777777777777", name: "Olivia Owner", decided: 8, approved: 7, rejected: 1, avg_turnaround_seconds: 5400 },
    ],
    pending_by_role: [
      { key: "MANAGER", count: 4, amount: null },
      { key: "OWNER", count: 1, amount: null },
    ],
    ...overrides,
  };
}

export function organizationPolicies(overrides: Partial<OrganizationPolicies> = {}): OrganizationPolicies {
  return {
    purchase: {
      currency: "USD",
      approval_tiers: [
        { max_amount: "500", roles: ["MANAGER"], label: "Up to 500" },
        { max_amount: "5000", roles: ["MANAGER"], label: "501 - 5,000" },
        { max_amount: null, roles: ["MANAGER", "OWNER"], label: "Above 5,000" },
      ],
      quotation_required_above: "1000",
      max_amount: null,
      allowed_categories: ["Hardware", "Software & licences", "Office supplies", "Services", "Travel", "Marketing", "Other"],
      quotation_variance_tolerance: "0.10",
    },
    expense: {
      currency: "USD",
      max_amount: "1000",
      receipt_required_above: "25",
      max_age_days: 90,
      duplicate_window_days: 90,
      approval_roles: ["MANAGER"],
      allowed_categories: ["Meals & entertainment", "Travel", "Accommodation", "Transport", "Office supplies", "Software", "Other"],
    },
    vendor: {
      required_documents: ["VENDOR_REGISTRATION"],
      required_fields: ["legal_name", "country", "contact_email"],
      approval_roles: ["MANAGER"],
      categories: ["Supplier", "Contractor", "Logistics", "Software", "Consulting", "Other"],
    },
    ...overrides,
  };
}
