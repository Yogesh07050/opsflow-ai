import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Receipt, Search, Wallet } from "lucide-react";
import { useId, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatDate, formatDateTime, formatMoney, humanizeEnum } from "@/lib/format";
import { EXPENSE_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { expensesApi, type ExpensesQuery } from "@/services/registers";
import type { Expense, ExpenseStatus } from "@/types/api";

import { ALL, fromAll, useSearchFilter, useUrlFilters } from "./components/use-url-filters";

const PAGE_SIZE = 20;
const EXPENSE_STATUSES: readonly ExpenseStatus[] = ["RECORDED", "REIMBURSED"];

function isExpenseStatus(value: string | undefined): value is ExpenseStatus {
  return value !== undefined && (EXPENSE_STATUSES as readonly string[]).includes(value);
}

function TotalTile({
  icon: Icon,
  label,
  count,
  amount,
  currency,
  loading,
}: {
  icon: typeof Wallet;
  label: string;
  count: number | undefined;
  amount: string | undefined;
  currency: string;
  loading: boolean;
}) {
  return (
    <Card className="shadow-sm">
      <CardContent className="flex items-start gap-4 pt-6">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
          <Icon className="size-5" aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-sm text-muted-foreground">{label}</div>
          {loading ? (
            <Skeleton className="mt-1 h-7 w-24" />
          ) : (
            <div className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight">
              {amount === undefined ? "—" : formatMoney(amount, currency)}
            </div>
          )}
          {!loading ? (
            <div className="mt-1 text-xs text-muted-foreground">
              {count === undefined ? "No expenses" : `${count} ${count === 1 ? "expense" : "expenses"}`}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}

export function ExpensesPage() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("requests:manage");
  const canSeeAll = hasPermission("expenses:view_all");
  const queryClient = useQueryClient();
  const { get, page, set, setPage } = useUrlFilters();
  const search = useSearchFilter();
  const fromId = useId();
  const toId = useId();

  const statusFilter = get("status");
  const dateFrom = get("date_from") ?? "";
  const dateTo = get("date_to") ?? "";

  const query: ExpensesQuery = {
    page,
    page_size: PAGE_SIZE,
    status: isExpenseStatus(statusFilter) ? statusFilter : undefined,
    search: search.applied,
    date_from: dateFrom || undefined,
    date_to: dateTo || undefined,
  };
  const expenses = useQuery({ queryKey: queryKeys.expenses.list(query), queryFn: () => expensesApi.list(query) });
  const totals = useQuery({ queryKey: queryKeys.expenses.totals, queryFn: expensesApi.totals });

  const [reimbursing, setReimbursing] = useState<Expense | null>(null);

  const markReimbursed = useMutation({
    mutationFn: (expense: Expense) => expensesApi.markReimbursed(expense.id),
    onSuccess: async (updated) => {
      toast.success(`${updated.reference} marked as reimbursed`);
      setReimbursing(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all });
    },
    onError: async (error) => {
      toast.error(errorMessage(error, "Could not update the expense"));
      setReimbursing(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.expenses.all });
    },
  });

  // Totals are plain sums; expenses are claimed in the organisation's policy currency.
  const currency = expenses.data?.items[0]?.currency ?? "USD";
  const hasFilters = Boolean(statusFilter || search.applied || dateFrom || dateTo);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        description={
          canSeeAll
            ? "Approved expense claims. Reimbursement is paid through payroll or finance; finance records it here."
            : "Your approved expense claims. Reimbursement is paid through payroll or finance."
        }
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <TotalTile
          icon={Wallet}
          label="Recorded, awaiting reimbursement"
          count={totals.data?.RECORDED?.count}
          amount={totals.data?.RECORDED?.amount}
          currency={currency}
          loading={totals.isPending}
        />
        <TotalTile
          icon={BadgeCheck}
          label="Reimbursed"
          count={totals.data?.REIMBURSED?.count}
          amount={totals.data?.REIMBURSED?.amount}
          currency={currency}
          loading={totals.isPending}
        />
      </div>
      {totals.isError ? <ErrorState title="Totals unavailable" error={totals.error} onRetry={() => void totals.refetch()} /> : null}

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-3 lg:grid-cols-[1fr_12rem_10rem_10rem]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search.value}
                onChange={(event) => search.setValue(event.target.value)}
                placeholder="Search merchant or reference"
                className="pl-9"
                aria-label="Search expenses"
              />
            </div>
            <Select value={statusFilter ?? ALL} onValueChange={(value) => set({ status: fromAll(value) })}>
              <SelectTrigger aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {EXPENSE_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {humanizeEnum(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="flex items-center gap-2">
              <Label htmlFor={fromId} className="sr-only">
                From date
              </Label>
              <Input id={fromId} type="date" value={dateFrom} onChange={(event) => set({ date_from: event.target.value || null })} aria-label="From date" />
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor={toId} className="sr-only">
                To date
              </Label>
              <Input id={toId} type="date" value={dateTo} onChange={(event) => set({ date_to: event.target.value || null })} aria-label="To date" />
            </div>
          </div>

          {expenses.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : expenses.isError ? (
            <ErrorState error={expenses.error} onRetry={() => void expenses.refetch()} />
          ) : expenses.data.items.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title={hasFilters ? "No expenses match these filters" : "No expenses recorded yet"}
              description={
                hasFilters
                  ? "Try another status, date range or search term."
                  : "An expense appears here once its claim has been approved."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => set({ status: null, search: null, date_from: null, date_to: null })}>
                    Clear filters
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link to="/requests/new?type=EXPENSE">Claim an expense</Link>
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
                    <TableHead>Merchant</TableHead>
                    <TableHead className="hidden md:table-cell">Date</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden lg:table-cell">Category</TableHead>
                    <TableHead className="hidden xl:table-cell">Payment</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Links</TableHead>
                    {canManage ? <TableHead className="w-40 text-right">Reimbursement</TableHead> : null}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {expenses.data.items.map((expense) => (
                    <TableRow key={expense.id}>
                      <TableCell className="font-mono text-sm font-medium">{expense.reference}</TableCell>
                      <TableCell className="text-sm">{expense.merchant}</TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground md:table-cell">
                        {formatDate(expense.expense_date)}
                      </TableCell>
                      <TableCell className="text-right text-sm font-medium tabular-nums">
                        {formatMoney(expense.amount, expense.currency)}
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{expense.category ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">{expense.payment_method ?? "—"}</TableCell>
                      <TableCell>
                        <StatusBadge label={humanizeEnum(expense.status)} tone={EXPENSE_STATUS_TONES[expense.status]} />
                        {expense.reimbursed_at ? (
                          <div className="mt-1 text-xs text-muted-foreground">{formatDateTime(expense.reimbursed_at)}</div>
                        ) : null}
                      </TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">
                        <div className="flex flex-col gap-0.5">
                          <Link to={`/requests/${expense.request_id}`} className="text-primary hover:underline">
                            Request
                          </Link>
                          {expense.receipt_document_id ? (
                            <Link to={`/documents?request_id=${expense.request_id}`} className="text-primary hover:underline">
                              Receipt
                            </Link>
                          ) : (
                            <span className="text-xs text-muted-foreground">No receipt</span>
                          )}
                        </div>
                      </TableCell>
                      {canManage ? (
                        <TableCell className="text-right">
                          {expense.status === "RECORDED" ? (
                            <Button variant="outline" size="sm" onClick={() => setReimbursing(expense)}>
                              <BadgeCheck className="size-4" aria-hidden="true" />
                              Mark reimbursed
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">Done</span>
                          )}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {expenses.data ? (
            <PaginationControls
              page={expenses.data.page}
              pages={expenses.data.pages}
              total={expenses.data.total}
              pageSize={expenses.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={reimbursing !== null}
        onOpenChange={(open) => !open && setReimbursing(null)}
        title={reimbursing ? `Mark ${reimbursing.reference} as reimbursed?` : ""}
        description={
          reimbursing
            ? `${formatMoney(reimbursing.amount, reimbursing.currency)} to ${reimbursing.merchant}. This only records that finance has paid it back; no money moves through OpsFlow.`
            : undefined
        }
        confirmLabel="Mark reimbursed"
        loading={markReimbursed.isPending}
        onConfirm={() => {
          if (reimbursing) markReimbursed.mutate(reimbursing);
        }}
      />
    </div>
  );
}
