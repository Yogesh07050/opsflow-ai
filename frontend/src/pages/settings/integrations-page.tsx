import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, FlaskConical, Loader2, Pencil, Plug, Plus, Radio, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatRelative } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { integrationsApi } from "@/services/integrations";
import type { Integration, IntegrationTestResult } from "@/types/api";

import { AiStatusCard } from "./integrations/ai-status-card";
import { DeliveriesLog } from "./integrations/deliveries-log";
import { InboundEndpointDialog } from "./integrations/inbound-endpoint-dialog";
import { IntegrationDialog } from "./integrations/integration-dialog";
import { integrationSummary, isWebhookConfig } from "./integrations/integration-schema";

const LIST_QUERY = { page: 1, page_size: 50 };

export function IntegrationsPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("integrations:manage");

  if (!canManage) {
    return (
      <div className="space-y-6">
        <PageHeader title="Integrations" description="E-mail relay, webhooks and the AI provider." />
        <Alert>
          <AlertTitle>Administrators only</AlertTitle>
          <AlertDescription>Integrations hold credentials and signing secrets, so only admins and owners can view them.</AlertDescription>
        </Alert>
      </div>
    );
  }
  return <Integrations />;
}

function Integrations() {
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<{ open: boolean; integration: Integration | null }>({ open: false, integration: null });
  const [deleting, setDeleting] = useState<Integration | null>(null);
  const [inbound, setInbound] = useState<Integration | null>(null);
  const [testResults, setTestResults] = useState<Record<string, IntegrationTestResult>>({});

  const integrations = useQuery({
    queryKey: queryKeys.integrations.list(LIST_QUERY),
    queryFn: () => integrationsApi.list(LIST_QUERY),
  });
  const events = useQuery({ queryKey: queryKeys.integrations.events, queryFn: integrationsApi.events });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.integrations.all });

  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) => integrationsApi.update(id, { is_enabled: enabled }),
    onSuccess: async (updated) => {
      await invalidate();
      toast.success(updated.is_enabled ? `${updated.name} enabled` : `${updated.name} disabled`);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not update the integration")),
  });

  const test = useMutation({
    mutationFn: (integration: Integration) => integrationsApi.test(integration.id),
    onSuccess: async (result, integration) => {
      setTestResults((prev) => ({ ...prev, [integration.id]: result }));
      await invalidate();
      if (result.ok) toast.success(`${integration.name}: ${result.message}`);
      else toast.error(`${integration.name}: ${result.message}`);
    },
    onError: (error) => toast.error(errorMessage(error, "Test could not be run")),
  });

  const remove = useMutation({
    mutationFn: (integration: Integration) => integrationsApi.delete(integration.id),
    onSuccess: async (_, integration) => {
      setDeleting(null);
      await invalidate();
      toast.success(`${integration.name} deleted`);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not delete the integration")),
  });

  const items = integrations.data?.items ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Integrations"
        description="Send notification e-mail through your own relay and push signed events to other systems."
        actions={
          <Button onClick={() => setDialog({ open: true, integration: null })}>
            <Plus className="size-4" aria-hidden="true" />
            New integration
          </Button>
        }
      />

      <AiStatusCard />

      <Card className="shadow-sm">
        <CardHeader>
          <CardTitle className="text-base">Configured integrations</CardTitle>
          <CardDescription>
            Secrets are stored encrypted and are write-only. Use “Test” after any change — the result is recorded.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {integrations.isPending ? (
            <div className="space-y-3" aria-busy="true">
              {Array.from({ length: 3 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : integrations.isError ? (
            <ErrorState error={integrations.error} onRetry={() => void integrations.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState
              icon={Plug}
              title="No integrations yet"
              description="Add an SMTP relay so approvers get e-mail, or a webhook to notify your ERP when requests complete."
              action={
                <Button onClick={() => setDialog({ open: true, integration: null })}>
                  <Plus className="size-4" aria-hidden="true" />
                  New integration
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden md:table-cell">Configuration</TableHead>
                    <TableHead>Enabled</TableHead>
                    <TableHead className="hidden lg:table-cell">Last test</TableHead>
                    <TableHead className="w-40 text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((integration) => {
                    const result = testResults[integration.id];
                    const testing = test.isPending && test.variables?.id === integration.id;
                    return (
                      <TableRow key={integration.id}>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-medium">{integration.name}</span>
                            <Badge variant="outline" className="font-normal">
                              {integration.kind === "SMTP" ? "SMTP" : "Webhook"}
                            </Badge>
                            {integration.has_secret ? (
                              <Badge variant="secondary" className="font-normal">
                                secret set
                              </Badge>
                            ) : null}
                          </div>
                          <div className="mt-1 truncate text-xs text-muted-foreground md:hidden">
                            {integrationSummary(integration)}
                          </div>
                          {result ? (
                            <div
                              className={
                                result.ok ? "mt-1 text-xs text-emerald-700 dark:text-emerald-300" : "mt-1 text-xs text-destructive"
                              }
                              role="status"
                            >
                              Test: {result.message}
                              {result.details?.response_status ? ` (HTTP ${String(result.details.response_status)})` : ""}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden max-w-md truncate text-xs text-muted-foreground md:table-cell">
                          <span title={integrationSummary(integration)}>{integrationSummary(integration)}</span>
                        </TableCell>
                        <TableCell>
                          <Switch
                            checked={integration.is_enabled}
                            disabled={toggle.isPending && toggle.variables?.id === integration.id}
                            onCheckedChange={(checked) => toggle.mutate({ id: integration.id, enabled: checked })}
                            aria-label={`${integration.is_enabled ? "Disable" : "Enable"} ${integration.name}`}
                          />
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          {integration.last_tested_at ? (
                            <div className="flex flex-col gap-1">
                              <StatusBadge
                                label={integration.last_test_ok ? "Passed" : "Failed"}
                                tone={integration.last_test_ok ? "success" : "danger"}
                              />
                              <span className="max-w-xs truncate text-xs text-muted-foreground" title={integration.last_test_message ?? ""}>
                                {formatRelative(integration.last_tested_at)}
                                {integration.last_test_message ? ` · ${integration.last_test_message}` : ""}
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">Never tested</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => test.mutate(integration)}
                              disabled={testing}
                              aria-label={`Test ${integration.name}`}
                            >
                              {testing ? (
                                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                              ) : (
                                <FlaskConical className="size-4" aria-hidden="true" />
                              )}
                              Test
                            </Button>
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon" aria-label={`More actions for ${integration.name}`}>
                                  <Ellipsis className="size-4" aria-hidden="true" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setDialog({ open: true, integration })}>
                                  <Pencil className="size-4" aria-hidden="true" />
                                  Edit
                                </DropdownMenuItem>
                                {isWebhookConfig(integration) && integration.config.accept_inbound ? (
                                  <DropdownMenuItem onSelect={() => setInbound(integration)}>
                                    <Radio className="size-4" aria-hidden="true" />
                                    Inbound endpoint
                                  </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(integration)}>
                                  <Trash2 className="size-4" aria-hidden="true" />
                                  Delete
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <DeliveriesLog integrations={items} />

      <IntegrationDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((prev) => ({ ...prev, open }))}
        integration={dialog.integration}
        events={events.data ?? []}
      />
      <InboundEndpointDialog integration={inbound} onClose={() => setInbound(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? undefined : setDeleting(null))}
        title={`Delete ${deleting?.name ?? "integration"}?`}
        description="Pending deliveries will stop and the secret is destroyed. This cannot be undone."
        confirmLabel="Delete"
        destructive
        loading={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting);
        }}
      />
    </div>
  );
}
