import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CircleAlert, FileText, Info, UserCheck, Workflow } from "lucide-react";
import { Link, useParams } from "react-router";

import { ErrorState } from "@/components/common/error-state";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime, formatMoney } from "@/lib/format";
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_TONES,
  REQUEST_TYPE_LABELS,
} from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { documentsApi } from "@/services/documents";
import { operationsApi } from "@/services/operations";
import type { OperationRequest, RequestStatus } from "@/types/api";

import { AIInsightsCard } from "./components/ai-insights-card";
import { DocumentCard } from "./components/document-card";
import { RequestActions } from "./components/request-actions";
import { RequestDataCard } from "./components/request-data-card";
import { RequestTimeline } from "./components/request-timeline";
import { ValidationCard } from "./components/validation-card";

const LIVE_STATUSES: RequestStatus[] = ["SUBMITTED", "PROCESSING", "VALIDATING"];

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{value}</dd>
    </div>
  );
}

/** `/requests/:id` — the whole story of one request. */
export function RequestDetailPage() {
  const { id = "" } = useParams();
  const { hasPermission } = useAuth();

  const request = useQuery({
    queryKey: queryKeys.requests.detail(id),
    queryFn: () => operationsApi.get(id),
    enabled: Boolean(id),
    refetchInterval: (query) => (query.state.data && LIVE_STATUSES.includes(query.state.data.status) ? 4000 : false),
  });
  const documentsQuery = { request_id: id, page_size: 50 };
  const documents = useQuery({
    queryKey: queryKeys.documents.list(documentsQuery),
    queryFn: () => documentsApi.list(documentsQuery),
    enabled: Boolean(id),
  });

  if (request.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-24 w-full" />
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }
  if (request.isError) return <ErrorState error={request.error} onRetry={() => void request.refetch()} />;

  const data: OperationRequest = request.data;
  const live = LIVE_STATUSES.includes(data.status);
  const refreshKey = `${data.status}:${data.updated_at}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4">
        <Button asChild variant="ghost" size="sm" className="w-fit -ml-2">
          <Link to="/requests">
            <ArrowLeft className="size-4" aria-hidden="true" />
            All requests
          </Link>
        </Button>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm text-muted-foreground">{data.reference}</span>
              <StatusBadge label={REQUEST_STATUS_LABELS[data.status]} tone={REQUEST_STATUS_TONES[data.status]} live={live} />
              <StatusBadge label={PRIORITY_LABELS[data.priority]} tone={PRIORITY_TONES[data.priority]} />
            </div>
            <h1 className="text-2xl font-semibold tracking-tight">{data.title}</h1>
            <p className="text-sm text-muted-foreground">{REQUEST_TYPE_LABELS[data.request_type]}</p>
          </div>
          <RequestActions request={data} />
        </div>
        <dl className="grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-3 lg:grid-cols-6">
          <Meta label="Amount" value={data.amount ? formatMoney(data.amount, data.currency) : "—"} />
          <Meta label="Category" value={data.category ?? "—"} />
          <Meta label="Submitted by" value={data.submitted_by.full_name} />
          <Meta label="Submitted" value={formatDateTime(data.submitted_at)} />
          <Meta label="Decided" value={formatDateTime(data.decided_at)} />
          <Meta label={data.status === "CANCELLED" ? "Cancelled" : "Completed"} value={formatDateTime(data.status === "CANCELLED" ? data.cancelled_at : data.completed_at)} />
        </dl>
      </div>

      {data.status === "NEEDS_INFORMATION" ? (
        <Alert role="status" className="border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
          <Info className="size-4" aria-hidden="true" />
          <AlertTitle>More information is needed</AlertTitle>
          <AlertDescription className="space-y-3">
            <p className="whitespace-pre-wrap">{data.information_request ?? "An approver asked for more information."}</p>
            {data.information_requested_at ? (
              <p className="text-xs opacity-80">Asked {formatDateTime(data.information_requested_at)}</p>
            ) : null}
            <RequestActions request={data} variant="resubmit-only" />
          </AlertDescription>
        </Alert>
      ) : null}

      {data.status === "FAILED" ? (
        <Alert variant="destructive" role="alert">
          <CircleAlert className="size-4" aria-hidden="true" />
          <AlertTitle>The workflow failed</AlertTitle>
          <AlertDescription>
            <p className="font-mono text-xs">{data.failure_reason ?? "Unknown error"}</p>
            <p className="mt-1">
              Nothing was approved or recorded. An administrator can retry from the failed step once the cause is resolved.
            </p>
          </AlertDescription>
        </Alert>
      ) : null}

      {live ? (
        <Alert role="status">
          <Workflow className="size-4" aria-hidden="true" />
          <AlertTitle>Processing</AlertTitle>
          <AlertDescription>Documents are being read, the request is being analysed and checked against policy. This page refreshes automatically.</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-6">
          <RequestDataCard request={data} />
          {data.description ? (
            <Card className="shadow-sm">
              <CardHeader>
                <CardTitle className="text-base">Description</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="whitespace-pre-wrap text-sm">{data.description}</p>
              </CardContent>
            </Card>
          ) : null}
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileText className="size-4 text-primary" aria-hidden="true" />
                Documents
              </CardTitle>
              <CardDescription>Uploaded files, what they were recognised as and what was read from them.</CardDescription>
            </CardHeader>
            <CardContent>
              {documents.isPending ? (
                <Skeleton className="h-16 w-full" />
              ) : documents.isError ? (
                <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
              ) : documents.data.items.length === 0 ? (
                <p className="text-sm text-muted-foreground">No documents attached.</p>
              ) : (
                <ul className="space-y-2" aria-label="Documents">
                  {documents.data.items.map((document) => (
                    <li key={document.id}>
                      <DocumentCard document={document} />
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <ValidationCard request={data} />
          <AIInsightsCard request={data} />
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Related</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to={`/approvals?request_id=${data.id}`}>
                  <UserCheck className="size-4" aria-hidden="true" />
                  Approvals for this request
                </Link>
              </Button>
              {data.current_execution_id && hasPermission("workflows:view") ? (
                <Button asChild variant="outline" size="sm">
                  <Link to={`/workflows/executions/${data.current_execution_id}`}>
                    <Workflow className="size-4" aria-hidden="true" />
                    Workflow execution
                  </Link>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        </div>
      </div>

      <RequestTimeline requestId={data.id} refreshKey={refreshKey} />
    </div>
  );
}
