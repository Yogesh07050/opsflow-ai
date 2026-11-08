import { useQuery } from "@tanstack/react-query";
import { Download, FileText, Loader2 } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatBytes, formatDateTime, formatPercent, humanizeEnum } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS, PROCESSING_STATUS_LABELS, PROCESSING_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { documentsApi } from "@/services/documents";
import type { Document } from "@/types/api";

import { downloadDocument } from "./download";

interface DocumentAnalysisSheetProps {
  document: Document | null;
  onOpenChange: (open: boolean) => void;
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 text-sm text-foreground">{value ?? "—"}</dd>
    </div>
  );
}

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

/** Everything the pipeline produced for one document: classification, fields, text. */
export function DocumentAnalysisSheet({ document, onOpenChange }: DocumentAnalysisSheetProps) {
  const open = document !== null;
  const [downloading, setDownloading] = useState(false);
  const text = useQuery({
    queryKey: queryKeys.documents.text(document?.id ?? ""),
    queryFn: () => documentsApi.text(document?.id ?? ""),
    enabled: open && document.processing_status === "completed",
  });

  const analysis = document?.analysis ?? null;
  const classification = analysis?.classification;
  const extraction = analysis?.extraction;
  const normalized = analysis?.normalized;
  const reviewReasons = analysis?.review_reasons ?? [];
  const fields = extraction ? Object.entries(extraction.fields) : [];

  const handleDownload = async () => {
    if (!document) return;
    setDownloading(true);
    try {
      await downloadDocument(document.id, document.original_filename);
    } catch (error) {
      toast.error(errorMessage(error, "Could not download the file"));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-2xl">
        {document ? (
          <>
            <SheetHeader className="border-b px-6 py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <SheetTitle className="flex items-center gap-2 truncate">
                    <FileText className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="truncate">{document.original_filename}</span>
                  </SheetTitle>
                  <SheetDescription>
                    {DOCUMENT_TYPE_LABELS[document.document_type]} · {formatBytes(document.size_bytes)} ·{" "}
                    {document.content_type}
                  </SheetDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => void handleDownload()} disabled={downloading}>
                  {downloading ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="size-4" aria-hidden="true" />
                  )}
                  Download
                </Button>
              </div>
            </SheetHeader>

            <ScrollArea className="min-h-0 flex-1">
              <div className="space-y-6 px-6 py-5">
                <dl className="grid gap-4 sm:grid-cols-2">
                  <Field
                    label="Processing"
                    value={
                      <StatusBadge
                        label={PROCESSING_STATUS_LABELS[document.processing_status]}
                        tone={PROCESSING_STATUS_TONES[document.processing_status]}
                      />
                    }
                  />
                  <Field
                    label="Detected type"
                    value={document.detected_document_type ? DOCUMENT_TYPE_LABELS[document.detected_document_type] : "—"}
                  />
                  <Field label="Extraction" value={document.extraction_method ? humanizeEnum(document.extraction_method) : "—"} />
                  <Field
                    label="Pages / characters"
                    value={`${document.page_count ?? "—"} / ${document.text_char_count?.toLocaleString() ?? "—"}`}
                  />
                  <Field label="Uploaded by" value={document.uploaded_by.full_name} />
                  <Field label="Processed at" value={formatDateTime(document.processed_at)} />
                  <Field
                    label="Linked request"
                    value={
                      document.request_id ? (
                        <Link to={`/requests/${document.request_id}`} className="text-primary hover:underline">
                          Open request
                        </Link>
                      ) : (
                        "Not attached"
                      )
                    }
                  />
                  <Field label="Attempts" value={document.processing_attempts} />
                </dl>

                {document.processing_error ? (
                  <Alert variant="destructive">
                    <AlertTitle>Processing failed</AlertTitle>
                    <AlertDescription>{document.processing_error}</AlertDescription>
                  </Alert>
                ) : null}

                {reviewReasons.length > 0 ? (
                  <Alert>
                    <AlertTitle>Needs a human look</AlertTitle>
                    <AlertDescription>
                      <ul className="list-disc space-y-1 pl-4">
                        {reviewReasons.map((reason) => (
                          <li key={reason}>{reason}</li>
                        ))}
                      </ul>
                    </AlertDescription>
                  </Alert>
                ) : null}

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">AI classification</h3>
                  {classification ? (
                    <div className="rounded-md border p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant="outline">{DOCUMENT_TYPE_LABELS[classification.document_type]}</Badge>
                        <span className="text-muted-foreground">Confidence {formatPercent(classification.confidence)}</span>
                        {classification.language ? (
                          <span className="text-muted-foreground">· {classification.language.toUpperCase()}</span>
                        ) : null}
                      </div>
                      {classification.reasoning ? (
                        <p className="mt-2 text-muted-foreground">{classification.reasoning}</p>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">Not classified yet.</p>
                  )}
                </section>

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Extracted fields</h3>
                  {fields.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Field</TableHead>
                            <TableHead>Value</TableHead>
                            <TableHead className="w-28">Confidence</TableHead>
                            <TableHead className="hidden sm:table-cell">Evidence</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {fields.map(([name, field]) => (
                            <TableRow key={name}>
                              <TableCell className="font-medium">{humanizeEnum(name)}</TableCell>
                              <TableCell>{field.value === null ? <span className="text-muted-foreground">missing</span> : stringify(field.value)}</TableCell>
                              <TableCell className="tabular-nums">{formatPercent(field.confidence)}</TableCell>
                              <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground sm:table-cell">
                                {field.evidence ?? "—"}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  ) : (
                    <p className="text-sm text-muted-foreground">No structured fields were extracted.</p>
                  )}
                  {extraction && extraction.missing_fields.length > 0 ? (
                    <p className="text-xs text-muted-foreground">
                      Missing: {extraction.missing_fields.map((f) => humanizeEnum(f)).join(", ")}
                    </p>
                  ) : null}
                  {extraction && extraction.warnings.length > 0 ? (
                    <ul className="list-disc space-y-1 pl-4 text-xs text-amber-700 dark:text-amber-300">
                      {extraction.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  ) : null}
                </section>

                {normalized ? (
                  <section className="space-y-2">
                    <h3 className="text-sm font-semibold">Normalised values</h3>
                    <dl className="grid gap-3 rounded-md border p-3 text-sm sm:grid-cols-2">
                      {Object.entries(normalized.amounts ?? {}).map(([k, v]) => (
                        <Field key={`amount-${k}`} label={humanizeEnum(k)} value={`${v} ${normalized.currency ?? ""}`.trim()} />
                      ))}
                      {Object.entries(normalized.dates ?? {}).map(([k, v]) => (
                        <Field key={`date-${k}`} label={humanizeEnum(k)} value={v} />
                      ))}
                      {Object.entries(normalized.texts ?? {}).map(([k, v]) => (
                        <Field key={`text-${k}`} label={humanizeEnum(k)} value={v} />
                      ))}
                    </dl>
                  </section>
                ) : null}

                <Separator />

                <section className="space-y-2">
                  <h3 className="text-sm font-semibold">Extracted text</h3>
                  {document.processing_status !== "completed" ? (
                    <p className="text-sm text-muted-foreground">Text becomes available once processing has finished.</p>
                  ) : text.isPending ? (
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-full" />
                      <Skeleton className="h-4 w-5/6" />
                      <Skeleton className="h-4 w-2/3" />
                    </div>
                  ) : text.isError ? (
                    <p className="text-sm text-destructive">{errorMessage(text.error, "Could not load the text")}</p>
                  ) : (
                    <pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-md border bg-muted/40 p-3 font-mono text-xs leading-relaxed">
                      {text.data.extracted_text?.trim() || "No text could be extracted."}
                    </pre>
                  )}
                </section>
              </div>
            </ScrollArea>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
