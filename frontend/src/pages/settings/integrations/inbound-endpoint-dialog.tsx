import { Check, Copy } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { API_BASE_URL } from "@/services/api-client";
import type { Integration } from "@/types/api";

const SIGNATURE_HEADER = "X-OpsFlow-Signature";

function inboundPath(integrationId: string): string {
  return `${API_BASE_URL}/integrations/${integrationId}/inbound`;
}

interface InboundEndpointDialogProps {
  integration: Integration | null;
  onClose: () => void;
}

function CopyField({ id, label, value }: { id: string; label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input id={id} value={value} readOnly className="font-mono text-xs" onFocus={(e) => e.currentTarget.select()} />
        <Button type="button" variant="outline" size="icon" onClick={() => void copy()} aria-label={`Copy ${label}`}>
          {copied ? <Check className="size-4" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}

/** Everything a partner needs to call us back: path, header, signature recipe, payload shape. */
export function InboundEndpointDialog({ integration, onClose }: InboundEndpointDialogProps) {
  const open = integration !== null;
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const path = integration ? inboundPath(integration.id) : "";
  const absolute = path.startsWith("http") ? path : `${origin}${path}`;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Inbound endpoint · {integration?.name}</DialogTitle>
          <DialogDescription>
            External systems can post signed notes to a request. Unsigned or stale calls are rejected with 401.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-sm">
          <CopyField id="inbound-url" label="POST URL" value={absolute} />
          <CopyField id="inbound-header" label="Signature header" value={SIGNATURE_HEADER} />
          <div className="rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
            <div>t = unix timestamp (seconds, ±5 min tolerance)</div>
            <div>v1 = hex( HMAC-SHA256( secret, t + "." + raw_body ) )</div>
            <div className="mt-2 text-muted-foreground">{SIGNATURE_HEADER}: t=1731000000,v1=9f2c…</div>
          </div>
          <div>
            <div className="mb-1 font-medium">Body</div>
            <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 font-mono text-xs">
              {JSON.stringify(
                { event: "note", request_reference: "PR-0042", message: "PO booked in ERP", external_reference: "ERP-77" },
                null,
                2,
              )}
            </pre>
            <p className="mt-2 text-xs text-muted-foreground">
              The reply is <code className="font-mono">202 {"{ accepted, request_id }"}</code>; the note appears on the
              request timeline.
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
