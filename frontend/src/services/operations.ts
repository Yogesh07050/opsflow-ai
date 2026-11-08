import type {
  OperationRequest,
  OrganizationPolicies,
  Page,
  PageQuery,
  RequestCreatePayload,
  RequestListItem,
  RequestPriority,
  RequestStatus,
  RequestTimeline,
  RequestType,
  RequestUpdatePayload,
  ResubmitPayload,
} from "@/types/api";

import { api } from "./api-client";

export type RequestsQuery = PageQuery & {
  request_type?: RequestType;
  status?: RequestStatus;
  priority?: RequestPriority;
  search?: string;
  created_from?: string;
  created_to?: string;
  mine?: boolean;
};

export const operationsApi = {
  list: (query: RequestsQuery = {}) => api.get<Page<RequestListItem>>("/operations", { query }),
  get: (id: string) => api.get<OperationRequest>(`/operations/${id}`),
  create: (payload: RequestCreatePayload) => api.post<OperationRequest>("/operations", payload),
  update: (id: string, payload: RequestUpdatePayload) => api.patch<OperationRequest>(`/operations/${id}`, payload),
  submit: (id: string) => api.post<OperationRequest>(`/operations/${id}/submit`),
  resubmit: (id: string, payload: ResubmitPayload = {}) =>
    api.post<OperationRequest>(`/operations/${id}/resubmit`, payload),
  cancel: (id: string, reason?: string) =>
    api.post<OperationRequest>(`/operations/${id}/cancel`, reason ? { reason } : {}),
  requestInformation: (id: string, message: string) =>
    api.post<OperationRequest>(`/operations/${id}/request-information`, { message }),
  timeline: (id: string) => api.get<RequestTimeline>(`/operations/${id}/timeline`),
};

export const policiesApi = {
  get: () => api.get<OrganizationPolicies>("/organizations/current/policies"),
  update: (payload: OrganizationPolicies) => api.put<OrganizationPolicies>("/organizations/current/policies", payload),
};
