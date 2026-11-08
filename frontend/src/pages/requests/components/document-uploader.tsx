import { CircleAlert, Loader2, Paperclip, UploadCloud, X } from "lucide-react";
import { useId, useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBytes } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS, SUGGESTED_DOCUMENT_TYPES } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { errorMessage } from "@/services/api-client";
import { documentsApi } from "@/services/documents";
import type { Document, DocumentType, RequestType } from "@/types/api";

import { DocumentCard } from "./document-card";

const ACCEPT = ".pdf,.png,.jpg,.jpeg,.webp,.tif,.tiff,application/pdf,image/*";
const MAX_BYTES = 20 * 1024 * 1024;

interface PendingUpload {
  localId: string;
  file: File;
  documentType: DocumentType;
  progress: number;
  error: string | null;
}

interface DocumentUploaderProps {
  requestType: RequestType;
  /** Attach straight to an existing request (resubmission / detail page). */
  requestId?: string | null;
  documents: Document[];
  onUploaded: (document: Document) => void;
  onRemove?: (document: Document) => void;
  disabled?: boolean;
  compactCards?: boolean;
}

/**
 * Drag-and-drop / file-picker uploader. Files go to the API immediately (with progress);
 * the returned documents are listed below and keep polling until the pipeline finishes.
 */
export function DocumentUploader({
  requestType,
  requestId = null,
  documents,
  onUploaded,
  onRemove,
  disabled = false,
  compactCards = false,
}: DocumentUploaderProps) {
  const suggestions = SUGGESTED_DOCUMENT_TYPES[requestType];
  const [documentType, setDocumentType] = useState<DocumentType>(suggestions[0] ?? "SUPPORTING");
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const typeId = useId();

  const updatePending = (localId: string, patch: Partial<PendingUpload>) =>
    setPending((items) => items.map((item) => (item.localId === localId ? { ...item, ...patch } : item)));

  const startUpload = async (file: File, type: DocumentType) => {
    const localId = `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (file.size > MAX_BYTES) {
      setPending((items) => [...items, { localId, file, documentType: type, progress: 0, error: "File is larger than 20 MB" }]);
      return;
    }
    setPending((items) => [...items, { localId, file, documentType: type, progress: 0, error: null }]);
    try {
      const document = await documentsApi.upload(
        { file, documentType: type, requestId },
        { onProgress: (fraction) => updatePending(localId, { progress: Math.round(fraction * 100) }) },
      );
      setPending((items) => items.filter((item) => item.localId !== localId));
      onUploaded(document);
      toast.success(`${file.name} uploaded`);
    } catch (error) {
      updatePending(localId, { error: errorMessage(error, "Upload failed") });
    }
  };

  const handleFiles = (files: FileList | File[] | null) => {
    if (!files || disabled) return;
    for (const file of Array.from(files)) void startUpload(file, documentType);
    if (inputRef.current) inputRef.current.value = "";
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    handleFiles(event.dataTransfer.files);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="grid flex-1 gap-2">
          <Label htmlFor={typeId}>Document type</Label>
          <Select value={documentType} onValueChange={(value) => setDocumentType(value as DocumentType)} disabled={disabled}>
            <SelectTrigger id={typeId} aria-label="Document type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {suggestions.map((type) => (
                <SelectItem key={type} value={type}>
                  {DOCUMENT_TYPE_LABELS[type]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div
        role="group"
        aria-label="Upload documents"
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          "flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-6 text-center transition-colors",
          dragging ? "border-primary bg-primary/5" : "border-border bg-muted/30",
          disabled && "opacity-60",
        )}
      >
        <UploadCloud className="size-6 text-muted-foreground" aria-hidden="true" />
        <p className="text-sm">
          Drag files here or{" "}
          <Button type="button" variant="link" className="h-auto p-0" onClick={() => inputRef.current?.click()} disabled={disabled}>
            browse
          </Button>
        </p>
        <p className="text-xs text-muted-foreground">PDF or images (PNG, JPEG, WebP, TIFF), up to 20 MB each. Scans are read with OCR.</p>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept={ACCEPT}
          multiple
          className="sr-only"
          aria-label="Choose files"
          disabled={disabled}
          onChange={(event) => handleFiles(event.target.files)}
        />
      </div>

      {pending.length > 0 ? (
        <ul className="space-y-2" aria-label="Uploads in progress">
          {pending.map((item) => (
            <li key={item.localId} className="rounded-lg border bg-card p-3">
              <div className="flex items-center gap-3">
                {item.error ? (
                  <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                ) : (
                  <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden="true" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span className="truncate font-medium">{item.file.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(item.file.size)}</span>
                  </div>
                  {item.error ? (
                    <p className="mt-1 text-xs text-destructive" role="alert">
                      {item.error}
                    </p>
                  ) : (
                    <Progress value={item.progress} className="mt-2 h-1.5" aria-label={`Uploading ${item.file.name}`} />
                  )}
                </div>
                {item.error ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Dismiss ${item.file.name}`}
                    onClick={() => setPending((items) => items.filter((p) => p.localId !== item.localId))}
                  >
                    <X className="size-4" aria-hidden="true" />
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      {documents.length > 0 ? (
        <ul className="space-y-2" aria-label="Attached documents">
          {documents.map((document) => (
            <li key={document.id}>
              <DocumentCard document={document} onRemove={onRemove} compact={compactCards} />
            </li>
          ))}
        </ul>
      ) : pending.length === 0 ? (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Paperclip className="size-3.5" aria-hidden="true" />
          No documents attached yet.
        </p>
      ) : null}
    </div>
  );
}
