import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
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
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { queryKeys } from "@/lib/query-keys";
import { ApiError, errorMessage } from "@/services/api-client";
import { integrationsApi } from "@/services/integrations";
import type { Integration } from "@/types/api";

import { CheckboxGroup } from "../policies/checkbox-group";
import {
  emptyIntegrationForm,
  integrationFormSchema,
  integrationToForm,
  toCreatePayload,
  toUpdatePayload,
  type IntegrationFormValues,
} from "./integration-schema";

interface IntegrationDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** When set the dialog edits this integration, otherwise it creates a new one. */
  integration?: Integration | null;
  events: string[];
}

export function IntegrationDialog({ open, onOpenChange, integration, events }: IntegrationDialogProps) {
  const queryClient = useQueryClient();
  const editing = Boolean(integration);
  const form = useForm<IntegrationFormValues>({
    resolver: zodResolver(integrationFormSchema),
    defaultValues: integration ? integrationToForm(integration, events) : emptyIntegrationForm(events),
  });
  const kind = form.watch("kind");

  useEffect(() => {
    if (open) form.reset(integration ? integrationToForm(integration, events) : emptyIntegrationForm(events));
  }, [open, integration, events, form]);

  const mutation = useMutation({
    mutationFn: (values: IntegrationFormValues) =>
      integration
        ? integrationsApi.update(integration.id, toUpdatePayload(values))
        : integrationsApi.create(toCreatePayload(values)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.integrations.all });
      toast.success(editing ? "Integration updated" : "Integration created");
      onOpenChange(false);
    },
    onError: (error) => {
      if (ApiError.is(error)) {
        if (error.code === "integration_name_taken") {
          form.setError("name", { type: "server", message: error.message });
          return;
        }
        if (error.code === "secret_required") {
          form.setError("secret", { type: "server", message: error.message });
          return;
        }
        if (error.status === 422 && Array.isArray(error.details)) {
          let mapped = false;
          for (const detail of error.details as { loc?: (string | number)[]; msg?: string }[]) {
            const field = (detail.loc ?? []).filter((p) => p !== "body" && p !== "config").pop();
            const known: (keyof IntegrationFormValues)[] = [
              "name",
              "secret",
              "host",
              "port",
              "username",
              "from_email",
              "from_name",
              "url",
              "events",
              "description",
            ];
            if (typeof field === "string" && (known as string[]).includes(field) && detail.msg) {
              form.setError(field as keyof IntegrationFormValues, { type: "server", message: detail.msg });
              mapped = true;
            }
          }
          if (mapped) return;
        }
      }
      toast.error(errorMessage(error, "Could not save the integration"));
    },
  });

  const submit = form.handleSubmit((values) => {
    if (!editing && values.kind === "WEBHOOK" && !values.secret.trim()) {
      form.setError("secret", { message: "Webhooks need a signing secret" });
      return;
    }
    mutation.mutate(values);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${integration?.name}` : "New integration"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Change the configuration or rotate the secret. Secrets are stored encrypted and never shown again."
              : "Connect an outbound e-mail relay or a signed webhook endpoint."}
          </DialogDescription>
        </DialogHeader>

        <Form {...form}>
          <form onSubmit={submit} noValidate className="space-y-5">
            {!editing ? (
              <FormField
                control={form.control}
                name="kind"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Type</FormLabel>
                    <FormControl>
                      <RadioGroup
                        value={field.value}
                        onValueChange={field.onChange}
                        className="grid gap-3 sm:grid-cols-2"
                        aria-label="Integration type"
                      >
                        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
                          <RadioGroupItem value="WEBHOOK" id="kind-webhook" className="mt-0.5" />
                          <span>
                            <span className="block text-sm font-medium">Webhook</span>
                            <span className="block text-xs text-muted-foreground">
                              Signed JSON events to your ERP, Slack bridge or data warehouse.
                            </span>
                          </span>
                        </label>
                        <label className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 has-[[data-state=checked]]:border-primary">
                          <RadioGroupItem value="SMTP" id="kind-smtp" className="mt-0.5" />
                          <span>
                            <span className="block text-sm font-medium">SMTP e-mail</span>
                            <span className="block text-xs text-muted-foreground">
                              Deliver notification e-mails through your own mail server.
                            </span>
                          </span>
                        </label>
                      </RadioGroup>
                    </FormControl>
                  </FormItem>
                )}
              />
            ) : null}

            <FormField
              control={form.control}
              name="name"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Name</FormLabel>
                  <FormControl>
                    <Input {...field} placeholder={kind === "SMTP" ? "Company mail" : "Partner ERP"} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {kind === "SMTP" ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField
                  control={form.control}
                  name="host"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Host</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="smtp.example.com" autoComplete="off" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="port"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Port</FormLabel>
                      <FormControl>
                        <Input {...field} inputMode="numeric" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="username"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <Input {...field} autoComplete="off" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="secret"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{editing ? "New password (rotate)" : "Password"}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="password"
                          autoComplete="new-password"
                          placeholder={editing && integration?.has_secret ? "Leave blank to keep the current one" : ""}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="from_email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>From address</FormLabel>
                      <FormControl>
                        <Input {...field} type="email" placeholder="ops@example.com" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="from_name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>From name</FormLabel>
                      <FormControl>
                        <Input {...field} placeholder="OpsFlow AI" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="tls_mode"
                  render={({ field }) => (
                    <FormItem className="sm:col-span-2">
                      <FormLabel>Encryption</FormLabel>
                      <FormControl>
                        <RadioGroup
                          value={field.value}
                          onValueChange={field.onChange}
                          className="flex flex-wrap gap-4"
                          aria-label="SMTP encryption"
                        >
                          <label className="flex items-center gap-2 text-sm">
                            <RadioGroupItem value="starttls" /> STARTTLS (587)
                          </label>
                          <label className="flex items-center gap-2 text-sm">
                            <RadioGroupItem value="ssl" /> Implicit SSL (465)
                          </label>
                          <label className="flex items-center gap-2 text-sm">
                            <RadioGroupItem value="none" /> None (local relay only)
                          </label>
                        </RadioGroup>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            ) : (
              <div className="space-y-4">
                <FormField
                  control={form.control}
                  name="url"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Endpoint URL</FormLabel>
                      <FormControl>
                        <Input {...field} type="url" placeholder="https://partner.example.com/hooks/opsflow" />
                      </FormControl>
                      <FormDescription>Production deployments only accept https.</FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="secret"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{editing ? "Rotate signing secret" : "Signing secret"}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          type="password"
                          autoComplete="new-password"
                          placeholder={editing ? "Leave blank to keep the current secret" : "Shared HMAC secret"}
                        />
                      </FormControl>
                      <FormDescription>
                        Every delivery carries <code className="font-mono text-xs">X-OpsFlow-Signature: t=…,v1=…</code>, an
                        HMAC-SHA256 of <code className="font-mono text-xs">{"<t>.<body>"}</code> with this secret.
                      </FormDescription>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="events"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Events</FormLabel>
                      <CheckboxGroup
                        label="Subscribed events"
                        options={events.map((event) => ({ value: event, label: event }))}
                        value={field.value}
                        onChange={field.onChange}
                        columns={2}
                      />
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="description"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Description</FormLabel>
                      <FormControl>
                        <Textarea {...field} rows={2} placeholder="What the receiving system does with these events" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="accept_inbound"
                  render={({ field }) => (
                    <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3">
                      <div>
                        <FormLabel>Accept inbound calls</FormLabel>
                        <FormDescription>
                          Let the partner post signed notes back to a request through this integration.
                        </FormDescription>
                      </div>
                      <FormControl>
                        <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Accept inbound calls" />
                      </FormControl>
                    </FormItem>
                  )}
                />
              </div>
            )}

            {editing ? (
              <FormField
                control={form.control}
                name="is_enabled"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between gap-4 rounded-lg border p-3">
                    <div>
                      <FormLabel>Enabled</FormLabel>
                      <FormDescription>Disabled integrations receive no deliveries and send no mail.</FormDescription>
                    </div>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Enabled" />
                    </FormControl>
                  </FormItem>
                )}
              />
            ) : null}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending}>
                {mutation.isPending ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
                {editing ? "Save changes" : "Create integration"}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
