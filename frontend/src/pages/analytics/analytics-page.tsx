import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { format, parseISO } from "date-fns";
import {
  BadgeCheck,
  CircleDollarSign,
  Clock3,
  FileStack,
  Gauge,
  Hourglass,
  MessageCircleQuestion,
  ShieldCheck,
  ThumbsDown,
  TriangleAlert,
} from "lucide-react";

import { ChartCard, type ChartTableView } from "@/components/charts/chart-card";
import { ChartLegend } from "@/components/charts/chart-legend";
import { ColumnChart, type CategoryPoint } from "@/components/charts/column-chart";
import { compactMoney, compactNumber, fullNumber } from "@/components/charts/number-format";
import { RankedBarsChart } from "@/components/charts/ranked-bars-chart";
import { StatTile } from "@/components/charts/stat-tile";
import { TimeSeriesChart, type TimeSeriesPoint } from "@/components/charts/time-series-chart";
import { seriesColor } from "@/components/charts/tokens";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { useAuth } from "@/hooks/use-auth";
import { formatDuration, formatMoney, formatPercent, humanizeEnum } from "@/lib/format";
import { PRIORITY_LABELS, REQUEST_STATUS_LABELS, REQUEST_TYPE_SHORT } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { analyticsApi } from "@/services/analytics";
import type { CountByKey, RequestPriority, RequestStatus, RequestType } from "@/types/api";

import { AnalyticsFilters } from "./components/analytics-filters";
import { ApproversTable } from "./components/approvers-table";
import { describeRange, useAnalyticsFilters } from "./components/use-analytics-filters";

const DAILY_SERIES = [
  { key: "created", label: "Created" },
  { key: "completed", label: "Completed" },
  { key: "rejected", label: "Rejected" },
] as const;

function labelFor(kind: "type" | "status" | "priority" | "plain", key: string): string {
  if (kind === "type") return REQUEST_TYPE_SHORT[key as RequestType] ?? humanizeEnum(key);
  if (kind === "status") return REQUEST_STATUS_LABELS[key as RequestStatus] ?? humanizeEnum(key);
  if (kind === "priority") return PRIORITY_LABELS[key as RequestPriority] ?? humanizeEnum(key);
  return key;
}

function toPoints(rows: CountByKey[] | undefined, kind: "type" | "status" | "priority" | "plain", withAmount = false): CategoryPoint[] {
  return (rows ?? []).map((row) => ({
    label: labelFor(kind, row.key),
    value: row.count,
    extra: withAmount && row.amount !== null ? { amount: Number(row.amount) } : undefined,
  }));
}

function ranked(points: CategoryPoint[]): CategoryPoint[] {
  return [...points].sort((a, b) => b.value - a.value);
}

function countTable(points: CategoryPoint[], header: string, withAmount = false): ChartTableView {
  return {
    columns: withAmount
      ? [{ header }, { header: "Requests", numeric: true }, { header: "Amount", numeric: true }]
      : [{ header }, { header: "Requests", numeric: true }],
    rows: points.map((p) =>
      withAmount ? [p.label, p.value, p.extra?.amount !== undefined ? formatMoney(p.extra.amount) : "—"] : [p.label, p.value],
    ),
  };
}

function summarize(points: CategoryPoint[], noun: string): string {
  if (points.length === 0) return `No ${noun} in this period.`;
  const top = ranked(points)[0];
  return `${points.length} ${noun}; highest is ${top?.label ?? ""} with ${fullNumber(top?.value ?? 0)} requests.`;
}

const dayLabel = (iso: string) => {
  try {
    return format(parseISO(iso), "d MMM");
  } catch {
    return iso;
  }
};

export function AnalyticsPage() {
  const { hasPermission } = useAuth();
  const orgWide = hasPermission("analytics:view");
  const { filters, query, update } = useAnalyticsFilters();

  const overview = useQuery({
    queryKey: queryKeys.analytics.overview(query),
    queryFn: () => analyticsApi.overview(query),
    placeholderData: keepPreviousData,
  });
  const operations = useQuery({
    queryKey: queryKeys.analytics.operations(query),
    queryFn: () => analyticsApi.operations(query),
    placeholderData: keepPreviousData,
  });
  const approvals = useQuery({
    queryKey: queryKeys.analytics.approvals(query),
    queryFn: () => analyticsApi.approvals(query),
    placeholderData: keepPreviousData,
  });

  const o = overview.data;
  const ops = operations.data;
  const ap = approvals.data;
  const noRequests = o !== undefined && o.total_requests === 0;
  const period = describeRange(filters).toLowerCase();

  const series: TimeSeriesPoint[] = (ops?.series ?? []).map((p) => ({
    x: p.day,
    created: p.created,
    completed: p.completed,
    rejected: p.rejected,
  }));
  const byType = toPoints(o?.by_type, "type", true);
  const byStatus = ranked(toPoints(o?.by_status, "status"));
  const byCategory = ranked(toPoints(ops?.by_category, "plain", true));
  const byPriority = toPoints(ops?.by_priority, "priority");
  const submitters = ranked(toPoints(ops?.top_submitters, "plain"));
  const pendingByRole = ranked(toPoints(ap?.pending_by_role, "plain").map((p) => ({ ...p, label: humanizeEnum(p.label) })));

  const seriesTotals = series.reduce(
    (acc, p) => ({ created: acc.created + Number(p.created), completed: acc.completed + Number(p.completed), rejected: acc.rejected + Number(p.rejected) }),
    { created: 0, completed: 0, rejected: 0 },
  );

  return (
    <div className="space-y-8">
      <PageHeader
        title="Analytics"
        description={
          orgWide
            ? "Volumes, throughput and approval performance across the organisation. Every figure is computed from recorded requests and decisions."
            : "Your requests only: these figures cover the requests you submitted. Organisation-wide analytics need the analytics permission."
        }
      />

      <AnalyticsFilters filters={filters} onChange={update} />

      {overview.isError ? <ErrorState error={overview.error} onRetry={() => void overview.refetch()} /> : null}

      {/* ── Overview ──────────────────────────────────────────────────────── */}
      <section aria-labelledby="overview-heading" className="space-y-4">
        <h2 id="overview-heading" className="text-lg font-semibold">
          Overview <span className="text-sm font-normal text-muted-foreground">· {period}</span>
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatTile icon={FileStack} label="Total requests" value={compactNumber(o?.total_requests)} loading={overview.isPending} hint={o ? `${fullNumber(o.in_progress)} in progress` : undefined} />
          <StatTile icon={Hourglass} label="Pending approval" value={compactNumber(o?.pending_approval)} loading={overview.isPending} />
          <StatTile icon={BadgeCheck} label="Completed" value={compactNumber(o?.completed)} loading={overview.isPending} hint={o ? `${fullNumber(o.rejected)} rejected · ${fullNumber(o.failed)} failed` : undefined} />
          <StatTile icon={CircleDollarSign} label="Amount completed" value={compactMoney(o?.total_amount_completed)} loading={overview.isPending} hint="Purchases and expenses that reached completion" />
          <StatTile icon={Gauge} label="Approval rate" value={formatPercent(o?.approval_rate)} loading={overview.isPending} hint="Approved share of decided approvals" />
          <StatTile icon={Clock3} label="Avg. processing time" value={formatDuration(o?.avg_processing_seconds)} loading={overview.isPending} hint="Submitted → completed" />
          <StatTile icon={ShieldCheck} label="Avg. approval turnaround" value={formatDuration(o?.avg_approval_turnaround_seconds)} loading={overview.isPending} hint="Approval created → decided" />
          <StatTile icon={ThumbsDown} label="Rejected" value={compactNumber(o?.rejected)} loading={overview.isPending} />
          <StatTile icon={TriangleAlert} label="Failed" value={compactNumber(o?.failed)} loading={overview.isPending} hint="Workflow failures awaiting a retry" />
          <StatTile icon={Hourglass} label="In progress" value={compactNumber(o?.in_progress)} loading={overview.isPending} hint="Processing, validating or awaiting information" />
        </div>
      </section>

      {/* ── Volume ────────────────────────────────────────────────────────── */}
      <section aria-labelledby="volume-heading" className="space-y-4">
        <h2 id="volume-heading" className="text-lg font-semibold">
          Volume
        </h2>
        {operations.isError ? <ErrorState error={operations.error} onRetry={() => void operations.refetch()} /> : null}
        <ChartCard
          title="Requests per day"
          description="Created, completed and rejected requests by day."
          summary={`Daily requests over ${series.length} days: ${fullNumber(seriesTotals.created)} created, ${fullNumber(seriesTotals.completed)} completed, ${fullNumber(seriesTotals.rejected)} rejected.`}
          table={{
            columns: [{ header: "Day" }, { header: "Created", numeric: true }, { header: "Completed", numeric: true }, { header: "Rejected", numeric: true }],
            rows: (ops?.series ?? []).map((p) => [dayLabel(p.day), p.created, p.completed, p.rejected]),
          }}
          legend={<ChartLegend shape="line" items={DAILY_SERIES.map((s, i) => ({ key: s.key, label: s.label, color: seriesColor(i) }))} />}
          loading={operations.isPending}
          refetching={operations.isFetching && !operations.isPending}
          empty={noRequests || series.length === 0}
          emptyMessage="No requests were created in this period."
        >
          <TimeSeriesChart data={series} series={[...DAILY_SERIES]} xLabel={dayLabel} />
        </ChartCard>

        <div className="grid gap-4 lg:grid-cols-2">
          <ChartCard
            title="Requests by type"
            description="Count per request type, with the completed amount where it applies."
            summary={summarize(byType, "request types")}
            table={countTable(byType, "Type", true)}
            loading={overview.isPending}
            refetching={overview.isFetching && !overview.isPending}
            empty={noRequests}
          >
            <ColumnChart data={byType} measure="Requests" extraLabels={{ amount: "Amount" }} valueFormatter={(v, key) => (key === "amount" ? formatMoney(v) : fullNumber(v))} />
          </ChartCard>
          <ChartCard
            title="Requests by status"
            description="Where requests sit right now, largest first."
            summary={summarize(byStatus, "statuses")}
            table={countTable(byStatus, "Status")}
            loading={overview.isPending}
            refetching={overview.isFetching && !overview.isPending}
            empty={noRequests}
            height={Math.max(200, 36 * byStatus.length + 48)}
          >
            <RankedBarsChart data={byStatus} measure="Requests" height={Math.max(200, 36 * byStatus.length + 48)} />
          </ChartCard>
          <ChartCard
            title="Requests by category"
            description="Business categories, largest first; hover for the amount."
            summary={summarize(byCategory, "categories")}
            table={countTable(byCategory, "Category", true)}
            loading={operations.isPending}
            refetching={operations.isFetching && !operations.isPending}
            empty={noRequests || byCategory.length === 0}
            height={Math.max(200, 36 * byCategory.length + 48)}
          >
            <RankedBarsChart data={byCategory} measure="Requests" height={Math.max(200, 36 * byCategory.length + 48)} />
          </ChartCard>
          <ChartCard
            title="Requests by priority"
            description="How urgent the work coming in is."
            summary={summarize(byPriority, "priorities")}
            table={countTable(byPriority, "Priority")}
            loading={operations.isPending}
            refetching={operations.isFetching && !operations.isPending}
            empty={noRequests || byPriority.length === 0}
          >
            <ColumnChart data={byPriority} measure="Requests" />
          </ChartCard>
        </div>

        <ChartCard
          title="Top submitters"
          description="People who raised the most requests in the period."
          summary={summarize(submitters, "submitters")}
          table={countTable(submitters, "Submitter")}
          loading={operations.isPending}
          refetching={operations.isFetching && !operations.isPending}
          empty={noRequests || submitters.length === 0}
          height={Math.max(160, 36 * submitters.length + 48)}
        >
          <RankedBarsChart data={submitters} measure="Requests" labelWidth={160} height={Math.max(160, 36 * submitters.length + 48)} />
        </ChartCard>
      </section>

      {/* ── Approvals ─────────────────────────────────────────────────────── */}
      <section aria-labelledby="approvals-heading" className="space-y-4">
        <h2 id="approvals-heading" className="text-lg font-semibold">
          Approvals
        </h2>
        {approvals.isError ? <ErrorState error={approvals.error} onRetry={() => void approvals.refetch()} /> : null}
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatTile icon={Hourglass} label="Pending decisions" value={compactNumber(ap?.pending)} loading={approvals.isPending} hint={ap?.oldest_pending_age_seconds !== null && ap?.oldest_pending_age_seconds !== undefined ? `Oldest waiting ${formatDuration(ap.oldest_pending_age_seconds)}` : undefined} />
          <StatTile icon={BadgeCheck} label="Decided" value={compactNumber(ap?.decided)} loading={approvals.isPending} hint={ap ? `${fullNumber(ap.approved)} approved · ${fullNumber(ap.rejected)} rejected` : undefined} />
          <StatTile icon={MessageCircleQuestion} label="Information requested" value={compactNumber(ap?.info_requested)} loading={approvals.isPending} hint="Approvals paused for more detail" />
          <StatTile icon={Clock3} label="Turnaround" value={formatDuration(ap?.avg_turnaround_seconds)} loading={approvals.isPending} hint={ap ? `Median ${formatDuration(ap.median_turnaround_seconds)}` : undefined} />
        </div>
        <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
          <ApproversTable rows={ap?.by_approver} loading={approvals.isPending} />
          <ChartCard
            title="Pending by role"
            description="Open approvals waiting on each role."
            summary={summarize(pendingByRole, "roles")}
            table={countTable(pendingByRole, "Role")}
            loading={approvals.isPending}
            refetching={approvals.isFetching && !approvals.isPending}
            empty={pendingByRole.length === 0}
            emptyMessage="Nothing is waiting for a decision."
            height={Math.max(160, 40 * pendingByRole.length + 48)}
          >
            <RankedBarsChart data={pendingByRole} measure="Pending" labelWidth={90} height={Math.max(160, 40 * pendingByRole.length + 48)} />
          </ChartCard>
        </div>
      </section>
    </div>
  );
}
