import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Mail, Search, Trash2, UserCog, Users } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { RequirePermission } from "@/components/auth/protected-route";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { RoleBadge } from "@/components/common/role-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatDate, initials } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";
import type { Invitation, Member } from "@/types/api";

import { ChangeRoleDialog } from "./change-role-dialog";
import { InviteMemberDialog } from "./invite-member-dialog";

const PAGE_SIZE = 10;

function useDebounced<T>(value: T, delay = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const handle = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(handle);
  }, [value, delay]);
  return debounced;
}

export function MembersPage() {
  return (
    <RequirePermission permission="members:view">
      <Members />
    </RequirePermission>
  );
}

function Members() {
  const { user, hasPermission } = useAuth();
  const canManage = hasPermission("members:manage");
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebounced(search);
  const [roleTarget, setRoleTarget] = useState<Member | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<Invitation | null>(null);

  useEffect(() => setPage(1), [debouncedSearch]);

  const membersQuery = { page, page_size: PAGE_SIZE, search: debouncedSearch || undefined };
  const members = useQuery({
    queryKey: queryKeys.organization.members(membersQuery),
    queryFn: () => organizationsApi.listMembers(membersQuery),
  });

  const invitationsQuery = { page: 1, page_size: 20, status: "PENDING" as const };
  const invitations = useQuery({
    queryKey: queryKeys.organization.invitations(invitationsQuery),
    queryFn: () => organizationsApi.listInvitations(invitationsQuery),
    enabled: canManage,
  });

  const invalidateAll = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["organization", "members"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "invitations"] }),
      queryClient.invalidateQueries({ queryKey: ["organization", "summary"] }),
      queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
    ]);

  const remove = useMutation({
    mutationFn: (memberId: string) => organizationsApi.removeMember(memberId),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Member removed");
      setRemoveTarget(null);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not remove the member")),
  });

  const revoke = useMutation({
    mutationFn: (invitationId: string) => organizationsApi.revokeInvitation(invitationId),
    onSuccess: async () => {
      await invalidateAll();
      toast.success("Invitation revoked");
      setRevokeTarget(null);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not revoke the invitation")),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members"
        description="People in your organisation and the roles that define what they can do."
        actions={canManage ? <InviteMemberDialog /> : undefined}
      />

      <Card className="shadow-sm">
        <CardHeader className="gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-base">Team</CardTitle>
            <CardDescription>
              {members.data ? `${members.data.total} ${members.data.total === 1 ? "member" : "members"}` : "Loading…"}
            </CardDescription>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              aria-label="Search members"
              placeholder="Search by name or e-mail"
              className="pl-8"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {members.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : members.isError ? (
            <ErrorState error={members.error} onRetry={() => void members.refetch()} />
          ) : members.data.items.length === 0 ? (
            <EmptyState
              icon={Users}
              title={debouncedSearch ? "No members match your search" : "No members yet"}
              description={debouncedSearch ? "Try a different name or e-mail." : "Invite colleagues to get started."}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Member</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead className="hidden md:table-cell">Joined</TableHead>
                    <TableHead className="hidden lg:table-cell">Invited by</TableHead>
                    {canManage ? <TableHead className="w-12 text-right"><span className="sr-only">Actions</span></TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.data.items.map((member) => {
                    const isSelf = member.user.id === user?.id;
                    return (
                      <TableRow key={member.id}>
                        <TableCell>
                          <div className="flex items-center gap-3">
                            <Avatar className="size-8">
                              <AvatarFallback className="bg-primary/10 text-[11px] font-semibold text-primary">
                                {initials(member.user.full_name)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-sm font-medium">
                                <span className="truncate">{member.user.full_name}</span>
                                {isSelf ? <Badge variant="secondary">You</Badge> : null}
                              </div>
                              <div className="truncate text-xs text-muted-foreground">{member.user.email}</div>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <RoleBadge role={member.role} />
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                          {formatDate(member.joined_at)}
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                          {member.invited_by?.full_name ?? "—"}
                        </TableCell>
                        {canManage ? (
                          <TableCell className="text-right">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label={`Actions for ${member.user.full_name}`}>
                                  <Ellipsis className="size-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setRoleTarget(member)}>
                                  <UserCog className="size-4" aria-hidden="true" />
                                  Change role
                                </DropdownMenuItem>
                                <DropdownMenuItem variant="destructive" onSelect={() => setRemoveTarget(member)}>
                                  <Trash2 className="size-4" aria-hidden="true" />
                                  {isSelf ? "Leave organisation" : "Remove member"}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {members.data ? (
            <PaginationControls
              page={members.data.page}
              pages={members.data.pages}
              total={members.data.total}
              pageSize={members.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      {canManage ? (
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Pending invitations</CardTitle>
            <CardDescription>Links that have been issued but not accepted yet.</CardDescription>
          </CardHeader>
          <CardContent>
            {invitations.isPending ? (
              <Skeleton className="h-12 w-full" />
            ) : invitations.isError ? (
              <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />
            ) : invitations.data.items.length === 0 ? (
              <EmptyState icon={Mail} title="No pending invitations" description="Invite a member to see it listed here." />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>E-mail</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead className="hidden md:table-cell">Invited by</TableHead>
                      <TableHead className="hidden md:table-cell">Expires</TableHead>
                      <TableHead className="w-24 text-right"><span className="sr-only">Actions</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {invitations.data.items.map((invitation) => (
                      <TableRow key={invitation.id}>
                        <TableCell className="text-sm font-medium">{invitation.email}</TableCell>
                        <TableCell>
                          <RoleBadge role={invitation.role} />
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                          {invitation.invited_by?.full_name ?? "—"}
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                          {formatDate(invitation.expires_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setRevokeTarget(invitation)}>
                            Revoke
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      <ChangeRoleDialog member={roleTarget} onOpenChange={(open) => !open && setRoleTarget(null)} />

      <ConfirmDialog
        open={removeTarget !== null}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
        title={removeTarget?.user.id === user?.id ? "Leave this organisation?" : `Remove ${removeTarget?.user.full_name ?? "member"}?`}
        description="They will immediately lose access to this organisation. Their account is not deleted."
        confirmLabel={removeTarget?.user.id === user?.id ? "Leave" : "Remove"}
        destructive
        loading={remove.isPending}
        onConfirm={() => {
          if (removeTarget) remove.mutate(removeTarget.id);
        }}
      />

      <ConfirmDialog
        open={revokeTarget !== null}
        onOpenChange={(open) => !open && setRevokeTarget(null)}
        title="Revoke this invitation?"
        description={`The link sent to ${revokeTarget?.email ?? "this address"} will stop working.`}
        confirmLabel="Revoke"
        destructive
        loading={revoke.isPending}
        onConfirm={() => {
          if (revokeTarget) revoke.mutate(revokeTarget.id);
        }}
      />
    </div>
  );
}
