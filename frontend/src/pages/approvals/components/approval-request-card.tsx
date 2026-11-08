import { ArrowUpRight } from "lucide-react";
import { Link } from "react-router";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime, formatMoney } from "@/lib/format";
import {
  PRIORITY_LABELS,
  PRIORITY_TONES,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUS_TONES,
  REQUEST_TYPE_LABELS,
} from "@/lib/labels";
import type { ApprovalRequestBrief } from "@/types/api";

import { UserCell } from "./user-cell";

/** The request this approval belongs to, with a link to the full request page (AI context lives there). */
export function ApprovalRequestCard({ request }: { request: ApprovalRequestBrief }) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="min-w-0">
          <CardDescription className="font-mono text-xs">{request.reference}</CardDescription>
          <CardTitle className="mt-1 text-base leading-snug">{request.title}</CardTitle>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to={`/requests/${request.id}`}>
            Open request
            <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        </Button>
      </CardHeader>
      <CardContent>
        <dl className="grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs text-muted-foreground">Type</dt>
            <dd className="mt-0.5 font-medium">{REQUEST_TYPE_LABELS[request.request_type]}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Request status</dt>
            <dd className="mt-0.5">
              <StatusBadge
                label={REQUEST_STATUS_LABELS[request.status]}
                tone={REQUEST_STATUS_TONES[request.status]}
              />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Priority</dt>
            <dd className="mt-0.5">
              <StatusBadge label={PRIORITY_LABELS[request.priority]} tone={PRIORITY_TONES[request.priority]} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Amount</dt>
            <dd className="mt-0.5 font-medium tabular-nums">
              {request.amount ? formatMoney(request.amount, request.currency) : "—"}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Category</dt>
            <dd className="mt-0.5 font-medium">{request.category ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Submitted</dt>
            <dd className="mt-0.5 font-medium">{formatDateTime(request.submitted_at)}</dd>
          </div>
          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-xs text-muted-foreground">Submitted by</dt>
            <dd className="mt-1">
              <UserCell user={request.submitted_by} />
            </dd>
          </div>
        </dl>
      </CardContent>
    </Card>
  );
}
