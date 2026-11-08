import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Download, Ellipsis, Eye, FileText, RefreshCw, Search, Trash2, X } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/common/page-header";
import { PaginationControls } from "@/components/common/pagination-controls";
import { StatusBadge } from "@/components/common/status-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/hooks/use-auth";
import { formatBytes, formatDateTime } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS, PROCESSING_STATUS_LABELS, PROCESSING_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { ALL, fromAll, useSearchFilter, useUrlFilters } from "@/pages/registers/components/use-url-filters";
import { errorMessage } from "@/services/api-client";
import { documentsApi, type DocumentsQuery } from "@/services/documents";
import { DOCUMENT_TYPES, type Document, type DocumentType, type ProcessingStatus } from "@/types/api";

import { DocumentAnalysisSheet } from "./components/document-analysis-sheet";
import { downloadDocument } from "./components/download";
import { UploadDocumentDialog } from "./components/upload-document-dialog";

const PAGE_SIZE = 20;
const PROCESSING_STATUSES: readonly ProcessingStatus[] = ["uploaded", "queued", "processing", "completed", "failed", "needs_review"];
const IN_FLIGHT: readonly ProcessingStatus[] = ["uploaded", "queued", "processing"];

function isDocumentType(value: string | undefined): value is DocumentType {
  return value !== undefined && (DOCUMENT_TYPES as readonly string[]).includes(value);
}
function isProcessingStatus(value: string | undefined): value is ProcessingStatus {
  return value !== undefined && (PROCESSING_STATUSES as readonly string[]).includes(value);
}

export function DocumentsPage() {
  const { user, hasPermission } = useAuth();
  const canSeeAll = hasPermission("documents:view_all");
  const queryClient = useQueryClient();
  const { get, page, set, setPage } = useUrlFilters();
  const search = useSearchFilter();

  const typeFilter = get("document_type");
  const statusFilter = get("processing_status");
  const requestId = get("request_id");

  const query: DocumentsQuery = {
    page,
    page_size: PAGE_SIZE,
    document_type: isDocumentType(typeFilter) ? typeFilter : undefined,
    processing_status: isProcessingStatus(statusFilter) ? statusFilter : undefined,
    search: search.applied,
    request_id: requestId,
  };

  const documents = useQuery({
    queryKey: queryKeys.documents.list(query),
    queryFn: () => documentsApi.list(query),
    refetchInterval: (state) =>
      state.state.data?.items.some((d) => IN_FLIGHT.includes(d.processing_status)) ? 3000 : false,
  });

  const [viewing, setViewing] = useState<Document | null>(null);
  const [deleting, setDeleting] = useState<Document | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });

  const reprocess = useMutation({
    mutationFn: (id: string) => documentsApi.reprocess(id),
    onSuccess: async (doc) => {
      toast.success(`Re-processing ${doc.original_filename}`);
      await invalidate();
    },
    onError: (error) => toast.error(errorMessage(error, "Could not re-process the document")),
  });

  const remove = useMutation({
    mutationFn: (id: string) => documentsApi.delete(id),
    onSuccess: async () => {
      toast.success("Document deleted");
      setDeleting(null);
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: queryKeys.requests.all });
    },
    onError: (error) => toast.error(errorMessage(error, "Could not delete the document")),
  });

  const handleDownload = async (doc: Document) => {
    setDownloadingId(doc.id);
    try {
      await downloadDocument(doc.id, doc.original_filename);
    } catch (error) {
      toast.error(errorMessage(error, "Could not download the file"));
    } finally {
      setDownloadingId(null);
    }
  };

  const canManage = (doc: Document) => canSeeAll || doc.uploaded_by.id === user?.id;
  const hasFilters = Boolean(typeFilter || statusFilter || search.applied || requestId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description={
          canSeeAll
            ? "Every uploaded quotation, receipt, invoice and registration, with what the pipeline extracted."
            : "Files you uploaded, with what the pipeline extracted from them."
        }
        actions={<UploadDocumentDialog defaultRequestId={requestId ?? ""} />}
      />

      <Card className="shadow-sm">
        <CardContent className="space-y-4 pt-6">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                value={search.value}
                onChange={(event) => search.setValue(event.target.value)}
                placeholder="Search by file name"
                className="pl-9"
                aria-label="Search documents"
              />
            </div>
            <Select value={typeFilter ?? ALL} onValueChange={(value) => set({ document_type: fromAll(value) })}>
              <SelectTrigger className="lg:w-52" aria-label="Filter by document type">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All types</SelectItem>
                {DOCUMENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>
                    {DOCUMENT_TYPE_LABELS[type]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter ?? ALL} onValueChange={(value) => set({ processing_status: fromAll(value) })}>
              <SelectTrigger className="lg:w-48" aria-label="Filter by processing status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {PROCESSING_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {PROCESSING_STATUS_LABELS[status]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {requestId ? (
            <div className="flex items-center gap-2 text-sm">
              <Badge variant="secondary" className="gap-1 font-normal">
                Filtered by request
                <Link to={`/requests/${requestId}`} className="font-medium text-primary hover:underline">
                  open
                </Link>
              </Badge>
              <Button variant="ghost" size="xs" onClick={() => set({ request_id: null })} aria-label="Clear request filter">
                <X className="size-3" aria-hidden="true" />
                Clear
              </Button>
            </div>
          ) : null}

          {documents.isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : documents.isError ? (
            <ErrorState error={documents.error} onRetry={() => void documents.refetch()} />
          ) : documents.data.items.length === 0 ? (
            <EmptyState
              icon={FileText}
              title={hasFilters ? "No documents match these filters" : "No documents yet"}
              description={
                hasFilters
                  ? "Try a different type, status or search term."
                  : "Upload a quotation, receipt or vendor registration to see text extraction and classification in action."
              }
              action={hasFilters ? <Button variant="outline" onClick={() => set({ document_type: null, processing_status: null, search: null, request_id: null })}>Clear filters</Button> : undefined}
            />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>File</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="hidden lg:table-cell">Pages / chars</TableHead>
                    <TableHead className="hidden md:table-cell">Uploaded by</TableHead>
                    <TableHead className="hidden xl:table-cell">Uploaded</TableHead>
                    <TableHead className="hidden lg:table-cell">Request</TableHead>
                    <TableHead className="w-12">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {documents.data.items.map((doc) => {
                    const differs = doc.detected_document_type !== null && doc.detected_document_type !== doc.document_type;
                    return (
                      <TableRow key={doc.id}>
                        <TableCell className="max-w-xs">
                          <button
                            type="button"
                            onClick={() => setViewing(doc)}
                            className="block max-w-full truncate text-left text-sm font-medium text-foreground hover:underline"
                          >
                            {doc.original_filename}
                          </button>
                          <div className="text-xs text-muted-foreground">
                            {doc.content_type} · {formatBytes(doc.size_bytes)}
                          </div>
                        </TableCell>
                        <TableCell className="text-sm">
                          <div>{DOCUMENT_TYPE_LABELS[doc.document_type]}</div>
                          {doc.detected_document_type ? (
                            differs ? (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <div className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                                    <ArrowRight className="size-3" aria-hidden="true" />
                                    {DOCUMENT_TYPE_LABELS[doc.detected_document_type]}
                                  </div>
                                </TooltipTrigger>
                                <TooltipContent>The AI classified this file differently from the declared type.</TooltipContent>
                              </Tooltip>
                            ) : (
                              <div className="text-xs text-muted-foreground">detected ✓</div>
                            )
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <StatusBadge
                            label={PROCESSING_STATUS_LABELS[doc.processing_status]}
                            tone={PROCESSING_STATUS_TONES[doc.processing_status]}
                            live={IN_FLIGHT.includes(doc.processing_status)}
                          />
                        </TableCell>
                        <TableCell className="hidden text-sm tabular-nums text-muted-foreground lg:table-cell">
                          {doc.page_count ?? "—"} / {doc.text_char_count?.toLocaleString() ?? "—"}
                        </TableCell>
                        <TableCell className="hidden text-sm md:table-cell">{doc.uploaded_by.full_name}</TableCell>
                        <TableCell className="hidden whitespace-nowrap text-sm text-muted-foreground xl:table-cell">
                          {formatDateTime(doc.created_at)}
                        </TableCell>
                        <TableCell className="hidden lg:table-cell">
                          {doc.request_id ? (
                            <Link to={`/requests/${doc.request_id}`} className="text-sm text-primary hover:underline">
                              Open request
                            </Link>
                          ) : (
                            <span className="text-sm text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${doc.original_filename}`}>
                                <Ellipsis className="size-4" aria-hidden="true" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onSelect={() => setViewing(doc)}>
                                <Eye className="size-4" aria-hidden="true" />
                                View analysis
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={() => void handleDownload(doc)} disabled={downloadingId === doc.id}>
                                <Download className="size-4" aria-hidden="true" />
                                Download
                              </DropdownMenuItem>
                              {canManage(doc) && (doc.processing_status === "failed" || doc.processing_status === "needs_review") ? (
                                <DropdownMenuItem onSelect={() => reprocess.mutate(doc.id)} disabled={reprocess.isPending}>
                                  <RefreshCw className="size-4" aria-hidden="true" />
                                  Re-process
                                </DropdownMenuItem>
                              ) : null}
                              {canManage(doc) ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem variant="destructive" onSelect={() => setDeleting(doc)}>
                                    <Trash2 className="size-4" aria-hidden="true" />
                                    Delete
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {documents.data ? (
            <PaginationControls
              page={documents.data.page}
              pages={documents.data.pages}
              total={documents.data.total}
              pageSize={documents.data.page_size}
              onPageChange={setPage}
            />
          ) : null}
        </CardContent>
      </Card>

      <DocumentAnalysisSheet document={viewing} onOpenChange={(open) => !open && setViewing(null)} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title="Delete this document?"
        description={
          deleting
            ? `“${deleting.original_filename}” and its extracted data will be removed. Requests that referenced it keep their history.`
            : undefined
        }
        confirmLabel="Delete"
        destructive
        loading={remove.isPending}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id);
        }}
      />
    </div>
  );
}
