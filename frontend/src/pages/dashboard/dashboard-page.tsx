import { useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import {
  Activity,
  ArrowRight,
  BadgeCheck,
  CircleDollarSign,
  ClipboardList,
  FileText,
  Hourglass,
  Inbox,
  Receipt,
  ShoppingCart,
  Store,
} from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { compactMoney, compactNumber } from "@/components/charts/number-format";
import { StatTile } from "@/components/charts/stat-tile";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { RoleBadge } from "@/components/common/role-badge";
import { StatusBadge } from "@/components/common/status-badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { formatMoney, formatRelative, humanizeEventType, initials } from "@/lib/format";
import { REQUEST_STATUS_LABELS, REQUEST_STATUS_TONES, REQUEST_TYPE_SHORT } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { analyticsApi } from "@/services/analytics";
import { approvalsApi } from "@/services/approvals";
import { auditApi } from "@/services/audit";
import { operationsApi } from "@/services/operations";
import { organizationsApi } from "@/services/organizations";
import type { AnalyticsQuery, RequestStatus } from "@/types/api";

const RECENT_REQUESTS_QUERY = { page: 1, page_size: 6 };
const MY_REQUESTS_QUERY = { page: 1, page_size: 50, mine: true };
const PENDING_APPROVALS_QUERY = { page: 1, page_size: 5, status: "PENDING" as const };
const RECENT_ACTIVITY_QUERY = { page: 1, page_size: 6 };

/** Statuses after which nothing further happens to a request. */
const CLOSED_STATUSES: ReadonlySet<RequestStatus> = new Set(["COMPLETED", "REJECTED", "CANCELLED"]);
const NEEDS_INPUT_STATUSES: ReadonlySet<RequestStatus> = new Set(["DRAFT", "NEEDS_INFORMATION"]);

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function last30Days(): AnalyticsQuery {
  return { date_from: format(subDays(new Date(), 30), "yyyy-MM-dd") };
}

export function DashboardPage() {
  const { user, organization, role, hasPermission } = useAuth();
  const canDecide = hasPermission("approvals:decide");
  const canSeeAllActivity = hasPermission("audit:view");
  const canManageMembers = hasPermission("members:manage");

  const periodQuery = last30Days();
  const summary = useQuery({ queryKey: queryKeys.organization.summary, queryFn: organizationsApi.summary });
  const overview = useQuery({
    queryKey: queryKeys.analytics.overview(periodQuery),
    queryFn: () => analyticsApi.overview(periodQuery),
  });
  const myRequests = useQuery({
    queryKey: queryKeys.requests.list(MY_REQUESTS_QUERY),
    queryFn: () => operationsApi.list(MY_REQUESTS_QUERY),
  });
  const recentRequests = useQuery({
    queryKey: queryKeys.requests.list(RECENT_REQUESTS_QUERY),
    queryFn: () => operationsApi.list(RECENT_REQUESTS_QUERY),
  });
  const pendingCount = useQuery({
    queryKey: queryKeys.approvals.pendingCount,
    queryFn: approvalsApi.pendingCount,
    enabled: canDecide,
  });
  const pendingApprovals = useQuery({
    queryKey: queryKeys.approvals.list(PENDING_APPROVALS_QUERY),
    queryFn: () => approvalsApi.list(PENDING_APPROVALS_QUERY),
    enabled: canDecide,
  });
  const activity = useQuery({
    queryKey: queryKeys.audit(RECENT_ACTIVITY_QUERY),
    queryFn: () => auditApi.list(RECENT_ACTIVITY_QUERY),
  });

  const openRequests = myRequests.data?.items.filter((r) => !CLOSED_STATUSES.has(r.status)) ?? [];
  const needsInput = openRequests.filter((r) => NEEDS_INPUT_STATUSES.has(r.status)).length;
  const showGettingStarted =
    (summary.data !== undefined && summary.data.members_total <= 1) ||
    (recentRequests.data !== undefined && recentRequests.data.total === 0);

  return (
    <div className="space-y-8">
      <PageHeader
        title={`${greeting()}, ${user?.full_name.split(" ")[0] ?? ""}`}
        description={`Here is what is happening in ${organization?.name ?? "your organisation"}.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/requests/new?type=PURCHASE">
                <ShoppingCart className="size-4" aria-hidden="true" />
                New purchase
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/requests/new?type=EXPENSE">
                <Receipt className="size-4" aria-hidden="true" />
                New expense
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/requests/new?type=VENDOR_ONBOARDING">
                <Store className="size-4" aria-hidden="true" />
                Onboard vendor
              </Link>
            </Button>
          </div>
        }
      />

      {overview.isError ? <ErrorState error={overview.error} onRetry={() => void overview.refetch()} /> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {canDecide ? (
          <StatTile
            icon={Inbox}
            label="Awaiting your approval"
            value={compactNumber(pendingCount.data?.pending)}
            hint="Open the approval inbox"
            loading={pendingCount.isPending}
            to="/approvals?mine=true"
          />
        ) : null}
        <StatTile
          icon={ClipboardList}
          label="My open requests"
          value={myRequests.isError ? "—" : compactNumber(openRequests.length)}
          hint={needsInput > 0 ? `${needsInput} need${needsInput === 1 ? "s" : ""} your input` : "Drafts, in review or awaiting approval"}
          loading={myRequests.isPending}
          to="/requests?mine=true"
        />
        <StatTile
          icon={BadgeCheck}
          label="Completed (30 days)"
          value={compactNumber(overview.data?.completed)}
          hint={overview.data ? `${overview.data.rejected} rejected · ${overview.data.pending_approval} pending approval` : undefined}
          loading={overview.isPending}
          to="/analytics"
        />
        <StatTile
          icon={CircleDollarSign}
          label="Amount approved (30 days)"
          value={compactMoney(overview.data?.total_amount_completed)}
          hint="Completed purchases and expenses"
          loading={overview.isPending}
          to="/analytics"
        />
        {!canDecide ? (
          <StatTile
            icon={Hourglass}
            label="Your role"
            value={role ? <RoleBadge role={role} className="text-sm" /> : "—"}
            hint="Submit requests and track their progress here"
          />
        ) : null}
      </div>

      <div className="grid gap-6 lg:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle className="text-base">Recent requests</CardTitle>
                <CardDescription>
                  {hasPermission("requests:view_all") ? "Latest requests across the organisation." : "Your latest requests."}
                </CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link to="/requests">
                  View all
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {recentRequests.isPending ? (
                <ListSkeleton rows={4} />
              ) : recentRequests.isError ? (
                <ErrorState error={recentRequests.error} onRetry={() => void recentRequests.refetch()} />
              ) : recentRequests.data.items.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No requests yet"
                  description="Raise a purchase request, an expense claim or a vendor onboarding to see it here."
                  action={
                    <Button asChild size="sm">
                      <Link to="/requests/new?type=PURCHASE">Create the first request</Link>
                    </Button>
                  }
                />
              ) : (
                <ul className="divide-y" aria-label="Recent requests">
                  {recentRequests.data.items.map((request) => (
                    <li key={request.id}>
                      <Link
                        to={`/requests/${request.id}`}
                        className="flex items-center gap-3 py-3 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring sm:-mx-2 sm:rounded-md sm:px-2"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-xs text-muted-foreground">{request.reference}</span>
                            <span className="truncate text-sm font-medium">{request.title}</span>
                          </div>
                          <div className="mt-0.5 text-xs text-muted-foreground">
                            {REQUEST_TYPE_SHORT[request.request_type]} · {request.submitted_by.full_name} ·{" "}
                            {formatRelative(request.updated_at)}
                          </div>
                        </div>
                        <div className="hidden text-sm font-medium tabular-nums sm:block">
                          {request.amount ? formatMoney(request.amount, request.currency) : ""}
                        </div>
                        <StatusBadge label={REQUEST_STATUS_LABELS[request.status]} tone={REQUEST_STATUS_TONES[request.status]} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {canDecide ? (
            <Card className="shadow-sm">
              <CardHeader className="flex flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle className="text-base">Pending approvals</CardTitle>
                  <CardDescription>Decisions waiting on you or your role.</CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/approvals">
                    Open inbox
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              </CardHeader>
              <CardContent>
                {pendingApprovals.isPending ? (
                  <ListSkeleton rows={3} />
                ) : pendingApprovals.isError ? (
                  <ErrorState error={pendingApprovals.error} onRetry={() => void pendingApprovals.refetch()} />
                ) : pendingApprovals.data.items.length === 0 ? (
                  <EmptyState icon={Inbox} title="Inbox clear" description="No approvals are waiting for a decision." />
                ) : (
                  <ul className="divide-y" aria-label="Pending approvals">
                    {pendingApprovals.data.items.map((approval) => (
                      <li key={approval.id}>
                        <Link
                          to={`/approvals/${approval.id}`}
                          className="flex items-center gap-3 py-3 hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring sm:-mx-2 sm:rounded-md sm:px-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs text-muted-foreground">{approval.request.reference}</span>
                              <span className="truncate text-sm font-medium">{approval.request.title}</span>
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {approval.request.submitted_by.full_name} · waiting {formatRelative(approval.created_at)}
                            </div>
                          </div>
                          <div className="hidden text-sm font-medium tabular-nums sm:block">
                            {approval.request.amount ? formatMoney(approval.request.amount, approval.request.currency) : ""}
                          </div>
                          <RoleBadge role={approval.required_role} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle className="text-base">{canSeeAllActivity ? "Recent activity" : "Your recent activity"}</CardTitle>
                <CardDescription>
                  {canSeeAllActivity ? "Latest events across the organisation." : "Events you performed in this organisation."}
                </CardDescription>
              </div>
              <Button asChild variant="ghost" size="sm">
                <Link to="/activity">
                  View all
                  <ArrowRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </CardHeader>
            <CardContent>
              {activity.isPending ? (
                <ListSkeleton rows={5} avatar />
              ) : activity.isError ? (
                <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />
              ) : activity.data.items.length === 0 ? (
                <EmptyState icon={Activity} title="No activity yet" description="Sign-ins, submissions and decisions will appear here." />
              ) : (
                <ul className="divide-y">
                  {activity.data.items.map((entry) => (
                    <li key={entry.id} className="flex items-start gap-3 py-3">
                      <Avatar className="size-8">
                        <AvatarFallback className="bg-muted text-[11px] font-semibold text-muted-foreground">
                          {initials(entry.actor?.full_name ?? "System")}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">
                          <span className="font-medium">{entry.actor?.full_name ?? "System"}</span>{" "}
                          <span className="text-muted-foreground">· {humanizeEventType(entry.event_type)}</span>
                        </div>
                        <div className="text-xs text-muted-foreground">{formatRelative(entry.created_at)}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {showGettingStarted ? (
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Getting started</CardTitle>
                <CardDescription>Set up the essentials for your team.</CardDescription>
              </CardHeader>
              <CardContent>
                <ol className="space-y-4 text-sm">
                  <li className="flex gap-3">
                    <StepNumber done>1</StepNumber>
                    <div>
                      <div className="font-medium">Organisation created</div>
                      <div className="text-muted-foreground">{organization?.name}</div>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <StepNumber done={(summary.data?.members_total ?? 0) > 1}>2</StepNumber>
                    <div>
                      <div className="font-medium">Invite your team</div>
                      <div className="text-muted-foreground">
                        {canManageMembers ? (
                          <Link to="/settings/members" className="text-primary hover:underline">
                            Add managers and employees
                          </Link>
                        ) : (
                          "Owners can invite colleagues from the Members page."
                        )}
                      </div>
                    </div>
                  </li>
                  <li className="flex gap-3">
                    <StepNumber done={(recentRequests.data?.total ?? 0) > 0}>3</StepNumber>
                    <div>
                      <div className="font-medium">Raise the first request</div>
                      <div className="text-muted-foreground">
                        <Link to="/requests/new?type=PURCHASE" className="text-primary hover:underline">
                          Create a purchase request
                        </Link>{" "}
                        and watch the workflow run.
                      </div>
                    </div>
                  </li>
                </ol>
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ListSkeleton({ rows, avatar = false }: { rows: number; avatar?: boolean }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-3">
          {avatar ? <Skeleton className="size-8 rounded-full" /> : null}
          <div className="flex-1 space-y-1.5">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/4" />
          </div>
        </div>
      ))}
    </div>
  );
}

function StepNumber({ children, done = false }: { children: ReactNode; done?: boolean }) {
  return (
    <span
      className={
        done
          ? "flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
          : "flex size-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold text-muted-foreground"
      }
      aria-label={done ? "Completed" : "Pending"}
    >
      {done ? "✓" : children}
    </span>
  );
}
