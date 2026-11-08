import type {
  Invitation,
  InvitationCreated,
  InvitationPreview,
  InvitationStatus,
  InvitePayload,
  Member,
  Membership,
  Organization,
  OrganizationCreatePayload,
  OrganizationSummary,
  OrganizationUpdatePayload,
  Page,
  PageQuery,
  Role,
} from "@/types/api";

import { api } from "./api-client";

export type MembersQuery = PageQuery & {
  search?: string;
};

export type InvitationsQuery = PageQuery & {
  status?: InvitationStatus;
};

export const organizationsApi = {
  create: (payload: OrganizationCreatePayload) => api.post<Organization>("/organizations", payload),
  listMine: () => api.get<Membership[]>("/organizations"),
  current: () => api.get<Organization>("/organizations/current"),
  update: (payload: OrganizationUpdatePayload) => api.patch<Organization>("/organizations/current", payload),
  summary: () => api.get<OrganizationSummary>("/organizations/current/summary"),

  listMembers: (query: MembersQuery = {}) => api.get<Page<Member>>("/organizations/members", { query }),
  invite: (payload: InvitePayload) => api.post<InvitationCreated>("/organizations/members", payload),
  changeRole: (memberId: string, role: Role) => api.patch<Member>(`/organizations/members/${memberId}`, { role }),
  removeMember: (memberId: string) => api.delete(`/organizations/members/${memberId}`),

  listInvitations: (query: InvitationsQuery = {}) =>
    api.get<Page<Invitation>>("/organizations/invitations", { query }),
  revokeInvitation: (invitationId: string) => api.delete(`/organizations/invitations/${invitationId}`),
  previewInvitation: (token: string) =>
    api.get<InvitationPreview>(`/organizations/invitations/${encodeURIComponent(token)}/preview`, {
      auth: false,
      retryOn401: false,
    }),
  acceptInvitation: (token: string) => api.post<Membership>("/organizations/invitations/accept", { token }),
};
