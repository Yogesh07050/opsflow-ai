import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, CircleAlert, Copy, Loader2, UserPlus } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";

import { RoleBadge } from "@/components/common/role-badge";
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
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, formatDate } from "@/lib/format";
import { inviteSchema, type InviteValues } from "@/lib/validation";
import { errorMessage } from "@/services/api-client";
import { organizationsApi } from "@/services/organizations";
import { ROLES, type InvitationCreated, type Role } from "@/types/api";

export function InviteMemberDialog() {
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<InvitationCreated | null>(null);
  const [copied, setCopied] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { email: "", role: "EMPLOYEE" },
  });

  const invite = useMutation({
    mutationFn: (values: InviteValues) => organizationsApi.invite(values),
    onSuccess: async (invitation) => {
      setCreated(invitation);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["organization", "invitations"] }),
        queryClient.invalidateQueries({ queryKey: ["organization", "summary"] }),
        queryClient.invalidateQueries({ queryKey: ["audit-logs"] }),
      ]);
      toast.success(`Invitation created for ${invitation.email}`);
    },
    onError: (error) => setServerError(errorMessage(error, "Could not create the invitation")),
  });

  const reset = () => {
    form.reset({ email: "", role: "EMPLOYEE" });
    setCreated(null);
    setCopied(false);
    setServerError(null);
  };

  const copyLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.accept_url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error("Clipboard unavailable — copy the link manually");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <UserPlus className="size-4" aria-hidden="true" />
          Invite member
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>Invitation ready</DialogTitle>
              <DialogDescription>
                Share this link with <span className="font-medium text-foreground">{created.email}</span>. They
                will join as <RoleBadge role={created.role} className="align-middle" /> once they accept. The link
                is valid until {formatDate(created.expires_at)} and is shown only once.
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2">
              <Input readOnly value={created.accept_url} aria-label="Invitation link" className="font-mono text-xs" />
              <Button type="button" variant="outline" onClick={() => void copyLink()} aria-label="Copy invitation link">
                {copied ? <Check className="size-4 text-success" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              E-mail delivery is configured in Integrations (upcoming phase); until then, send the link yourself.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={reset}>
                Invite another
              </Button>
              <Button type="button" onClick={() => setOpen(false)}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Invite a member</DialogTitle>
              <DialogDescription>They will receive a link to join your organisation with the chosen role.</DialogDescription>
            </DialogHeader>
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit((values) => {
                  setServerError(null);
                  invite.mutate(values);
                })}
                className="space-y-4"
                noValidate
              >
                <FormField
                  control={form.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>E-mail</FormLabel>
                      <FormControl>
                        <Input type="email" placeholder="colleague@company.com" autoComplete="off" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="role"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Role</FormLabel>
                      <Select value={field.value} onValueChange={(value) => field.onChange(value as Role)}>
                        <FormControl>
                          <SelectTrigger aria-label="Role">
                            <SelectValue placeholder="Select a role" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {ROLES.map((role) => (
                            <SelectItem key={role} value={role}>
                              {ROLE_LABELS[role]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormDescription>{ROLE_DESCRIPTIONS[field.value]}</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {serverError ? (
                  <Alert variant="destructive" role="alert">
                    <CircleAlert className="size-4" aria-hidden="true" />
                    <AlertDescription>{serverError}</AlertDescription>
                  </Alert>
                ) : null}
                <DialogFooter>
                  <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={invite.isPending}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={invite.isPending}>
                    {invite.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                    Send invitation
                  </Button>
                </DialogFooter>
              </form>
            </Form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
