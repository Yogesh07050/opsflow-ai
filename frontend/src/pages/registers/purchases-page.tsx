import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Search, ShoppingCart } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime, formatMoney, humanizeEnum } from "@/lib/format";
import { PURCHASE_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { purchasesApi, type PurchasesQuery } from "@/services/registers";
import type { PurchaseRecord, PurchaseStatus } from "@/types/api";

import { PurchaseDetailSheet } from "./components/purchase-detail-sheet";
import { NEXT_PURCHASE_STATUSES, PURCHASE_ACTION_LABELS } from "./components/purchase-status";
import { ALL, fromAll, useSearchFilter, useUrlFilters } from "./components/use-url-filters";

const PAGE_SIZE = 20;
const PURCHASE_STATUSES: readonly PurchaseStatus[] = ["APPROVED", "ORDERED", "RECEIVED", "CANCELLED"];

function isPurchaseStatus(value: string | undefined): value is PurchaseStatus {
  return value !== undefined && (PURCHASE_STATUSES as readonly string[]).includes(value);
}

interface PendingChange {
  record: PurchaseRecord;
  status: PurchaseStatus;
}

export function PurchasesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("requests:manage");
  const canSeeAll = hasPermission("purchases:view_all");
  const queryClient = useQueryClient();
  const { get, page, set, setPage } = useUrlFilters();
  const search = useSearchFilter();
  const statusFilter = get("status");

  const query: PurchasesQuery = {
    page,
    page_size: PAGE_SIZE,
    status: isPurchaseStatus(statusFilter) ? statusFilter : undefined,
    search: search.applied,
  };
  const purchases = useQuery({ queryKey: queryKeys.purchases.list(query), queryFn: () => purchasesApi.list(query) });

  const [selected, setSelected] = useState<PurchaseRecord | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);

  const changeStatus = useMutation({
    mutationFn: ({ record, status }: PendingChange) => purchasesApi.setStatus(record.id, status),
    onSuccess: async (updated) => {
      toast.success(`${updated.reference} is now ${humanizeEnum(updated.status).toLowerCase()}`);
      setPending(null);
      setSelected((current) => (current && current.id === updated.id ? updated : current));
      await queryClient.invalidateQueries({ queryKey: queryKeys.purchases.all });
      await queryClient.invalidateQueries({ queryKey: queryKeys.requests.all });
    },
    onError: (error) => toast.error(errorMessage(error, "Could not update the purchase")),
  });

  const hasFilters = Boolean(statusFilter || search.applied);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Purchases"
        description={
          canSeeAll
            ? "Approved purchase requests become records here. Ordering and payment happen outside OpsFlow; procurement records the status."
            : "Your approved purchases. Ordering and payment happen outside OpsFlow."
        }
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search.value}
                onChange={(event) => search.setValue(event.target.value)}
                placeholder="Search reference, title or vendor"
                className="pl-9"
                aria-label="Search purchases"
              />
            </div>
            <Select value={statusFilter ?? ALL} onValueChange={(value) => set({ status: fromAll(value) })}>
              <SelectTrigger className="sm:w-48" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {PURCHASE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {humanizeEnum(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {purchases.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : purchases.isError ? (
            <ErrorState error={purchases.error} onRetry={() => void purchases.refetch()} />
          ) : purchases.data.items.length === 0 ? (
            <EmptyState
              icon={ShoppingCart}
              title={hasFilters ? "No purchases match these filters" : "No purchase records yet"}
              description={
                hasFilters
                  ? "Try another status or search term."
                  : "A record is created automatically when a purchase request completes its approvals."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => set({ status: null, search: null })}>
                    Clear filters
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link to="/requests?request_type=PURCHASE">View purchase requests</Link>
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Reference</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead className="hidden md:table-cell">Vendor</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden lg:table-cell">Category</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden xl:table-cell">Approved</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {purchases.data.items.map((record) => {
                    const next = NEXT_PURCHASE_STATUSES[record.status];
                    return (
                      <TableRow key={record.id}>
                        <TableCell>
                          <button
                            type="button"
                            onClick={() => setSelected(record)}
                            className="font-mono text-sm font-medium text-foreground hover:underline"
                          >
                            {record.reference}
                          </button>
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <div className="truncate text-sm">{record.title}</div>
                          <Link to={`/requests/${record.request_id}`} className="text-xs text-primary hover:underline">
                            View request
                          </Link>
                        </TableCell>
                        <TableCell className="hidden text-sm md:table-cell">{record.vendor_name ?? "—"}</TableCell>
                        <TableCell className="text-right text-sm font-medium tabular-nums">
                          {formatMoney(record.amount, record.currency)}
                        </TableCell>
                        <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{record.category ?? "—"}</TableCell>
                        <TableCell>
                          <StatusBadge label={humanizeEnum(record.status)} tone={PURCHASE_STATUS_TONES[record.status]} />
                        </TableCell>
                        <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground xl:table-cell">
                          {formatDateTime(record.approved_at)}
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${record.reference}`}>
                                <Ellipsis className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setSelected(record)}>View details</DropdownMenuItem>
                              {canManage
                                ? next.map((status) => (
                                    <DropdownMenuItem
                                      key={status}
                                      variant={status === "CANCELLED" ? "destructive" : "default"}
                                      onSelect={() => setPending({ record, status })}
                                    >
                                      {PURCHASE_ACTION_LABELS[status]}
                                    </DropdownMenuItem>
                                  ))
                                : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {purchases.data ? (
            <PaginationControls
              page={purchases.data.page}
              pages={purchases.data.pages}
              total={purchases.data.total}
              pageSize={purchases.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      <PurchaseDetailSheet
        record={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        canManage={canManage}
        onChangeStatus={(record, status) => setPending({ record, status })}
      />

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending ? `${PURCHASE_ACTION_LABELS[pending.status]}: ${pending.record.reference}?` : ""}
        description={
          pending?.status === "CANCELLED"
            ? "The purchase record is marked cancelled. This does not cancel any order already placed with the vendor."
            : "This records what happened in your procurement system; nothing is ordered or paid from OpsFlow."
        }
        confirmLabel={pending ? PURCHASE_ACTION_LABELS[pending.status] : "Confirm"}
        destructive={pending?.status === "CANCELLED"}
        loading={changeStatus.isPending}
        onConfirm={() => {
          if (pending) changeStatus.mutate(pending);
        }}
      />
    </div>
  );
}
