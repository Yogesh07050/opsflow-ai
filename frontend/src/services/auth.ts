import type { LoginPayload, MeResponse, RegisterPayload, TokenResponse } from "@/types/api";

import { api } from "./api-client";

export const authApi = {
  register: (payload: RegisterPayload) =>
    api.post<TokenResponse>("/auth/register", payload, { auth: false, retryOn401: false }),

  login: (payload: LoginPayload) =>
    api.post<TokenResponse>("/auth/login", payload, { auth: false, retryOn401: false }),

  /** Uses the HttpOnly refresh cookie; never retried to avoid loops. */
  refresh: () => api.post<TokenResponse>("/auth/refresh", undefined, { auth: false, retryOn401: false }),

  logout: () => api.post<void>("/auth/logout", undefined, { retryOn401: false }),

  me: () => api.get<MeResponse>("/auth/me"),

  switchOrganization: (organizationId: string) =>
    api.post<TokenResponse>("/auth/switch-organization", { organization_id: organizationId }),
};
