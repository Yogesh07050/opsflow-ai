import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, CircleAlert, GitBranch } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime } from "@/lib/format";
import { REQUEST_TYPE_LABELS } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { workflowsApi } from "@/services/workflows";
import type { WorkflowDefinition } from "@/types/api";

import { EditDefinitionDialog } from "./components/edit-definition-dialog";
import { StepChain } from "./components/step-chain";

function DefinitionCard({ definition, canManage }: { definition: WorkflowDefinition; canManage: boolean }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);

  const toggle = useMutation({
    mutationFn: (isActive: boolean) => workflowsApi.updateDefinition(definition.id, { is_active: isActive }),
    onMutate: () => setError(null),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.workflows.definitions });
      toast.success(`${updated.name} ${updated.is_active ? "enabled" : "disabled"}`);
    },
    onError: (err) => setError(errorMessage(err, "Could not update the template")),
  });

  const switchId = `active-${definition.id}`;

  return (
    <Card className="shadow-sm" data-testid="workflow-card">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base">{definition.name}</CardTitle>
            <Badge variant="outline" className="font-normal">
              {REQUEST_TYPE_LABELS[definition.request_type]}
            </Badge>
            <Badge variant="outline" className="font-mono font-normal">
              v{definition.version}
            </Badge>
            <StatusBadge label={definition.is_active ? "Active" : "Inactive"} tone={definition.is_active ? "success" : "muted"} />
          </div>
          <CardDescription className="mt-1.5">{definition.description || "No description."}</CardDescription>
        </div>
        {canManage ? (
          <div className="flex shrink-0 items-center gap-3">
            <div className="flex items-center gap-2">
              <Switch
                id={switchId}
                checked={definition.is_active}
                disabled={toggle.isPending}
                onCheckedChange={(checked) => toggle.mutate(checked)}
                aria-label={`${definition.name} active`}
              />
              <Label htmlFor={switchId} className="text-sm">
                Active
              </Label>
            </div>
            <EditDefinitionDialog definition={definition} />
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        <StepChain steps={definition.steps} />
        {error ? (
          <Alert variant="destructive" role="alert">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Key <code className="rounded bg-muted px-1 py-0.5 font-mono">{definition.key}</code> · updated{" "}
            {formatDateTime(definition.updated_at)}
          </span>
          <Link to={`/workflows/executions`} className="font-medium text-primary hover:underline">
            View executions
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

/** Workflow templates: one active definition per request type drives every execution. */
export function WorkflowsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("workflows:manage");
  const definitions = useQuery({ queryKey: queryKeys.workflows.definitions, queryFn: workflowsApi.listDefinitions });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflows"
        description="Each request type runs through a versioned template. Steps are deterministic; AI only enriches, people approve."
        actions={
          <Button asChild variant="outline">
            <Link to="/workflows/executions">
              Execution history
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </Button>
        }
      />

      {definitions.isPending ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <Skeleton key={i} className="h-40 w-full" />
          ))}
        </div>
      ) : definitions.isError ? (
        <ErrorState error={definitions.error} onRetry={() => void definitions.refetch()} />
      ) : definitions.data.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="No workflow templates"
          description="Default templates are created with the organisation. Contact an administrator if none appear."
        />
      ) : (
        <div className="space-y-4">
          {definitions.data.map((definition) => (
            <DefinitionCard key={definition.id} definition={definition} canManage={canManage} />
          ))}
        </div>
      )}
    </div>
  );
}
