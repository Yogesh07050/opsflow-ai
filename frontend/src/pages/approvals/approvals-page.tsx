import { useQuery } from "@tanstack/react-query";
import { Inbox } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { RoleBadge } from "@/components/common/role-badge";
import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime, formatMoney, formatRelative } from "@/lib/format";
import { APPROVAL_STATUS_LABELS, APPROVAL_STATUS_TONES, REQUEST_TYPE_SHORT } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { approvalsApi, type ApprovalsQuery } from "@/services/approvals";
import type { ApprovalStatus } from "@/types/api";

import { UserCell } from "./components/user-cell";

const PAGE_SIZE = 20;
const ALL = "ALL";
const STATUSES: readonly ApprovalStatus[] = ["PENDING", "APPROVED", "REJECTED", "INFO_REQUESTED", "CANCELLED"];

function isStatus(value: string | null): value is ApprovalStatus {
  return value !== null && (STATUSES as readonly string[]).includes(value);
}

/** Approval inbox: pending work for approvers, history for everyone who may see it. */
export function ApprovalsPage() {
  const { hasPermission } = useAuth();
  const canDecide = hasPermission("approvals:decide");
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();

  // `status` drives both the tabs and the fine-grained filter: absent → PENDING, "ALL" → no filter.
  const statusParam = params.get("status") ?? "PENDING";
  const tab = statusParam === "PENDING" ? "pending" : "all";
  const status: ApprovalStatus | undefined = isStatus(statusParam) ? statusParam : undefined;
  const mine = params.get("mine") === "true";
  const requestId = params.get("request_id") ?? undefined;
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) next.delete(key);
      else next.set(key, value);
    }
    if (!("page" in changes)) next.delete("page");
    setParams(next);
  };

  const query: ApprovalsQuery = { page, page_size: PAGE_SIZE, status, mine: mine || undefined, request_id: requestId };
  const approvals = useQuery({ queryKey: queryKeys.approvals.list(query), queryFn: () => approvalsApi.list(query) });
  const pendingCount = useQuery({
    queryKey: queryKeys.approvals.pendingCount,
    queryFn: approvalsApi.pendingCount,
    enabled: canDecide,
    refetchInterval: 30_000,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals"
        description={
          canDecide
            ? "Requests waiting for a human decision. Policy rules decide who must approve; you decide the outcome."
            : "Approvals on requests you submitted, with their current state."
        }
        actions={
          canDecide && pendingCount.data ? (
            <Badge variant="outline" className="gap-1.5 px-3 py-1 text-sm" aria-live="polite">
              <Inbox className="size-4" aria-hidden="true" />
              {pendingCount.data.pending} pending
            </Badge>
          ) : undefined
        }
      />

      {requestId ? (
        <div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Showing approvals for one request.</span>
          <Link to={`/requests/${requestId}`} className="font-medium text-primary hover:underline">
            Open request
          </Link>
          <button type="button" className="ml-auto text-muted-foreground hover:underline" onClick={() => update({ request_id: null })}>
            Clear
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onValueChange={(value) => update({ status: value === "pending" ? "PENDING" : ALL })}>
          <TabsList aria-label="Approval views">
            <TabsTrigger value="pending">Pending</TabsTrigger>
            <TabsTrigger value="all">All</TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex flex-wrap items-center gap-4">
          {tab === "all" ? (
            <Select value={statusParam} onValueChange={(value) => update({ status: value })}>
              <SelectTrigger className="w-48" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>Any status</SelectItem>
                {STATUSES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {APPROVAL_STATUS_LABELS[value]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
          {canDecide ? (
            <div className="flex items-center gap-2">
              <Switch id="mine" checked={mine} onCheckedChange={(checked) => update({ mine: checked ? "true" : null })} />
              <Label htmlFor="mine" className="text-sm">
                Assigned to me
              </Label>
            </div>
          ) : null}
        </div>
      </div>

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          {approvals.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : approvals.isError ? (
            <ErrorState error={approvals.error} onRetry={() => void approvals.refetch()} />
          ) : approvals.data.items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={tab === "pending" ? "Nothing waiting for you" : "No approvals match"}
              description={
                tab === "pending"
                  ? "New requests that need your decision will appear here as soon as they are submitted."
                  : "Try another status or clear the filters."
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Request</TableHead>
                    <TableHead className="hidden md:table-cell">Type</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden lg:table-cell">Submitted by</TableHead>
                    <TableHead className="hidden md:table-cell">Requires</TableHead>
                    <TableHead className="hidden xl:table-cell">Assigned to</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden sm:table-cell">Waiting since</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {approvals.data.items.map((approval) => (
                    <TableRow
                      key={approval.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/approvals/${approval.id}`)}
                      data-testid="approval-row"
                    >
                      <TableCell>
                        <Link
                          to={`/approvals/${approval.id}`}
                          className="font-medium hover:underline"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {approval.request.title}
                        </Link>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                          <Link
                            to={`/requests/${approval.request.id}`}
                            className="font-mono hover:underline"
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`Open request ${approval.request.reference}`}
                          >
                            {approval.request.reference}
                          </Link>
                          <span aria-hidden="true">·</span>
                          <span>Step {approval.sequence}</span>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">{REQUEST_TYPE_SHORT[approval.request.request_type]}</TableCell>
                      <TableCell className="text-right text-sm font-medium tabular-nums">
                        {approval.request.amount ? formatMoney(approval.request.amount, approval.request.currency) : "—"}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <UserCell user={approval.request.submitted_by} compact />
                      </TableCell>
                      <TableCell className="hidden md:table-cell">
                        <RoleBadge role={approval.required_role} />
                      </TableCell>
                      <TableCell className="hidden xl:table-cell">
                        <UserCell user={approval.assigned_to} fallback="Unassigned" compact />
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          label={APPROVAL_STATUS_LABELS[approval.status]}
                          tone={APPROVAL_STATUS_TONES[approval.status]}
                        />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground sm:table-cell">
                        <time dateTime={approval.created_at} title={formatDateTime(approval.created_at)}>
                          {formatRelative(approval.created_at)}
                        </time>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {approvals.data ? (
            <PaginationControls
              page={approvals.data.page}
              pages={approvals.data.pages}
              total={approvals.data.total}
              pageSize={approvals.data.page_size}
              onPageChange={(next) => update({ page: String(next) })}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
