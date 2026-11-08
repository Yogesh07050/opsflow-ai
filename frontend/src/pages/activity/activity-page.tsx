import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/hooks/use-auth";
import { formatDateTime, humanizeEventType } from "@/lib/format";
import { queryKeys } from "@/lib/query-keys";
import { auditApi } from "@/services/audit";

const PAGE_SIZE = 20;
const ALL = "all";

/** Event families the backend emits (kept in sync with `AuditEvent`); the filter is a prefix match server-side. */
const EVENT_TYPES = [
  "ai.extraction_completed",
  "ai.ping_executed",
  "ai.processing_failed",
  "ai.processing_started",
  "approval.cancelled",
  "approval.commented",
  "approval.granted",
  "approval.information_requested",
  "approval.rejected",
  "approval.requested",
  "document.deleted",
  "document.processed",
  "document.processing_failed",
  "document.processing_started",
  "document.uploaded",
  "expense.recorded",
  "expense.updated",
  "integration.created",
  "integration.deleted",
  "integration.executed",
  "integration.tested",
  "integration.updated",
  "integration.webhook_delivered",
  "integration.webhook_failed",
  "integration.webhook_received",
  "notification.email_failed",
  "notification.sent",
  "organization.created",
  "organization.invitation_accepted",
  "organization.invitation_revoked",
  "organization.member_invited",
  "organization.member_removed",
  "organization.member_role_changed",
  "organization.policies_updated",
  "organization.updated",
  "purchase.record_created",
  "purchase.record_updated",
  "request.cancelled",
  "request.completed",
  "request.created",
  "request.failed",
  "request.information_requested",
  "request.resubmitted",
  "request.status_changed",
  "request.submitted",
  "request.updated",
  "request.validation_failed",
  "request.validation_passed",
  "user.logged_in",
  "user.logged_out",
  "user.login_failed",
  "user.registered",
  "user.switched_organization",
  "user.token_reuse_detected",
  "vendor.created",
  "vendor.updated",
  "workflow.cancelled",
  "workflow.completed",
  "workflow.definition_updated",
  "workflow.failed",
  "workflow.retried",
  "workflow.started",
  "workflow.step_completed",
  "workflow.step_failed",
  "workflow.waiting",
] as const;

function summarizeDetails(details: Record<string, unknown>): string {
  const parts = Object.entries(details)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== "object")
    .slice(0, 4)
    .map(([key, value]) => `${key}: ${String(value)}`);
  return parts.join(" · ");
}

export function ActivityPage() {
  const { hasPermission } = useAuth();
  const canSeeAll = hasPermission("audit:view");
  const [page, setPage] = useState(1);
  const [eventType, setEventType] = useState<string>(ALL);

  const query = { page, page_size: PAGE_SIZE, event_type: eventType === ALL ? undefined : eventType };
  const logs = useQuery({ queryKey: queryKeys.audit(query), queryFn: () => auditApi.list(query) });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Activity"
        description={
          canSeeAll
            ? "Every recorded event in this organisation, newest first."
            : "Events you performed in this organisation, newest first."
        }
        actions={
          <Select
            value={eventType}
            onValueChange={(value) => {
              setEventType(value);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-56" aria-label="Filter by event type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All events</SelectItem>
              {EVENT_TYPES.map((type) => (
                <SelectItem key={type} value={type}>
                  {humanizeEventType(type)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        }
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          {logs.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : logs.isError ? (
            <ErrorState error={logs.error} onRetry={() => void logs.refetch()} />
          ) : logs.data.items.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No events recorded"
              description={
                eventType === ALL
                  ? "Actions such as sign-ins, invitations and settings changes will appear here."
                  : "No events of this type yet. Try another filter."
              }
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-44">When</TableHead>
                    <TableHead>Event</TableHead>
                    <TableHead className="hidden md:table-cell">Actor</TableHead>
                    <TableHead className="hidden lg:table-cell">Entity</TableHead>
                    <TableHead className="hidden xl:table-cell">Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {logs.data.items.map((entry) => (
                    <TableRow key={entry.id}>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                        {formatDateTime(entry.created_at)}
                      </TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{humanizeEventType(entry.event_type)}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{entry.event_type}</div>
                      </TableCell>
                      <TableCell className="hidden text-sm md:table-cell">
                        {entry.actor ? (
                          <div>
                            <div>{entry.actor.full_name}</div>
                            <div className="text-xs text-muted-foreground">{entry.actor.email}</div>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">System</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden lg:table-cell">
                        <Badge variant="outline" className="font-normal">
                          {entry.entity_type}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden max-w-md truncate text-xs text-muted-foreground xl:table-cell">
                        {summarizeDetails(entry.details) || "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {logs.data ? (
            <PaginationControls
              page={logs.data.page}
              pages={logs.data.pages}
              total={logs.data.total}
              pageSize={logs.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
