import type { Approval, ApprovalListItem, ApprovalStatus, Page, PageQuery } from "@/types/api";

import { api } from "./api-client";

export type ApprovalsQuery = PageQuery & {
  status?: ApprovalStatus;
  mine?: boolean;
  request_id?: string;
};

export const approvalsApi = {
  list: (query: ApprovalsQuery = {}) => api.get<Page<ApprovalListItem>>("/approvals", { query }),
  pendingCount: () => api.get<{ pending: number }>("/approvals/pending-count"),
  get: (id: string) => api.get<Approval>(`/approvals/${id}`),
  approve: (id: string, comment?: string) => api.post<Approval>(`/approvals/${id}/approve`, comment ? { comment } : {}),
  reject: (id: string, reason: string) => api.post<Approval>(`/approvals/${id}/reject`, { reason }),
  requestInformation: (id: string, message: string) =>
    api.post<Approval>(`/approvals/${id}/request-information`, { message }),
  comment: (id: string, comment: string) => api.post<Approval>(`/approvals/${id}/comments`, { comment }),
};
