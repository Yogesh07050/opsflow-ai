import type {
  DeliveryStatus,
  Integration,
  IntegrationCreatePayload,
  IntegrationKind,
  IntegrationTestResult,
  IntegrationUpdatePayload,
  Page,
  PageQuery,
  ProviderStatus,
  WebhookDelivery,
} from "@/types/api";

import { api } from "./api-client";

export type IntegrationsQuery = PageQuery & { kind?: IntegrationKind };
export type DeliveriesQuery = PageQuery & { integration_id?: string; status?: DeliveryStatus };

export const integrationsApi = {
  events: () => api.get<string[]>("/integrations/events"),
  list: (query: IntegrationsQuery = {}) => api.get<Page<Integration>>("/integrations", { query }),
  get: (id: string) => api.get<Integration>(`/integrations/${id}`),
  create: (payload: IntegrationCreatePayload) => api.post<Integration>("/integrations", payload),
  update: (id: string, payload: IntegrationUpdatePayload) => api.patch<Integration>(`/integrations/${id}`, payload),
  delete: (id: string) => api.delete(`/integrations/${id}`),
  test: (id: string) => api.post<IntegrationTestResult>(`/integrations/${id}/test`),
  deliveries: (query: DeliveriesQuery = {}) => api.get<Page<WebhookDelivery>>("/integrations/deliveries", { query }),
  redeliver: (deliveryId: string) => api.post<WebhookDelivery>(`/integrations/deliveries/${deliveryId}/redeliver`),
};

export const aiApi = {
  status: () => api.get<ProviderStatus>("/ai/status"),
};
