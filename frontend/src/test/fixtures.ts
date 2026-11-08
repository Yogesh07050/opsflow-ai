import { http, HttpResponse, type HttpHandler } from "msw";

import { API_BASE_URL } from "@/services/api-client";
import type {
  Invitation,
  InvitationCreated,
  Member,
  MeResponse,
  OrganizationBrief,
  Permission,
  TokenResponse,
  User,
} from "@/types/api";

export const ownerUser: User = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "owner@example.com",
  full_name: "Olivia Owner",
  is_active: true,
  created_at: "2026-11-01T10:00:00Z",
  last_login_at: "2026-11-07T09:00:00Z",
};

export const acmeOrg: OrganizationBrief = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Acme Corp",
  slug: "acme-corp",
};

export const OWNER_PERMISSIONS: Permission[] = [
  "organization:view",
  "organization:manage",
  "members:view",
  "members:manage",
  "policies:manage",
  "requests:create",
  "requests:view_own",
  "requests:view_all",
  "requests:manage",
  "documents:view_all",
  "approvals:decide",
  "approvals:view_all",
  "workflows:view",
  "workflows:manage",
  "expenses:view_all",
  "purchases:view_all",
  "vendors:view",
  "vendors:manage",
  "integrations:manage",
  "analytics:view",
  "audit:view",
];

export function meResponse(overrides: Partial<MeResponse> = {}): MeResponse {
  return {
    user: ownerUser,
    organization: acmeOrg,
    role: "OWNER",
    permissions: OWNER_PERMISSIONS,
    organizations: [{ organization: acmeOrg, role: "OWNER", status: "ACTIVE", joined_at: "2026-11-01T10:00:00Z" }],
    ...overrides,
  };
}

export function tokenResponse(overrides: Partial<TokenResponse> = {}): TokenResponse {
  return {
    access_token: "access-token",
    token_type: "bearer",
    expires_in: 900,
    refresh_token: "refresh-token",
    refresh_expires_at: "2026-11-21T10:00:00Z",
    user: ownerUser,
    organization: acmeOrg,
    role: "OWNER",
    ...overrides,
  };
}

export const sampleMember: Member = {
  id: "33333333-3333-4333-8333-333333333333",
  user: { id: ownerUser.id, email: ownerUser.email, full_name: ownerUser.full_name },
  role: "OWNER",
  status: "ACTIVE",
  joined_at: "2026-11-01T10:00:00Z",
  invited_by: null,
};

export const sampleInvitation: Invitation = {
  id: "44444444-4444-4444-8444-444444444444",
  email: "newhire@example.com",
  role: "EMPLOYEE",
  status: "PENDING",
  expires_at: "2026-11-14T10:00:00Z",
  created_at: "2026-11-07T10:00:00Z",
  invited_by: { id: ownerUser.id, email: ownerUser.email, full_name: ownerUser.full_name },
};

export const sampleInvitationCreated: InvitationCreated = {
  ...sampleInvitation,
  token: "tok_abcdefghijklmnopqrstuvwxyz0123456789",
  accept_url: "http://localhost:8088/invitations/tok_abcdefghijklmnopqrstuvwxyz0123456789",
};

/** Backend error envelope. */
export function errorResponse(status: number, code: string, message: string, details: unknown = null) {
  return HttpResponse.json({ error: { code, message, details }, request_id: "test-request" }, { status });
}

/** Handlers that make the app boot into an authenticated session. */
export function authenticatedHandlers(me: MeResponse = meResponse()): HttpHandler[] {
  return [
    http.post(`${API_BASE_URL}/auth/refresh`, () =>
      HttpResponse.json(tokenResponse({ user: me.user, organization: me.organization, role: me.role })),
    ),
    http.get(`${API_BASE_URL}/auth/me`, () => HttpResponse.json(me)),
  ];
}

/** Handlers for a visitor with no session cookie. */
export function anonymousHandlers(): HttpHandler[] {
  return [
    http.post(`${API_BASE_URL}/auth/refresh`, () =>
      errorResponse(401, "refresh_missing", "Refresh token missing"),
    ),
  ];
}
