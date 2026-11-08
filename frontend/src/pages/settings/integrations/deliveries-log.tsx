import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Send } from "lucide-react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatRelative, humanizeEnum } from "@/lib/format";
import { DELIVERY_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { integrationsApi, type DeliveriesQuery } from "@/services/integrations";
import type { DeliveryStatus, Integration } from "@/types/api";

const PAGE_SIZE = 15;
const ALL = "all";
const STATUSES: DeliveryStatus[] = ["PENDING", "DELIVERED", "RETRYING", "FAILED"];

interface DeliveriesLogProps {
  integrations: Integration[];
}

export function DeliveriesLog({ integrations }: DeliveriesLogProps) {
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const status = params.get("delivery_status") ?? ALL;
  const page = Math.max(1, Number(params.get("delivery_page") ?? "1") || 1);

  const query: DeliveriesQuery = {
    page,
    page_size: PAGE_SIZE,
    status: status === ALL ? undefined : (status as DeliveryStatus),
  };
  const deliveries = useQuery({
    queryKey: queryKeys.integrations.deliveries(query),
    queryFn: () => integrationsApi.deliveries(query),
  });

  const names = new Map(integrations.map((integration) => [integration.id, integration.name]));

  const update = (next: Record<string, string | null>) => {
    const copy = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === "" || value === ALL) copy.delete(key);
      else copy.set(key, value);
    }
    setParams(copy, { replace: true });
  };

  const redeliver = useMutation({
    mutationFn: (deliveryId: string) => integrationsApi.redeliver(deliveryId),
    onSuccess: async (delivery) => {
      await queryClient.invalidateQueries({ queryKey: ["integrations", "deliveries"] });
      toast[delivery.status === "DELIVERED" ? "success" : "error"](
        delivery.status === "DELIVERED"
          ? `Delivered (HTTP ${delivery.response_status})`
          : `Still failing: ${delivery.error ?? humanizeEnum(delivery.status)}`,
      );
    },
    onError: (error) => toast.error(errorMessage(error, "Could not redeliver")),
  });

  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base">Webhook deliveries</CardTitle>
          <CardDescription>
            Every attempt is recorded. Failed deliveries back off and retry automatically; you can also resend one by
            hand.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <Select value={status} onValueChange={(value) => update({ delivery_status: value, delivery_page: null })}>
            <SelectTrigger className="w-44" aria-label="Filter deliveries by status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {STATUSES.map((value) => (
                <SelectItem key={value} value={value}>
                  {humanizeEnum(value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void deliveries.refetch()}
            aria-label="Refresh deliveries"
            disabled={deliveries.isFetching}
          >
            <RefreshCw className={deliveries.isFetching ? "size-4 animate-spin" : "size-4"} aria-hidden="true" />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {deliveries.isPending ? (
          <div className="space-y-3" aria-busy="true">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : deliveries.isError ? (
          <ErrorState error={deliveries.error} onRetry={() => void deliveries.refetch()} />
        ) : deliveries.data.items.length === 0 ? (
          <EmptyState
            icon={Send}
            title="No deliveries yet"
            description={
              status === ALL
                ? "Deliveries appear here as soon as a subscribed event happens or you send a test."
                : "No deliveries with this status."
            }
          />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event</TableHead>
                  <TableHead className="hidden md:table-cell">Integration</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden sm:table-cell">Attempts</TableHead>
                  <TableHead className="hidden lg:table-cell">Response</TableHead>
                  <TableHead className="hidden xl:table-cell">Next attempt</TableHead>
                  <TableHead className="hidden lg:table-cell">Delivered</TableHead>
                  <TableHead className="w-28 text-right">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {deliveries.data.items.map((delivery) => (
                  <TableRow key={delivery.id}>
                    <TableCell>
                      <div className="font-mono text-xs">{delivery.event_type}</div>
                      <div className="text-xs text-muted-foreground">{formatRelative(delivery.created_at)}</div>
                    </TableCell>
                    <TableCell className="hidden text-sm md:table-cell">
                      {names.get(delivery.integration_id) ?? <span className="text-muted-foreground">Deleted</span>}
                    </TableCell>
                    <TableCell>
                      <StatusBadge
                        label={humanizeEnum(delivery.status)}
                        tone={DELIVERY_STATUS_TONES[delivery.status]}
                        live={delivery.status === "PENDING"}
                      />
                      {delivery.error ? (
                        <div className="mt-1 max-w-xs truncate text-xs text-destructive" title={delivery.error}>
                          {delivery.error}
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="hidden text-sm tabular-nums sm:table-cell">
                      {delivery.attempts} / {delivery.max_attempts}
                    </TableCell>
                    <TableCell className="hidden text-sm lg:table-cell">
                      {delivery.response_status ? `HTTP ${delivery.response_status}` : "—"}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">
                      {delivery.next_attempt_at ? formatDateTime(delivery.next_attempt_at) : "—"}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                      {delivery.delivered_at ? formatDateTime(delivery.delivered_at) : "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      {delivery.status === "RETRYING" || delivery.status === "FAILED" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => redeliver.mutate(delivery.id)}
                          disabled={redeliver.isPending && redeliver.variables === delivery.id}
                          aria-label={`Redeliver ${delivery.event_type}`}
                        >
                          {redeliver.isPending && redeliver.variables === delivery.id ? (
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                          ) : (
                            <Send className="size-4" aria-hidden="true" />
                          )}
                          Redeliver
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {deliveries.data ? (
          <PaginationControls
            page={deliveries.data.page}
            pages={deliveries.data.pages}
            total={deliveries.data.total}
            pageSize={deliveries.data.page_size}
            onPageChange={(next) => update({ delivery_page: String(next) })}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
