import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Ellipsis, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { RequirePermission } from "@/components/auth/protected-route";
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
import { formatDate, humanizeEnum } from "@/lib/format";
import { VENDOR_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { vendorsApi, type VendorsQuery } from "@/services/registers";
import type { Vendor, VendorStatus } from "@/types/api";

import { ALL, fromAll, useSearchFilter, useUrlFilters } from "./components/use-url-filters";
import { VendorDetailSheet } from "./components/vendor-detail-sheet";

const PAGE_SIZE = 20;
const VENDOR_STATUSES: readonly VendorStatus[] = ["ACTIVE", "INACTIVE"];

function isVendorStatus(value: string | undefined): value is VendorStatus {
  return value !== undefined && (VENDOR_STATUSES as readonly string[]).includes(value);
}

export function VendorsPage() {
  return (
    <RequirePermission permission="vendors:view">
      <Vendors />
    </RequirePermission>
  );
}

function Vendors() {
  const { hasPermission } = useAuth();
  const canManage = hasPermission("vendors:manage");
  const queryClient = useQueryClient();
  const { get, page, set, setPage } = useUrlFilters();
  const search = useSearchFilter();
  const statusFilter = get("status");

  const query: VendorsQuery = {
    page,
    page_size: PAGE_SIZE,
    status: isVendorStatus(statusFilter) ? statusFilter : undefined,
    search: search.applied,
  };
  const vendors = useQuery({ queryKey: queryKeys.vendors.list(query), queryFn: () => vendorsApi.list(query) });

  const [selected, setSelected] = useState<Vendor | null>(null);
  const [toggling, setToggling] = useState<Vendor | null>(null);

  const toggleStatus = useMutation({
    mutationFn: (vendor: Vendor) => vendorsApi.setStatus(vendor.id, vendor.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"),
    onSuccess: async (updated) => {
      toast.success(`${updated.legal_name} is now ${humanizeEnum(updated.status).toLowerCase()}`);
      setToggling(null);
      setSelected((current) => (current && current.id === updated.id ? updated : current));
      await queryClient.invalidateQueries({ queryKey: queryKeys.vendors.all });
    },
    onError: (error) => toast.error(errorMessage(error, "Could not update the vendor")),
  });

  const hasFilters = Boolean(statusFilter || search.applied);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vendors"
        description="Suppliers that completed onboarding. Deactivated vendors stay in the register for history but are flagged in new requests."
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search.value}
                onChange={(event) => search.setValue(event.target.value)}
                placeholder="Search name, registration number or e-mail"
                className="pl-9"
                aria-label="Search vendors"
              />
            </div>
            <Select value={statusFilter ?? ALL} onValueChange={(value) => set({ status: fromAll(value) })}>
              <SelectTrigger className="sm:w-44" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All vendors</SelectItem>
                {VENDOR_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {humanizeEnum(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {vendors.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : vendors.isError ? (
            <ErrorState error={vendors.error} onRetry={() => void vendors.refetch()} />
          ) : vendors.data.items.length === 0 ? (
            <EmptyState
              icon={Building2}
              title={hasFilters ? "No vendors match these filters" : "No vendors yet"}
              description={
                hasFilters
                  ? "Try another status or search term."
                  : "Vendors are added to the register when an onboarding request is approved."
              }
              action={
                hasFilters ? (
                  <Button variant="outline" onClick={() => set({ status: null, search: null })}>
                    Clear filters
                  </Button>
                ) : (
                  <Button asChild variant="outline">
                    <Link to="/requests/new?type=VENDOR_ONBOARDING">Onboard a vendor</Link>
                  </Button>
                )
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Vendor</TableHead>
                    <TableHead className="hidden md:table-cell">Registration</TableHead>
                    <TableHead className="hidden lg:table-cell">Country</TableHead>
                    <TableHead className="hidden lg:table-cell">Category</TableHead>
                    <TableHead className="hidden xl:table-cell">Contact</TableHead>
                    <TableHead className="hidden xl:table-cell">Terms</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden md:table-cell">Added</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {vendors.data.items.map((vendor) => (
                    <TableRow key={vendor.id}>
                      <TableCell className="max-w-xs">
                        <button
                          type="button"
                          onClick={() => setSelected(vendor)}
                          className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:underline"
                        >
                          {vendor.legal_name}
                        </button>
                        {vendor.trading_name ? <div className="text-xs text-muted-foreground">{vendor.trading_name}</div> : null}
                      </TableCell>
                      <TableCell className="hidden font-mono text-xs md:table-cell">{vendor.registration_number ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm lg:table-cell">{vendor.country ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">{vendor.category ?? "—"}</TableCell>
                      <TableCell className="hidden text-sm xl:table-cell">
                        <div>{vendor.contact_name ?? "—"}</div>
                        <div className="text-xs text-muted-foreground">{vendor.contact_email ?? vendor.contact_phone ?? ""}</div>
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">{vendor.payment_terms ?? "—"}</TableCell>
                      <TableCell>
                        <StatusBadge label={humanizeEnum(vendor.status)} tone={VENDOR_STATUS_TONES[vendor.status]} />
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground md:table-cell">
                        {formatDate(vendor.created_at)}
                      </TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${vendor.legal_name}`}>
                              <Ellipsis className="size-4" aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setSelected(vendor)}>View details</DropdownMenuItem>
                            {canManage ? (
                              <DropdownMenuItem
                                variant={vendor.status === "ACTIVE" ? "destructive" : "default"}
                                onSelect={() => setToggling(vendor)}
                              >
                                {vendor.status === "ACTIVE" ? "Deactivate" : "Activate"}
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {vendors.data ? (
            <PaginationControls
              page={vendors.data.page}
              pages={vendors.data.pages}
              total={vendors.data.total}
              pageSize={vendors.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      <VendorDetailSheet
        vendor={selected}
        onOpenChange={(open) => !open && setSelected(null)}
        canManage={canManage}
        onToggleStatus={(vendor) => setToggling(vendor)}
      />

      <ConfirmDialog
        open={toggling !== null}
        onOpenChange={(open) => !open && setToggling(null)}
        title={toggling ? `${toggling.status === "ACTIVE" ? "Deactivate" : "Activate"} ${toggling.legal_name}?` : ""}
        description={
          toggling?.status === "ACTIVE"
            ? "The vendor stays in the register for history. New requests naming it will be flagged by the duplicate check."
            : "The vendor becomes available again for new purchase requests."
        }
        confirmLabel={toggling?.status === "ACTIVE" ? "Deactivate" : "Activate"}
        destructive={toggling?.status === "ACTIVE"}
        loading={toggleStatus.isPending}
        onConfirm={() => {
          if (toggling) toggleStatus.mutate(toggling);
        }}
      />
    </div>
  );
}
