import { useQuery } from "@tanstack/react-query";
import { History } from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import { EXECUTION_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { workflowsApi, type ExecutionsQuery } from "@/services/workflows";
import type { ExecutionStatus } from "@/types/api";

import { durationBetween } from "./components/duration";

const PAGE_SIZE = 20;
const ALL = "ALL";
const STATUSES: readonly ExecutionStatus[] = ["PENDING", "RUNNING", "WAITING", "COMPLETED", "FAILED", "CANCELLED"];

function isStatus(value: string | null): value is ExecutionStatus {
  return value !== null && (STATUSES as readonly string[]).includes(value);
}

/** Every workflow run, newest first. */
export function ExecutionsPage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const statusParam = params.get("status");
  const status = isStatus(statusParam) ? statusParam : undefined;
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

  const query: ExecutionsQuery = { page, page_size: PAGE_SIZE, status, request_id: requestId };
  const executions = useQuery({
    queryKey: queryKeys.workflows.executions(query),
    queryFn: () => workflowsApi.listExecutions(query),
    refetchInterval: (q) => (q.state.data?.items.some((e) => e.status === "RUNNING" || e.status === "PENDING") ? 5_000 : false),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Execution history"
        description="Each submission runs the active template once; retries resume from the failed step without repeating completed work."
        actions={
          <Select value={status ?? ALL} onValueChange={(value) => update({ status: value === ALL ? null : value })}>
            <SelectTrigger className="w-44" aria-label="Filter by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any status</SelectItem>
              {STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {humanizeEnum(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      {requestId ? (
        <div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2 text-sm">
          <span className="text-muted-foreground">Showing runs for one request.</span>
          <Link to={`/requests/${requestId}`} className="font-medium text-primary hover:underline">
            Open request
          </Link>
          <button type="button" className="ml-auto text-muted-foreground hover:underline" onClick={() => update({ request_id: null })}>
            Clear
          </button>
        </div>
      ) : null}

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          {executions.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : executions.isError ? (
            <ErrorState error={executions.error} onRetry={() => void executions.refetch()} />
          ) : executions.data.items.length === 0 ? (
            <EmptyState
              icon={History}
              title="No executions yet"
              description="Submit a request and its workflow run will show up here."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Request</TableHead>
                    <TableHead className="hidden md:table-cell">Template</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Step</TableHead>
                    <TableHead className="hidden lg:table-cell">Outcome</TableHead>
                    <TableHead className="hidden xl:table-cell">Retries</TableHead>
                    <TableHead className="hidden sm:table-cell">Started</TableHead>
                    <TableHead className="hidden xl:table-cell">Finished</TableHead>
                    <TableHead className="hidden md:table-cell text-right">Duration</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {executions.data.items.map((execution) => (
                    <TableRow
                      key={execution.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/workflows/executions/${execution.id}`)}
                      data-testid="execution-row"
                    >
                      <TableCell>
                        <Link
                          to={`/workflows/executions/${execution.id}`}
                          className="font-medium hover:underline"
                          onClick={(event) => event.stopPropagation()}
                        >
                          {execution.request.title}
                        </Link>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          <Link
                            to={`/requests/${execution.request.id}`}
                            className="font-mono hover:underline"
                            onClick={(event) => event.stopPropagation()}
                            aria-label={`Open request ${execution.request.reference}`}
                          >
                            {execution.request.reference}
                          </Link>
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {execution.definition.name}{" "}
                        <span className="font-mono text-xs text-muted-foreground">v{execution.definition.version}</span>
                      </TableCell>
                      <TableCell>
                        <StatusBadge
                          label={humanizeEnum(execution.status)}
                          tone={EXECUTION_STATUS_TONES[execution.status]}
                          live={execution.status === "RUNNING"}
                        />
                      </TableCell>
                      <TableCell className="hidden text-sm tabular-nums lg:table-cell">{execution.current_step_index + 1}</TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">{execution.outcome ? humanizeEnum(execution.outcome) : "—"}</TableCell>
                      <TableCell className="hidden text-sm tabular-nums xl:table-cell">{execution.retry_count}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground sm:table-cell">
                        {formatDateTime(execution.started_at)}
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground xl:table-cell">
                        {formatDateTime(execution.finished_at)}
                      </TableCell>
                      <TableCell className="hidden text-right text-sm tabular-nums md:table-cell">
                        {durationBetween(execution.started_at, execution.finished_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {executions.data ? (
            <PaginationControls
              page={executions.data.page}
              pages={executions.data.pages}
              total={executions.data.total}
              pageSize={executions.data.page_size}
              onPageChange={(next) => update({ page: String(next) })}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
