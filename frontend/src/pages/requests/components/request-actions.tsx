import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, Loader2, MessageSquareMore, Pencil, RotateCcw, Send } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/lib/query-keys";
import { errorMessage } from "@/services/api-client";
import { operationsApi } from "@/services/operations";
import { workflowsApi } from "@/services/workflows";
import type { Document, OperationRequest } from "@/types/api";

import { DocumentUploader } from "./document-uploader";

type DialogKind = "cancel" | "resubmit" | "request_information" | null;

interface RequestActionsProps {
  request: OperationRequest;
  /** Shown as a primary button when present (e.g. in the information-request banner). */
  variant?: "bar" | "resubmit-only";
}

/**
 * The request's command bar. Buttons appear only for actions the server listed in
 * `allowed_actions`, so the UI never offers something the API would refuse.
 */
export function RequestActions({ request, variant = "bar" }: RequestActionsProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [text, setText] = useState("");
  const [uploaded, setUploaded] = useState<Document[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const allowed = new Set(request.allowed_actions);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.requests.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.approvals.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.documents.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications.all }),
      queryClient.invalidateQueries({ queryKey: ["workflows"] }),
    ]);
  };

  const closeDialog = () => {
    setDialog(null);
    setText("");
    setUploaded([]);
    setFormError(null);
  };

  const submit = useMutation({
    mutationFn: () => operationsApi.submit(request.id),
    onSuccess: async () => {
      await invalidate();
      toast.success(`${request.reference} submitted`);
    },
    onError: (error) => toast.error(errorMessage(error, "Could not submit the request")),
  });

  const cancel = useMutation({
    mutationFn: (reason: string) => operationsApi.cancel(request.id, reason.trim() || undefined),
    onSuccess: async () => {
      await invalidate();
      closeDialog();
      toast.success(`${request.reference} cancelled`);
    },
    onError: (error) => setFormError(errorMessage(error, "Could not cancel the request")),
  });

  const resubmit = useMutation({
    mutationFn: (message: string) => operationsApi.resubmit(request.id, message.trim() ? { message: message.trim() } : {}),
    onSuccess: async () => {
      await invalidate();
      closeDialog();
      toast.success(`${request.reference} resubmitted`);
    },
    onError: (error) => setFormError(errorMessage(error, "Could not resubmit the request")),
  });

  const requestInformation = useMutation({
    mutationFn: (message: string) => operationsApi.requestInformation(request.id, message.trim()),
    onSuccess: async () => {
      await invalidate();
      closeDialog();
      toast.success("The submitter has been asked for more information");
    },
    onError: (error) => setFormError(errorMessage(error, "Could not send the request for information")),
  });

  const retry = useMutation({
    mutationFn: () => {
      if (!request.current_execution_id) throw new Error("This request has no workflow execution to retry");
      return workflowsApi.retryExecution(request.current_execution_id);
    },
    onSuccess: async () => {
      await invalidate();
      toast.success("Workflow retried from the failed step");
    },
    onError: (error) => toast.error(errorMessage(error, "Could not retry the workflow")),
  });

  const busy = submit.isPending || cancel.isPending || resubmit.isPending || requestInformation.isPending || retry.isPending;

  const resubmitButton = allowed.has("resubmit") ? (
    <Button onClick={() => setDialog("resubmit")} disabled={busy}>
      <Send className="size-4" aria-hidden="true" />
      Resubmit
    </Button>
  ) : null;

  if (variant === "resubmit-only") {
    return (
      <>
        {resubmitButton}
        {renderDialogs()}
      </>
    );
  }

  if (allowed.size === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Request actions">
      {allowed.has("edit") ? (
        <Button variant="outline" onClick={() => navigate(`/requests/${request.id}/edit`)} disabled={busy}>
          <Pencil className="size-4" aria-hidden="true" />
          Edit
        </Button>
      ) : null}
      {allowed.has("submit") ? (
        <Button onClick={() => submit.mutate()} disabled={busy}>
          {submit.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Send className="size-4" aria-hidden="true" />}
          Submit for approval
        </Button>
      ) : null}
      {resubmitButton}
      {allowed.has("request_information") ? (
        <Button variant="outline" onClick={() => setDialog("request_information")} disabled={busy}>
          <MessageSquareMore className="size-4" aria-hidden="true" />
          Request information
        </Button>
      ) : null}
      {allowed.has("retry") ? (
        <Button variant="outline" onClick={() => retry.mutate()} disabled={busy}>
          {retry.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <RotateCcw className="size-4" aria-hidden="true" />}
          Retry workflow
        </Button>
      ) : null}
      {allowed.has("cancel") ? (
        <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDialog("cancel")} disabled={busy}>
          <Ban className="size-4" aria-hidden="true" />
          Cancel request
        </Button>
      ) : null}
      {renderDialogs()}
    </div>
  );

  function renderDialogs(): ReactNode {
    return (
      <>
        <ActionDialog
          open={dialog === "cancel"}
          onOpenChange={(open) => (open ? setDialog("cancel") : closeDialog())}
          title={`Cancel ${request.reference}?`}
          description="Pending approvals are withdrawn and the workflow stops. This cannot be undone."
          confirmLabel="Cancel request"
          destructive
          loading={cancel.isPending}
          error={formError}
          onConfirm={() => cancel.mutate(text)}
        >
          <div className="grid gap-2">
            <Label htmlFor="cancel-reason">Reason (optional)</Label>
            <Textarea id="cancel-reason" rows={3} value={text} onChange={(event) => setText(event.target.value)} maxLength={1000} />
          </div>
        </ActionDialog>

        <ActionDialog
          open={dialog === "resubmit"}
          onOpenChange={(open) => (open ? setDialog("resubmit") : closeDialog())}
          title={`Resubmit ${request.reference}`}
          description="Attach anything that was asked for, add a note for the approver, and send it back through validation."
          confirmLabel="Resubmit"
          loading={resubmit.isPending}
          error={formError}
          onConfirm={() => resubmit.mutate(text)}
        >
          {request.information_request ? (
            <div className="rounded-md border bg-muted/40 p-3 text-sm">
              <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">What was asked</div>
              <p className="mt-1 whitespace-pre-wrap">{request.information_request}</p>
            </div>
          ) : null}
          <div className="grid gap-2">
            <Label htmlFor="resubmit-message">Message (optional)</Label>
            <Textarea id="resubmit-message" rows={3} value={text} onChange={(event) => setText(event.target.value)} maxLength={2000} />
          </div>
          <DocumentUploader
            requestType={request.request_type}
            requestId={request.id}
            documents={uploaded}
            onUploaded={(document) => setUploaded((items) => [...items, document])}
            compactCards
          />
        </ActionDialog>

        <ActionDialog
          open={dialog === "request_information"}
          onOpenChange={(open) => (open ? setDialog("request_information") : closeDialog())}
          title="Ask the submitter for more information"
          description="The request is paused until they resubmit. Be specific about what is missing."
          confirmLabel="Send"
          loading={requestInformation.isPending}
          error={formError}
          confirmDisabled={text.trim().length < 5}
          onConfirm={() => requestInformation.mutate(text)}
        >
          <div className="grid gap-2">
            <Label htmlFor="info-message">Message</Label>
            <Textarea
              id="info-message"
              rows={4}
              value={text}
              onChange={(event) => setText(event.target.value)}
              maxLength={2000}
              placeholder="e.g. Please attach the supplier quotation and confirm the delivery date."
            />
            <p className="text-xs text-muted-foreground">At least 5 characters.</p>
          </div>
        </ActionDialog>
      </>
    );
  }
}

interface ActionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  destructive?: boolean;
  loading: boolean;
  error: string | null;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}

function ActionDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  destructive = false,
  loading,
  error,
  confirmDisabled = false,
  onConfirm,
  children,
}: ActionDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        {error ? (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={loading}>
            Back
          </Button>
          <Button type="button" variant={destructive ? "destructive" : "default"} onClick={onConfirm} disabled={loading || confirmDisabled}>
            {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
