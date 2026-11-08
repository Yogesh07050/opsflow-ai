import type { AnalyticsQuery } from "@/types/api";
import type { ApprovalsQuery } from "@/services/approvals";
import type { AuditQuery } from "@/services/audit";
import type { DocumentsQuery } from "@/services/documents";
import type { DeliveriesQuery, IntegrationsQuery } from "@/services/integrations";
import type { NotificationsQuery } from "@/services/notifications";
import type { RequestsQuery } from "@/services/operations";
import type { InvitationsQuery, MembersQuery } from "@/services/organizations";
import type { ExpensesQuery, PurchasesQuery, VendorsQuery } from "@/services/registers";
import type { ExecutionsQuery } from "@/services/workflows";

/** Centralised TanStack Query keys so invalidation stays consistent. */
export const queryKeys = {
  me: ["me"] as const,
  organization: {
    current: ["organization", "current"] as const,
    summary: ["organization", "summary"] as const,
    members: (query: MembersQuery) => ["organization", "members", query] as const,
    invitations: (query: InvitationsQuery) => ["organization", "invitations", query] as const,
    invitationPreview: (token: string) => ["invitation-preview", token] as const,
    policies: ["organization", "policies"] as const,
  },
  audit: (query: AuditQuery) => ["audit-logs", query] as const,

  requests: {
    all: ["requests"] as const,
    list: (query: RequestsQuery) => ["requests", "list", query] as const,
    detail: (id: string) => ["requests", "detail", id] as const,
    timeline: (id: string) => ["requests", "timeline", id] as const,
  },
  documents: {
    all: ["documents"] as const,
    list: (query: DocumentsQuery) => ["documents", "list", query] as const,
    detail: (id: string) => ["documents", "detail", id] as const,
    text: (id: string) => ["documents", "text", id] as const,
  },
  approvals: {
    all: ["approvals"] as const,
    list: (query: ApprovalsQuery) => ["approvals", "list", query] as const,
    detail: (id: string) => ["approvals", "detail", id] as const,
    pendingCount: ["approvals", "pending-count"] as const,
  },
  workflows: {
    definitions: ["workflows", "definitions"] as const,
    definition: (id: string) => ["workflows", "definition", id] as const,
    executions: (query: ExecutionsQuery) => ["workflows", "executions", query] as const,
    execution: (id: string) => ["workflows", "execution", id] as const,
  },
  purchases: {
    all: ["purchases"] as const,
    list: (query: PurchasesQuery) => ["purchases", "list", query] as const,
    detail: (id: string) => ["purchases", "detail", id] as const,
  },
  expenses: {
    all: ["expenses"] as const,
    list: (query: ExpensesQuery) => ["expenses", "list", query] as const,
    totals: ["expenses", "totals"] as const,
    detail: (id: string) => ["expenses", "detail", id] as const,
  },
  vendors: {
    all: ["vendors"] as const,
    list: (query: VendorsQuery) => ["vendors", "list", query] as const,
    detail: (id: string) => ["vendors", "detail", id] as const,
  },
  notifications: {
    all: ["notifications"] as const,
    list: (query: NotificationsQuery) => ["notifications", "list", query] as const,
    unreadCount: ["notifications", "unread-count"] as const,
  },
  integrations: {
    all: ["integrations"] as const,
    list: (query: IntegrationsQuery) => ["integrations", "list", query] as const,
    detail: (id: string) => ["integrations", "detail", id] as const,
    events: ["integrations", "events"] as const,
    deliveries: (query: DeliveriesQuery) => ["integrations", "deliveries", query] as const,
    aiStatus: ["ai", "status"] as const,
  },
  analytics: {
    overview: (query: AnalyticsQuery) => ["analytics", "overview", query] as const,
    operations: (query: AnalyticsQuery) => ["analytics", "operations", query] as const,
    approvals: (query: AnalyticsQuery) => ["analytics", "approvals", query] as const,
  },
};
