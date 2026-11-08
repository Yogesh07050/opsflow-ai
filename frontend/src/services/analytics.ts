import type { AnalyticsQuery, ApprovalMetrics, OperationsMetrics, OverviewMetrics } from "@/types/api";

import { api } from "./api-client";

export const analyticsApi = {
  overview: (query: AnalyticsQuery = {}) => api.get<OverviewMetrics>("/analytics/overview", { query }),
  operations: (query: AnalyticsQuery = {}) => api.get<OperationsMetrics>("/analytics/operations", { query }),
  approvals: (query: AnalyticsQuery = {}) => api.get<ApprovalMetrics>("/analytics/approvals", { query }),
};
