import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, FileText, Loader2, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { formatBytes, formatDateTime } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS, PROCESSING_STATUS_LABELS, PROCESSING_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api-client";
import { documentsApi } from "@/services/documents";
import type { Document } from "@/types/api";

import { downloadDocument, extractedHighlights, isProcessing } from "./document-utils";

interface DocumentCardProps {
  document: Document;
  /** Removes the attachment from a draft (does not delete the file on the server). */
  onRemove?: (document: Document) => void;
  compact?: boolean;
  className?: string;
}

/**
 * One attached document. While the pipeline is still running it polls the server every two
 * seconds, so the classification and extracted fields appear as soon as they exist.
 */
export function DocumentCard({ document: initial, onRemove, compact = false, className }: DocumentCardProps) {
  const queryClient = useQueryClient();
  const { user, hasPermission } = useAuth();
  const [downloading, setDownloading] = useState(false);

  const live = useQuery({
    queryKey: queryKeys.documents.detail(initial.id),
    queryFn: () => documentsApi.get(initial.id),
    initialData: initial,
    initialDataUpdatedAt: Date.now(),
    staleTime: 10_000, // the server copy is fresh; only in-flight documents poll
    refetchInterval: (query) => (query.state.data && isProcessing(query.state.data) ? 2000 : false),
  });
  const document = live.data ?? initial;

  const reprocess = useMutation({
    mutationFn: () => documentsApi.reprocess(document.id),
    onSuccess: async (updated) => {
      queryClient.setQueryData(queryKeys.documents.detail(document.id), updated);
      await queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });
      toast.success("Document queued for processing again");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not reprocess the document")),
  });

  const handleDownload = async () => {
    setDownloading(true);
    try {
      await downloadDocument(document);
    } catch (error) {
      toast.error(errorMessage(error, "Download failed"));
    } finally {
      setDownloading(false);
    }
  };

  const canReprocess =
    (document.processing_status === "failed" || document.processing_status === "needs_review") &&
    (document.uploaded_by.id === user?.id || hasPermission("documents:view_all"));
  const highlights = extractedHighlights(document);
  const detected = document.detected_document_type;
  const mismatch = detected && detected !== "UNKNOWN" && detected !== document.document_type;

  return (
    <div className={cn("rounded-lg border bg-card p-3", className)} data-testid="document-card">
      <div className="flex items-start gap-3">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
          {isProcessing(document) ? (
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileText className="size-4" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium" title={document.original_filename}>
              {document.original_filename}
            </span>
            <StatusBadge
              label={PROCESSING_STATUS_LABELS[document.processing_status]}
              tone={PROCESSING_STATUS_TONES[document.processing_status]}
              live={isProcessing(document)}
            />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span>{DOCUMENT_TYPE_LABELS[document.document_type]}</span>
            {detected ? (
              <span className={mismatch ? "text-amber-700 dark:text-amber-300" : undefined}>
                Detected: {DOCUMENT_TYPE_LABELS[detected]}
              </span>
            ) : null}
            <span>{formatBytes(document.size_bytes)}</span>
            {document.page_count ? <span>{document.page_count} page{document.page_count === 1 ? "" : "s"}</span> : null}
            {document.extraction_method && document.extraction_method !== "none" ? (
              <span>Text via {document.extraction_method}</span>
            ) : null}
            {!compact ? <span>Uploaded {formatDateTime(document.created_at)}</span> : null}
          </div>
          {document.processing_error ? (
            <p className="mt-2 text-xs text-destructive">{document.processing_error}</p>
          ) : null}
          {!compact && highlights.length > 0 ? (
            <dl className="mt-2 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
              {highlights.map((item) => (
                <div key={item.label} className="flex gap-1">
                  <dt className="text-muted-foreground">{item.label}:</dt>
                  <dd className="truncate font-medium">{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {!compact && document.analysis?.review_reasons && document.analysis.review_reasons.length > 0 ? (
            <ul className="mt-2 list-disc pl-4 text-xs text-amber-700 dark:text-amber-300">
              {document.analysis.review_reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => void handleDownload()}
            disabled={downloading}
            aria-label={`Download ${document.original_filename}`}
          >
            {downloading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Download className="size-4" aria-hidden="true" />}
          </Button>
          {canReprocess ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => reprocess.mutate()}
              disabled={reprocess.isPending}
              aria-label={`Reprocess ${document.original_filename}`}
            >
              <RefreshCw className={cn("size-4", reprocess.isPending && "animate-spin")} aria-hidden="true" />
            </Button>
          ) : null}
          {onRemove ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => onRemove(document)}
              aria-label={`Remove ${document.original_filename}`}
            >
              <Trash2 className="size-4" aria-hidden="true" />
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
