import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Inbox, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatMoney, formatRelative } from "@/lib/format";
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_TONES,
  REQUEST_TYPE_LABELS,
  REQUEST_TYPE_SHORT,
} from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { operationsApi, type RequestsQuery } from "@/services/operations";
import {
  REQUEST_PRIORITIES,
  REQUEST_STATUSES,
  REQUEST_TYPES,
  type RequestPriority,
  type RequestStatus,
  type RequestType,
} from "@/types/api";

const PAGE_SIZE = 20;
const ALL = "all";
const LIVE_STATUSES: RequestStatus[] = ["SUBMITTED", "PROCESSING", "VALIDATING"];

function isRequestType(value: string | null): value is RequestType {
  return (REQUEST_TYPES as readonly string[]).includes(value ?? "");
}
function isStatus(value: string | null): value is RequestStatus {
  return (REQUEST_STATUSES as readonly string[]).includes(value ?? "");
}
function isPriority(value: string | null): value is RequestPriority {
  return (REQUEST_PRIORITIES as readonly string[]).includes(value ?? "");
}

/** All requests the caller may see, with filters kept in the URL so views are shareable. */
export function RequestsPage() {
  const navigate = useNavigate();
  const { hasPermission } = useAuth();
  const canSeeAll = hasPermission("requests:view_all");
  const [params, setParams] = useSearchParams();

  const typeParam = params.get("type");
  const statusParam = params.get("status");
  const priorityParam = params.get("priority");
  const search = params.get("search") ?? "";
  const mine = params.get("mine") === "true";
  const page = Math.max(1, Number(params.get("page") ?? "1") || 1);
  const [searchInput, setSearchInput] = useState(search);

  useEffect(() => setSearchInput(search), [search]);

  const update = (patch: Record<string, string | null>, resetPage = true) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "" || value === ALL) next.delete(key);
      else next.set(key, value);
    }
    if (resetPage) next.delete("page");
    setParams(next, { replace: true });
  };

  // Debounce the search box into the URL.
  useEffect(() => {
    if (searchInput === search) return;
    const handle = setTimeout(() => update({ search: searchInput.trim() || null }), 350);
    return () => clearTimeout(handle);
  }, [searchInput]);

  const query = useMemo<RequestsQuery>(
    () => ({
      page,
      page_size: PAGE_SIZE,
      request_type: isRequestType(typeParam) ? typeParam : undefined,
      status: isStatus(statusParam) ? statusParam : undefined,
      priority: isPriority(priorityParam) ? priorityParam : undefined,
      search: search || undefined,
      mine: canSeeAll && mine ? true : undefined,
    }),
    [page, typeParam, statusParam, priorityParam, search, mine, canSeeAll],
  );

  const requests = useQuery({
    queryKey: queryKeys.requests.list(query),
    queryFn: () => operationsApi.list(query),
    refetchInterval: (q) => (q.state.data?.items.some((item) => LIVE_STATUSES.includes(item.status)) ? 5000 : false),
  });

  const hasFilters = Boolean(typeParam || statusParam || priorityParam || search || mine);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Requests"
        description={
          canSeeAll
            ? "Purchase requests, expense claims and vendor onboardings across the organisation."
            : "Your purchase requests, expense claims and vendor onboardings."
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus className="size-4" aria-hidden="true" />
                New request
                <ChevronDown className="size-4 opacity-70" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {REQUEST_TYPES.map((type) => (
                <DropdownMenuItem key={type} asChild>
                  <Link to={`/requests/new?type=${type}`}>{REQUEST_TYPE_LABELS[type]}</Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          <div className="grid gap-3 md:grid-cols-[1fr_repeat(3,10rem)] xl:grid-cols-[1fr_repeat(3,11rem)_auto]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden="true" />
              <Input
                aria-label="Search requests"
                placeholder="Search by reference or title"
                className="pl-8"
                value={searchInput}
                onChange={(event) => setSearchInput(event.target.value)}
              />
            </div>
            <Select value={typeParam ?? ALL} onValueChange={(value) => update({ type: value })}>
              <SelectTrigger aria-label="Filter by type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All types</SelectItem>
                {REQUEST_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {REQUEST_TYPE_LABELS[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusParam ?? ALL} onValueChange={(value) => update({ status: value })}>
              <SelectTrigger aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {REQUEST_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {REQUEST_STATUS_LABELS[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={priorityParam ?? ALL} onValueChange={(value) => update({ priority: value })}>
              <SelectTrigger aria-label="Filter by priority">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All priorities</SelectItem>
                {REQUEST_PRIORITIES.map((priority) => (
                  <SelectItem key={priority} value={priority}>
                    {PRIORITY_LABELS[priority]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {canSeeAll ? (
              <div className="flex items-center gap-2 md:col-span-4 xl:col-span-1">
                <Switch id="mine-only" checked={mine} onCheckedChange={(checked) => update({ mine: checked ? "true" : null })} />
                <Label htmlFor="mine-only" className="text-sm">
                  Only mine
                </Label>
              </div>
            ) : null}
          </div>

          {requests.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-11 w-full" />
              ))}
            </div>
          ) : requests.isError ? (
            <ErrorState error={requests.error} onRetry={() => void requests.refetch()} />
          ) : requests.data.items.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={hasFilters ? "No requests match these filters" : "No requests yet"}
              description={
                hasFilters
                  ? "Try widening the search or clearing a filter."
                  : "Start with a purchase request, an expense claim or a vendor onboarding."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                    Clear filters
                  </Button>
                ) : (
                  <Button asChild>
                    <Link to="/requests/new">
                      <Plus className="size-4" aria-hidden="true" />
                      New request
                    </Link>
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">Reference</TableHead>
                    <TableHead>Title</TableHead>
                    <TableHead className="hidden md:table-cell">Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Priority</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="hidden xl:table-cell">Submitted by</TableHead>
                    <TableHead className="hidden md:table-cell">Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.data.items.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      onClick={() => navigate(`/requests/${item.id}`)}
                      data-testid="request-row"
                    >
                      <TableCell className="font-mono text-xs">
                        <Link to={`/requests/${item.id}`} className="hover:underline" onClick={(event) => event.stopPropagation()}>
                          {item.reference}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-[20rem]">
                        <div className="truncate font-medium">{item.title}</div>
                        <div className="text-xs text-muted-foreground md:hidden">{REQUEST_TYPE_SHORT[item.request_type]}</div>
                      </TableCell>
                      <TableCell className="hidden md:table-cell">{REQUEST_TYPE_SHORT[item.request_type]}</TableCell>
                      <TableCell>
                        <StatusBadge
                          label={REQUEST_STATUS_LABELS[item.status]}
                          tone={REQUEST_STATUS_TONES[item.status]}
                          live={LIVE_STATUSES.includes(item.status)}
                        />
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <StatusBadge label={PRIORITY_LABELS[item.priority]} tone={PRIORITY_TONES[item.priority]} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{item.amount ? formatMoney(item.amount, item.currency) : "—"}</TableCell>
                      <TableCell className="hidden xl:table-cell">
                        <div className="text-sm">{item.submitted_by.full_name}</div>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground md:table-cell">
                        {formatRelative(item.updated_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {requests.data ? (
            <PaginationControls
              page={requests.data.page}
              pages={requests.data.pages}
              total={requests.data.total}
              pageSize={requests.data.page_size}
              onPageChange={(next) => update({ page: String(next) }, false)}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
