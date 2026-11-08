import type {
  Execution,
  ExecutionListItem,
  ExecutionStatus,
  Page,
  PageQuery,
  WorkflowDefinition,
  WorkflowDefinitionUpdatePayload,
} from "@/types/api";

import { api } from "./api-client";

export type ExecutionsQuery = PageQuery & {
  status?: ExecutionStatus;
  request_id?: string;
};

export const workflowsApi = {
  listDefinitions: () => api.get<WorkflowDefinition[]>("/workflows"),
  getDefinition: (id: string) => api.get<WorkflowDefinition>(`/workflows/${id}`),
  updateDefinition: (id: string, payload: WorkflowDefinitionUpdatePayload) =>
    api.patch<WorkflowDefinition>(`/workflows/${id}`, payload),
  listExecutions: (query: ExecutionsQuery = {}) => api.get<Page<ExecutionListItem>>("/executions", { query }),
  getExecution: (id: string) => api.get<Execution>(`/executions/${id}`),
  retryExecution: (id: string) => api.post<Execution>(`/executions/${id}/retry`),
};
