import { zodResolver } from "@hookform/resolvers/zod";
import { CircleCheck, CircleHelp, CircleX, Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Textarea } from "@/components/ui/textarea";
import type { Approval } from "@/types/api";

const approveSchema = z.object({
  comment: z.string().trim().max(2000, "Keep the comment under 2,000 characters"),
});
const rejectSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, "Give a reason of at least 3 characters so the submitter knows why")
    .max(2000, "Keep the reason under 2,000 characters"),
});
const infoSchema = z.object({
  message: z
    .string()
    .trim()
    .min(5, "Describe what you need in at least 5 characters")
    .max(2000, "Keep the message under 2,000 characters"),
});

type ApproveValues = z.infer<typeof approveSchema>;
type RejectValues = z.infer<typeof rejectSchema>;
type InfoValues = z.infer<typeof infoSchema>;

export interface DecisionHandlers {
  onApprove: (comment: string | undefined) => Promise<unknown>;
  onReject: (reason: string) => Promise<unknown>;
  onRequestInformation: (message: string) => Promise<unknown>;
}

interface DecisionPanelProps extends DecisionHandlers {
  approval: Approval;
  /** True while any decision mutation is in flight. */
  busy: boolean;
  /** Message from the server when a decision was refused. */
  error: string | null;
}

type DialogKind = "approve" | "reject" | "info" | null;

/**
 * The human decision. Rendered only when the server says the current user may decide
 * (`can_decide`) and the approval is still pending; nothing here is automated.
 */
export function DecisionPanel({ approval, busy, error, onApprove, onReject, onRequestInformation }: DecisionPanelProps) {
  const [dialog, setDialog] = useState<DialogKind>(null);
  const close = () => setDialog(null);

  return (
    <Card className="border-primary/30 shadow-sm">
      <CardHeader>
        <CardTitle className="text-base">Your decision</CardTitle>
        <CardDescription>
          Step {approval.sequence} · requires a {approval.required_role.toLowerCase()}. Decisions are recorded
          with your name in the audit trail.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? (
          <Alert variant="destructive" role="alert">
            <CircleX className="size-4" aria-hidden="true" />
            <AlertTitle>Decision not recorded</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setDialog("approve")} disabled={busy}>
            <CircleCheck className="size-4" aria-hidden="true" />
            Approve
          </Button>
          <Button variant="destructive" onClick={() => setDialog("reject")} disabled={busy}>
            <CircleX className="size-4" aria-hidden="true" />
            Reject
          </Button>
          <Button variant="outline" onClick={() => setDialog("info")} disabled={busy}>
            <CircleHelp className="size-4" aria-hidden="true" />
            Request information
          </Button>
        </div>
      </CardContent>

      <ApproveDialog open={dialog === "approve"} onClose={close} busy={busy} onSubmit={onApprove} />
      <RejectDialog open={dialog === "reject"} onClose={close} busy={busy} onSubmit={onReject} />
      <RequestInfoDialog open={dialog === "info"} onClose={close} busy={busy} onSubmit={onRequestInformation} />
    </Card>
  );
}

interface DecisionDialogProps<TValue> {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  onSubmit: (value: TValue) => Promise<unknown>;
}

function DialogShell({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

function ApproveDialog({ open, onClose, busy, onSubmit }: DecisionDialogProps<string | undefined>) {
  const form = useForm<ApproveValues>({ resolver: zodResolver(approveSchema), defaultValues: { comment: "" } });
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values.comment ? values.comment : undefined);
      form.reset();
    } catch {
      // The parent shows the server's message in its alert and toast.
    }
    onClose();
  });
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Approve this request?"
      description="The next approval step (if any) is created automatically; otherwise the record is created and the submitter is notified."
    >
      <Form {...form}>
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          <FormField
            control={form.control}
            name="comment"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Comment (optional)</FormLabel>
                <FormControl>
                  <Textarea rows={3} placeholder="Anything the submitter or finance should know" {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Confirm approval
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogShell>
  );
}

function RejectDialog({ open, onClose, busy, onSubmit }: DecisionDialogProps<string>) {
  const form = useForm<RejectValues>({ resolver: zodResolver(rejectSchema), defaultValues: { reason: "" } });
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values.reason);
      form.reset();
    } catch {
      // The parent shows the server's message in its alert and toast.
    }
    onClose();
  });
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Reject this request"
      description="Rejection ends the request. The reason is shared with the submitter and kept in the audit trail."
    >
      <Form {...form}>
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          <FormField
            control={form.control}
            name="reason"
            render={({ field }) => (
              <FormItem>
                <FormLabel>Reason</FormLabel>
                <FormControl>
                  <Textarea rows={4} placeholder="Why this cannot be approved" {...field} />
                </FormControl>
                <FormDescription>Required.</FormDescription>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" variant="destructive" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Reject request
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogShell>
  );
}

function RequestInfoDialog({ open, onClose, busy, onSubmit }: DecisionDialogProps<string>) {
  const form = useForm<InfoValues>({ resolver: zodResolver(infoSchema), defaultValues: { message: "" } });
  const submit = form.handleSubmit(async (values) => {
    try {
      await onSubmit(values.message);
      form.reset();
    } catch {
      // The parent shows the server's message in its alert and toast.
    }
    onClose();
  });
  return (
    <DialogShell
      open={open}
      onClose={onClose}
      title="Ask the submitter for more information"
      description="The request goes back to the submitter. Once they resubmit, a fresh approval is created for review."
    >
      <Form {...form}>
        <form onSubmit={(event) => void submit(event)} className="space-y-4" noValidate>
          <FormField
            control={form.control}
            name="message"
            render={({ field }) => (
              <FormItem>
                <FormLabel>What do you need?</FormLabel>
                <FormControl>
                  <Textarea rows={4} placeholder="e.g. Please attach the supplier quotation." {...field} />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              Send request
            </Button>
          </DialogFooter>
        </form>
      </Form>
    </DialogShell>
  );
}
