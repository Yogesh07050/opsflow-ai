import { ClipboardList } from "lucide-react";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDate, formatMoney, humanizeEnum } from "@/lib/format";
import type { LineItem, OperationRequest } from "@/types/api";

const MONEY_FIELDS = new Set(["estimated_amount", "amount", "tax_amount"]);
const DATE_FIELDS = new Set(["needed_by", "expense_date"]);
const LONG_FIELDS = new Set(["business_justification", "notes", "services_description", "address"]);
const ORDER = [
  "estimated_amount",
  "amount",
  "tax_amount",
  "currency",
  "category",
  "merchant",
  "expense_date",
  "payment_method",
  "vendor_name",
  "needed_by",
  "legal_name",
  "trading_name",
  "registration_number",
  "tax_id",
  "country",
  "contact_name",
  "contact_email",
  "contact_phone",
  "website",
  "payment_terms",
  "address",
  "business_justification",
  "services_description",
  "notes",
];

function formatValue(key: string, value: unknown, currency: string | null): string {
  if (value === null || value === undefined || value === "") return "—";
  if (MONEY_FIELDS.has(key)) return formatMoney(String(value), currency ?? "USD");
  if (DATE_FIELDS.has(key)) return formatDate(String(value));
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** The structured business data the submitter entered, rendered per request type. */
export function RequestDataCard({ request }: { request: OperationRequest }) {
  const data = request.data;
  const currency = typeof data.currency === "string" ? data.currency : request.currency;
  const keys = Object.keys(data)
    .filter((key) => key !== "items")
    .sort((a, b) => {
      const ia = ORDER.indexOf(a);
      const ib = ORDER.indexOf(b);
      return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
    });
  const items = Array.isArray(data.items) ? (data.items as LineItem[]) : [];

  return (
    <Card className="shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ClipboardList className="size-4 text-primary" aria-hidden="true" />
          Request details
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
          {keys.map((key) => (
            <div key={key} className={LONG_FIELDS.has(key) ? "sm:col-span-2" : undefined}>
              <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{humanizeEnum(key)}</dt>
              <dd className={LONG_FIELDS.has(key) ? "mt-0.5 whitespace-pre-wrap" : "mt-0.5 break-words font-medium"}>
                {formatValue(key, data[key], currency)}
              </dd>
            </div>
          ))}
        </dl>
        {items.length > 0 ? (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead className="w-24 text-right">Qty</TableHead>
                  <TableHead className="w-32 text-right">Unit price</TableHead>
                  <TableHead className="w-32 text-right">Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item, index) => {
                  const quantity = Number(item.quantity);
                  const unit = item.unit_price === null || item.unit_price === undefined ? null : Number(item.unit_price);
                  const total = unit !== null && !Number.isNaN(unit) && !Number.isNaN(quantity) ? unit * quantity : null;
                  return (
                    <TableRow key={`${item.description}-${index}`}>
                      <TableCell>{item.description}</TableCell>
                      <TableCell className="text-right tabular-nums">{item.quantity}</TableCell>
                      <TableCell className="text-right tabular-nums">{unit === null ? "—" : formatMoney(unit, currency)}</TableCell>
                      <TableCell className="text-right tabular-nums">{total === null ? "—" : formatMoney(total, currency)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
