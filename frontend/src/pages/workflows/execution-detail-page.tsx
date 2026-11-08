import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import { EXECUTION_STATUS_TONES, REQUEST_STATUS_LABELS, REQUEST_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { workflowsApi } from "@/services/workflows";

import { durationBetween } from "./components/duration";
import { StepList } from "./components/step-list";

export function ExecutionDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const { hasPermission } = useAuth();
  const canRetry = hasPermission("requests:manage");
  const queryClient = useQueryClient();
  const [confirmRetry, setConfirmRetry] = useState(false);

  const execution = useQuery({
    queryKey: queryKeys.workflows.execution(id),
    queryFn: () => workflowsApi.getExecution(id),
    enabled: Boolean(id),
    refetchInterval: (q) => (q.state.data?.status === "RUNNING" || q.state.data?.status === "PENDING" ? 4_000 : false),
  });

  const retry = useMutation({
    mutationFn: () => workflowsApi.retryExecution(id),
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.workflows.execution(id), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["workflows", "executions"] }),
        queryClient.invalidateQueries({ queryKey: queryKeys.requests.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
      ]);
      setConfirmRetry(false);
      toast.success(`Retry started — now ${humanizeEnum(updated.status).toLowerCase()}`);
    },
    onError: (error) => {
      setConfirmRetry(false);
      toast.error(errorMessage(error, "Could not retry the execution"));
    },
  });

  if (execution.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }
  if (execution.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Execution" />
        <ErrorState error={execution.error} onRetry={() => void execution.refetch()} />
      </div>
    );
  }

  const data = execution.data;
  const showRetry = canRetry && data.status === "FAILED";

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground">
          <Link to="/workflows/executions">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to executions
          </Link>
        </Button>
        <PageHeader
          title={`Execution · ${data.request.reference}`}
          description={`${data.definition.name} v${data.definition.version} for “${data.request.title}”.`}
          actions={
            <div className="flex items-center gap-2">
              <StatusBadge
                label={humanizeEnum(data.status)}
                tone={EXECUTION_STATUS_TONES[data.status]}
                live={data.status === "RUNNING"}
                className="text-sm"
              />
              {showRetry ? (
                <Button onClick={() => setConfirmRetry(true)} disabled={retry.isPending}>
                  <RotateCcw className="size-4" aria-hidden="true" />
                  Retry from failed step
                </Button>
              ) : null}
            </div>
          }
        />
      </div>

      {data.error ? (
        <Alert variant="destructive">
          <AlertTitle>Execution failed</AlertTitle>
          <AlertDescription className="font-mono text-xs">{data.error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card className="shadow-sm">
          <CardHeader>
            <CardTitle className="text-base">Steps</CardTitle>
            <CardDescription>
              Completed steps are never re-run; a retry resumes at step {data.current_step_index + 1}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <StepList steps={data.steps} currentIndex={data.current_step_index} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Summary</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Request</dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    <Link to={`/requests/${data.request.id}`} className="font-medium text-primary hover:underline">
                      {data.request.reference}
                    </Link>
                    <StatusBadge
                      label={REQUEST_STATUS_LABELS[data.request.status]}
                      tone={REQUEST_STATUS_TONES[data.request.status]}
                    />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Outcome</dt>
                  <dd className="mt-0.5 font-medium">{data.outcome ? humanizeEnum(data.outcome) : "—"}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Retries</dt>
                  <dd className="mt-0.5 font-medium tabular-nums">{data.retry_count}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Started</dt>
                  <dd className="mt-0.5 font-medium">{formatDateTime(data.started_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Finished</dt>
                  <dd className="mt-0.5 font-medium">{formatDateTime(data.finished_at)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Duration</dt>
                  <dd className="mt-0.5 font-medium">{durationBetween(data.started_at, data.finished_at)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>

          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Context</CardTitle>
              <CardDescription>Facts the steps share, e.g. the approval roles the policy selected.</CardDescription>
            </CardHeader>
            <CardContent>
              {Object.keys(data.context).length === 0 ? (
                <p className="text-sm text-muted-foreground">Empty.</p>
              ) : (
                <pre className="max-h-80 overflow-auto rounded-md bg-muted/60 p-3 font-mono text-[11px] leading-relaxed">
                  {JSON.stringify(data.context, null, 2)}
                </pre>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRetry}
        onOpenChange={setConfirmRetry}
        title="Retry this execution?"
        description="The failed step is reset and the workflow resumes from there. Steps that already completed (documents, records, notifications) are not repeated."
        confirmLabel="Retry"
        loading={retry.isPending}
        onConfirm={() => retry.mutate()}
      />
    </div>
  );
}
