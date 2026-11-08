import { useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, Upload } from "lucide-react";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/common/status-badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatBytes } from "@/lib/format";
import { DOCUMENT_TYPE_LABELS, PROCESSING_STATUS_LABELS, PROCESSING_STATUS_TONES } from "@/lib/labels";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { documentsApi } from "@/services/documents";
import { DOCUMENT_TYPES, type Document, type DocumentType } from "@/types/api";

import { ACCEPT_ATTR, ACCEPTED_TYPES, MAX_UPLOAD_BYTES, UUID_RE, validateFile } from "./upload-rules";

interface UploadDocumentDialogProps {
  /** Pre-fills the optional request id (from `?request_id=`). */
  defaultRequestId?: string;
  defaultDocumentType?: DocumentType;
  onUploaded?: (document: Document) => void;
}

export function UploadDocumentDialog({
  defaultRequestId = "",
  defaultDocumentType = "SUPPORTING",
  onUploaded,
}: UploadDocumentDialogProps) {
  const queryClient = useQueryClient();
  const fileInputId = useId();
  const requestInputId = useId();
  const typeInputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState<DocumentType>(defaultDocumentType);
  const [requestId, setRequestId] = useState(defaultRequestId);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploaded, setUploaded] = useState<Document | null>(null);

  const reset = () => {
    setFile(null);
    setDocumentType(defaultDocumentType);
    setRequestId(defaultRequestId);
    setError(null);
    setProgress(null);
    setUploaded(null);
    if (inputRef.current) inputRef.current.value = "";
  };

  const handleOpenChange = (next: boolean) => {
    if (progress !== null && progress < 1) return; // don't close mid-upload
    setOpen(next);
    if (!next) reset();
  };

  const handleFile = (selected: File | null) => {
    setUploaded(null);
    if (!selected) {
      setFile(null);
      setError(null);
      return;
    }
    const problem = validateFile(selected);
    setError(problem);
    setFile(problem ? null : selected);
  };

  const handleUpload = async () => {
    if (!file) {
      setError("Choose a file first.");
      return;
    }
    const trimmedRequestId = requestId.trim();
    if (trimmedRequestId && !UUID_RE.test(trimmedRequestId)) {
      setError("The request id must be a UUID (copy it from the request page URL).");
      return;
    }
    setError(null);
    setProgress(0);
    try {
      const created = await documentsApi.upload(
        { file, documentType, requestId: trimmedRequestId || null },
        { onProgress: (fraction) => setProgress(fraction) },
      );
      setProgress(1);
      setUploaded(created);
      await queryClient.invalidateQueries({ queryKey: queryKeys.documents.all });
      if (created.request_id) await queryClient.invalidateQueries({ queryKey: queryKeys.requests.all });
      toast.success(`Uploaded ${created.original_filename}`);
      onUploaded?.(created);
    } catch (uploadError) {
      setProgress(null);
      setError(errorMessage(uploadError, "Upload failed"));
    }
  };

  const uploading = progress !== null && progress < 1 && uploaded === null;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button>
          <Upload className="size-4" aria-hidden="true" />
          Upload document
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Upload a document</DialogTitle>
          <DialogDescription>
            PDFs and scanned images are text-extracted (OCR when needed), classified and checked by the AI pipeline.
            Attach it to a request now or later from the request page.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor={fileInputId}>File</Label>
            <Input
              id={fileInputId}
              ref={inputRef}
              type="file"
              accept={ACCEPT_ATTR}
              disabled={uploading}
              onChange={(event) => handleFile(event.target.files?.[0] ?? null)}
            />
            <p className="text-xs text-muted-foreground">
              {Object.values(ACCEPTED_TYPES).join(", ")} · up to {formatBytes(MAX_UPLOAD_BYTES)}
              {file ? ` · selected: ${file.name} (${formatBytes(file.size)})` : ""}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={typeInputId}>Document type</Label>
              <Select value={documentType} onValueChange={(value) => setDocumentType(value as DocumentType)} disabled={uploading}>
                <SelectTrigger id={typeInputId} aria-label="Document type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DOCUMENT_TYPES.map((type) => (
                    <SelectItem key={type} value={type}>
                      {DOCUMENT_TYPE_LABELS[type]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor={requestInputId}>Request id (optional)</Label>
              <Input
                id={requestInputId}
                value={requestId}
                onChange={(event) => setRequestId(event.target.value)}
                placeholder="Attach to a draft request"
                disabled={uploading}
                autoComplete="off"
              />
            </div>
          </div>

          {progress !== null ? (
            <div className="space-y-1" aria-live="polite">
              <Progress value={Math.round(progress * 100)} aria-label="Upload progress" />
              <p className="text-xs text-muted-foreground">
                {progress < 1 ? `Uploading… ${Math.round(progress * 100)}%` : "Uploaded. Processing has started."}
              </p>
            </div>
          ) : null}

          {uploaded ? (
            <Alert>
              <CheckCircle2 className="size-4" aria-hidden="true" />
              <AlertDescription className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-foreground">{uploaded.original_filename}</span>
                <StatusBadge
                  label={PROCESSING_STATUS_LABELS[uploaded.processing_status]}
                  tone={PROCESSING_STATUS_TONES[uploaded.processing_status]}
                  live={["uploaded", "queued", "processing"].includes(uploaded.processing_status)}
                />
                {uploaded.detected_document_type ? (
                  <span className="text-muted-foreground">
                    detected: {DOCUMENT_TYPE_LABELS[uploaded.detected_document_type]}
                  </span>
                ) : null}
              </AlertDescription>
            </Alert>
          ) : null}

          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <DialogFooter>
          {uploaded ? (
            <>
              <Button variant="outline" onClick={reset}>
                Upload another
              </Button>
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={uploading}>
                Cancel
              </Button>
              <Button onClick={() => void handleUpload()} disabled={uploading || !file}>
                {uploading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Upload className="size-4" aria-hidden="true" />}
                Upload
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
