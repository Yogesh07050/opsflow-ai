import { Link } from "react-router";

import { RoleBadge } from "@/components/common/role-badge";
import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime, formatMoney, humanizeEnum } from "@/lib/format";
import { PURCHASE_STATUS_TONES } from "@/lib/labels";
import type { PurchaseRecord, PurchaseStatus, Role } from "@/types/api";

import { NEXT_PURCHASE_STATUSES, PURCHASE_ACTION_LABELS } from "./purchase-status";

function lineTotal(item: Record<string, unknown>): string | null {
  const quantity = Number(item.quantity ?? 1);
  const unitPrice = item.unit_price === null || item.unit_price === undefined ? null : Number(item.unit_price);
  if (unitPrice === null || Number.isNaN(unitPrice) || Number.isNaN(quantity)) return null;
  return (quantity * unitPrice).toFixed(2);
}

interface PurchaseDetailSheetProps {
  record: PurchaseRecord | null;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  onChangeStatus: (record: PurchaseRecord, status: PurchaseStatus) => void;
}

export function PurchaseDetailSheet({ record, onOpenChange, canManage, onChangeStatus }: PurchaseDetailSheetProps) {
  const nextStatuses = record ? NEXT_PURCHASE_STATUSES[record.status] : [];
  return (
    <Sheet open={record !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        {record ? (
          <>
            <SheetHeader className="border-b px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle className="font-mono">{record.reference}</SheetTitle>
                <StatusBadge label={humanizeEnum(record.status)} tone={PURCHASE_STATUS_TONES[record.status]} />
              </div>
              <SheetDescription>{record.title}</SheetDescription>
            </SheetHeader>

            <ScrollArea className="min-h-0 flex-1">
              <div className="space-y-6 px-6 py-5 text-sm">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Amount</dt>
                    <dd className="mt-0.5 text-lg font-semibold tabular-nums">{formatMoney(record.amount, record.currency)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Vendor</dt>
                    <dd className="mt-0.5">{record.vendor_name ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Category</dt>
                    <dd className="mt-0.5">{record.category ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Approved at</dt>
                    <dd className="mt-0.5">{formatDateTime(record.approved_at)}</dd>
                  </div>
                  <div className="sm:col-span-2">
                    <dt className="text-xs uppercase tracking-wide text-muted-foreground">Request</dt>
                    <dd className="mt-0.5">
                      <Link to={`/requests/${record.request_id}`} className="text-primary hover:underline">
                        Open the original purchase request
                      </Link>
                    </dd>
                  </div>
                </dl>

                {record.description ? (
                  <section>
                    <h3 className="mb-1 font-semibold">Description</h3>
                    <p className="whitespace-pre-wrap text-muted-foreground">{record.description}</p>
                  </section>
                ) : null}

                <section>
                  <h3 className="mb-2 font-semibold">Line items</h3>
                  {record.line_items.length === 0 ? (
                    <p className="text-muted-foreground">No line items were provided.</p>
                  ) : (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Description</TableHead>
                            <TableHead className="w-16 text-right">Qty</TableHead>
                            <TableHead className="w-28 text-right">Unit price</TableHead>
                            <TableHead className="w-28 text-right">Total</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {record.line_items.map((item, index) => {
                            const total = lineTotal(item);
                            return (
                              <TableRow key={index}>
                                <TableCell>{String(item.description ?? "—")}</TableCell>
                                <TableCell className="text-right tabular-nums">{String(item.quantity ?? 1)}</TableCell>
                                <TableCell className="text-right tabular-nums">
                                  {item.unit_price === null || item.unit_price === undefined
                                    ? "—"
                                    : formatMoney(String(item.unit_price), record.currency)}
                                </TableCell>
                                <TableCell className="text-right tabular-nums">{total ? formatMoney(total, record.currency) : "—"}</TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                  )}
                </section>

                <section>
                  <h3 className="mb-2 font-semibold">Approval chain</h3>
                  {record.approvals.length === 0 ? (
                    <p className="text-muted-foreground">No approvals recorded.</p>
                  ) : (
                    <ol className="space-y-2">
                      {record.approvals.map((entry, index) => (
                        <li key={index} className="flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
                          <span className="text-xs text-muted-foreground">{index + 1}.</span>
                          <RoleBadge role={entry.role as Role} />
                          <span className="font-medium">{entry.name}</span>
                          {entry.decided_at ? (
                            <span className="ml-auto text-xs text-muted-foreground">{formatDateTime(String(entry.decided_at))}</span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>

                <Separator />
                <p className="text-xs text-muted-foreground">
                  Ordering and payment happen in your procurement and finance systems. OpsFlow only records the status
                  so the register stays accurate.
                </p>
              </div>
            </ScrollArea>

            {canManage && nextStatuses.length > 0 ? (
              <SheetFooter className="flex-row justify-end gap-2 border-t px-6 py-4">
                {nextStatuses.map((status) => (
                  <Button
                    key={status}
                    variant={status === "CANCELLED" ? "destructive" : "default"}
                    onClick={() => onChangeStatus(record, status)}
                  >
                    {PURCHASE_ACTION_LABELS[status]}
                  </Button>
                ))}
              </SheetFooter>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
