import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Lock } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { toast } from "sonner";

import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { RoleBadge } from "@/components/common/role-badge";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import { APPROVAL_STATUS_LABELS, APPROVAL_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { approvalsApi } from "@/services/approvals";
import type { Approval } from "@/types/api";

import { ApprovalHistory } from "./components/approval-history";
import { ApprovalRequestCard } from "./components/approval-request-card";
import { CommentForm } from "./components/comment-form";
import { DecisionPanel } from "./components/decision-panel";
import { UserCell } from "./components/user-cell";

function PolicyRule({ rule }: { rule: Record<string, unknown> | null }) {
  if (!rule || Object.keys(rule).length === 0) return <span className="text-muted-foreground">—</span>;
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
      {Object.entries(rule).map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="text-muted-foreground">{humanizeEnum(key)}</dt>
          <dd className="font-medium">{Array.isArray(value) ? value.map(String).join(", ") : String(value ?? "—")}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ApprovalDetailPage() {
  const { id = "" } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [decisionError, setDecisionError] = useState<string | null>(null);

  const approval = useQuery({
    queryKey: queryKeys.approvals.detail(id),
    queryFn: () => approvalsApi.get(id),
    enabled: Boolean(id),
  });

  const afterChange = async (updated: Approval) => {
    queryClient.setQueryData(queryKeys.approvals.detail(id), updated);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.approvals.pendingCount }),
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all }),
    ]);
  };

  const decide = useMutation({
    mutationFn: (action: { kind: "approve"; comment?: string } | { kind: "reject"; reason: string } | { kind: "info"; message: string }) => {
      if (action.kind === "approve") return approvalsApi.approve(id, action.comment);
      if (action.kind === "reject") return approvalsApi.reject(id, action.reason);
      return approvalsApi.requestInformation(id, action.message);
    },
    onMutate: () => setDecisionError(null),
    onSuccess: async (updated, action) => {
      await afterChange(updated);
      toast.success(
        action.kind === "approve"
          ? `${updated.request.reference} approved`
          : action.kind === "reject"
            ? `${updated.request.reference} rejected`
            : `Information requested for ${updated.request.reference}`,
      );
    },
    onError: (error) => {
      const message = errorMessage(error, "The decision could not be recorded");
      setDecisionError(message);
      toast.error(message);
    },
  });

  const comment = useMutation({
    mutationFn: (text: string) => approvalsApi.comment(id, text),
    onSuccess: async (updated) => {
      await afterChange(updated);
      toast.success("Comment added");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not add the comment")),
  });

  if (approval.isPending) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-9 w-64" />
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }
  if (approval.isError) {
    return (
      <div className="space-y-6">
        <PageHeader title="Approval" />
        <ErrorState error={approval.error} onRetry={() => void approval.refetch()} />
      </div>
    );
  }

  const data = approval.data;
  const canDecideNow = data.can_decide && data.status === "PENDING";
  const busy = decide.isPending;

  return (
    <div className="space-y-6">
      <div>
        <Button asChild variant="ghost" size="sm" className="-ml-2 mb-2 text-muted-foreground">
          <Link to="/approvals">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Back to approvals
          </Link>
        </Button>
        <PageHeader
          title={`Approval · ${data.request.reference}`}
          description={`Step ${data.sequence} of the approval chain for “${data.request.title}”.`}
          actions={<StatusBadge label={APPROVAL_STATUS_LABELS[data.status]} tone={APPROVAL_STATUS_TONES[data.status]} className="text-sm" />}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <ApprovalRequestCard request={data.request} />

          {canDecideNow ? (
            <DecisionPanel
              approval={data}
              busy={busy}
              error={decisionError}
              onApprove={(c) => decide.mutateAsync({ kind: "approve", comment: c })}
              onReject={(reason) => decide.mutateAsync({ kind: "reject", reason })}
              onRequestInformation={(message) => decide.mutateAsync({ kind: "info", message })}
            />
          ) : data.status === "PENDING" ? (
            <Alert>
              <Lock className="size-4" aria-hidden="true" />
              <AlertTitle>Waiting for {data.assigned_to?.full_name ?? `a ${data.required_role.toLowerCase()}`}</AlertTitle>
              <AlertDescription>
                You can follow this approval and comment, but the decision belongs to the assigned approver.
              </AlertDescription>
            </Alert>
          ) : null}

          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">History</CardTitle>
              <CardDescription>Every decision and comment, oldest first.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <ApprovalHistory history={data.history} />
              <div className="border-t pt-5">
                <CommentForm busy={comment.isPending} onSubmit={(text) => comment.mutateAsync(text)} />
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Approval</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="space-y-4 text-sm">
                <div>
                  <dt className="text-xs text-muted-foreground">Required role</dt>
                  <dd className="mt-1">
                    <RoleBadge role={data.required_role} />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Assigned to</dt>
                  <dd className="mt-1">
                    <UserCell user={data.assigned_to} fallback="Unassigned — any eligible approver" />
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-muted-foreground">Created</dt>
                  <dd className="mt-0.5 font-medium">{formatDateTime(data.created_at)}</dd>
                </div>
                {data.due_at ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">Due</dt>
                    <dd className="mt-0.5 font-medium">{formatDateTime(data.due_at)}</dd>
                  </div>
                ) : null}
                {data.decided_by || data.decided_at ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">Decided</dt>
                    <dd className="mt-1 space-y-1">
                      <UserCell user={data.decided_by} fallback="—" />
                      <div className="text-xs text-muted-foreground">{formatDateTime(data.decided_at)}</div>
                    </dd>
                  </div>
                ) : null}
                {data.decision_reason ? (
                  <div>
                    <dt className="text-xs text-muted-foreground">Decision reason</dt>
                    <dd className="mt-1 whitespace-pre-wrap rounded-md bg-muted/60 px-3 py-2">{data.decision_reason}</dd>
                  </div>
                ) : null}
              </dl>
            </CardContent>
          </Card>

          <Card className="shadow-sm">
            <CardHeader>
              <CardTitle className="text-base">Policy rule</CardTitle>
              <CardDescription>Why this approval exists — taken from your organisation’s policies.</CardDescription>
            </CardHeader>
            <CardContent>
              <PolicyRule rule={data.policy_rule} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
