import type { AuditLog, Page, PageQuery } from "@/types/api";

import { api } from "./api-client";

export type AuditQuery = PageQuery & {
  event_type?: string;
  entity_type?: string;
  entity_id?: string;
  actor_user_id?: string;
};

export const auditApi = {
  list: (query: AuditQuery = {}) => api.get<Page<AuditLog>>("/audit-logs", { query }),
};
