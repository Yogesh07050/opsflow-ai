import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { formatDateTime, humanizeEnum } from "@/lib/format";
import { VENDOR_STATUS_TONES } from "@/lib/labels";
import type { Vendor } from "@/types/api";

function Field({ label, value, className }: { label: string; value: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 break-words text-sm text-foreground">{value ?? "—"}</dd>
    </div>
  );
}

function safeHref(website: string): string | null {
  try {
    const url = new URL(website.includes("://") ? website : `https://${website}`);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

interface VendorDetailSheetProps {
  vendor: Vendor | null;
  onOpenChange: (open: boolean) => void;
  canManage: boolean;
  onToggleStatus: (vendor: Vendor) => void;
}

export function VendorDetailSheet({ vendor, onOpenChange, canManage, onToggleStatus }: VendorDetailSheetProps) {
  const website = vendor?.website ? safeHref(vendor.website) : null;
  return (
    <Sheet open={vendor !== null} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-xl">
        {vendor ? (
          <>
            <SheetHeader className="border-b px-6 py-5">
              <div className="flex flex-wrap items-center gap-2">
                <SheetTitle>{vendor.legal_name}</SheetTitle>
                <StatusBadge label={humanizeEnum(vendor.status)} tone={VENDOR_STATUS_TONES[vendor.status]} />
              </div>
              <SheetDescription>
                {vendor.trading_name ? `Trading as ${vendor.trading_name} · ` : ""}
                {vendor.category ?? "Uncategorised"}
              </SheetDescription>
            </SheetHeader>

            <ScrollArea className="min-h-0 flex-1">
              <dl className="grid gap-4 px-6 py-5 sm:grid-cols-2">
                <Field label="Registration number" value={vendor.registration_number} />
                <Field label="Tax id" value={vendor.tax_id} />
                <Field label="Country" value={vendor.country} />
                <Field label="Payment terms" value={vendor.payment_terms} />
                <Field label="Contact" value={vendor.contact_name} />
                <Field
                  label="E-mail"
                  value={vendor.contact_email ? <a href={`mailto:${vendor.contact_email}`} className="text-primary hover:underline">{vendor.contact_email}</a> : null}
                />
                <Field label="Phone" value={vendor.contact_phone} />
                <Field
                  label="Website"
                  value={
                    website ? (
                      <a href={website} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                        {vendor.website}
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    ) : (
                      vendor.website
                    )
                  }
                />
                <Field label="Address" value={vendor.address ? <span className="whitespace-pre-wrap">{vendor.address}</span> : null} className="sm:col-span-2" />
                {typeof vendor.details.services_description === "string" ? (
                  <Field label="Services" value={vendor.details.services_description} className="sm:col-span-2" />
                ) : null}
                <Field
                  label="Onboarded via"
                  value={
                    vendor.source_request_id ? (
                      <Link to={`/requests/${vendor.source_request_id}`} className="text-primary hover:underline">
                        Open the onboarding request
                      </Link>
                    ) : (
                      "Created directly"
                    )
                  }
                />
                <Field label="Added" value={formatDateTime(vendor.created_at)} />
              </dl>
            </ScrollArea>

            {canManage ? (
              <SheetFooter className="flex-row justify-end border-t px-6 py-4">
                <Button variant={vendor.status === "ACTIVE" ? "destructive" : "default"} onClick={() => onToggleStatus(vendor)}>
                  {vendor.status === "ACTIVE" ? "Deactivate vendor" : "Activate vendor"}
                </Button>
              </SheetFooter>
            ) : null}
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
