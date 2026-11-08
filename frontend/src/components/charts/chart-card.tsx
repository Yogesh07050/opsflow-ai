import { BarChart3, Table2 } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface TableColumn {
  header: string;
  /** Right-align numeric columns and use tabular figures. */
  numeric?: boolean;
}

export interface ChartTableView {
  columns: TableColumn[];
  rows: (string | number)[][];
}

interface ChartCardProps {
  title: string;
  description?: string;
  /** Plain-language summary read by assistive tech (the chart itself is `role="img"`). */
  summary: string;
  /** The WCAG-clean twin: every value in the chart, as a table. */
  table: ChartTableView;
  /** Legend / controls rendered between the header and the plot. */
  legend?: ReactNode;
  loading?: boolean;
  /** Hold the previous render at reduced opacity while new data loads. */
  refetching?: boolean;
  empty?: boolean;
  emptyMessage?: string;
  children: ReactNode;
  className?: string;
  /** Height of the plot area incl. axis band. */
  height?: number;
}

/**
 * Frame for every chart: title, optional legend, the plot (`role="img"` + summary) and a
 * table view toggle, so no value is reachable only through colour or hover.
 */
export function ChartCard({
  title,
  description,
  summary,
  table,
  legend,
  loading = false,
  refetching = false,
  empty = false,
  emptyMessage = "No data for this period.",
  children,
  className,
  height = 260,
}: ChartCardProps) {
  const [view, setView] = useState<"chart" | "table">("chart");
  const titleId = useId();

  return (
    <Card className={cn("shadow-sm", className)}>
      <CardHeader className="flex flex-row items-start justify-between gap-3 pb-2">
        <div className="min-w-0">
          <CardTitle id={titleId} className="text-base">
            {title}
          </CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {!loading && !empty ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="shrink-0"
            aria-pressed={view === "table"}
            onClick={() => setView(view === "chart" ? "table" : "chart")}
          >
            {view === "chart" ? (
              <>
                <Table2 className="size-4" aria-hidden="true" />
                Table
              </>
            ) : (
              <>
                <BarChart3 className="size-4" aria-hidden="true" />
                Chart
              </>
            )}
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="viz-root" data-refetching={refetching ? "true" : undefined}>
        {loading ? (
          <Skeleton className="w-full" style={{ height }} />
        ) : empty ? (
          <EmptyState title="Nothing to chart yet" description={emptyMessage} className="py-8" />
        ) : view === "table" ? (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-labelledby={titleId}>
              <TableHeader>
                <TableRow>
                  {table.columns.map((column) => (
                    <TableHead key={column.header} className={column.numeric ? "text-right" : undefined}>
                      {column.header}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {table.rows.map((row, index) => (
                  <TableRow key={index}>
                    {row.map((cell, cellIndex) => (
                      <TableCell
                        key={cellIndex}
                        className={table.columns[cellIndex]?.numeric ? "text-right tabular-nums" : undefined}
                      >
                        {cell}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : (
          <>
            {legend}
            <div role="img" aria-label={summary} style={{ height }} className="w-full">
              {children}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
