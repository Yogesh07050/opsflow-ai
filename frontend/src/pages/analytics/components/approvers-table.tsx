import { EmptyState } from "@/components/common/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDuration, formatPercent } from "@/lib/format";
import type { ApproverStat } from "@/types/api";

interface ApproversTableProps {
  rows: ApproverStat[] | undefined;
  loading?: boolean;
}

/** More than a handful of numbers per approver → a table reads better than more colours. */
export function ApproversTable({ rows, loading = false }: ApproversTableProps) {
  return (
    <Card className="shadow-sm">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Decisions by approver</CardTitle>
        <CardDescription>Decided approvals in the selected period, with the share approved and the average time to decide.</CardDescription>
      </CardHeader>
      <CardContent>
        {loading || !rows ? (
          <div className="space-y-2">
            {Array.from({ length: 3 }).map((_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No decisions yet" description="Approvers appear here once they decide a request." className="py-8" />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Approver</TableHead>
                  <TableHead className="text-right">Decided</TableHead>
                  <TableHead className="text-right">Approved</TableHead>
                  <TableHead className="text-right">Rejected</TableHead>
                  <TableHead className="text-right">Approval share</TableHead>
                  <TableHead className="text-right">Avg. turnaround</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.user_id}>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.decided}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.approved}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.rejected}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {row.decided > 0 ? formatPercent(row.approved / row.decided) : "—"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatDuration(row.avg_turnaround_seconds)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
