import { z } from "zod";

import type {
  Integration,
  IntegrationCreatePayload,
  IntegrationUpdatePayload,
  SMTPConfig,
  WebhookConfig,
} from "@/types/api";

export type TlsMode = "starttls" | "ssl" | "none";

/** One flat form for both kinds; `superRefine` applies the kind-specific rules. */
export const integrationFormSchema = z
  .object({
    kind: z.enum(["SMTP", "WEBHOOK"]),
    name: z.string().trim().min(2, "Use at least 2 characters").max(120, "Keep it under 120 characters"),
    is_enabled: z.boolean(),
    secret: z.string().max(512, "Too long"),
    // SMTP
    host: z.string().trim().max(255),
    port: z.string().trim(),
    username: z.string().trim().max(255),
    from_email: z.string().trim(),
    from_name: z.string().trim().max(120, "Keep it under 120 characters"),
    tls_mode: z.enum(["starttls", "ssl", "none"]),
    // Webhook
    url: z.string().trim(),
    events: z.array(z.string()),
    description: z.string().trim().max(500, "Keep it under 500 characters"),
    accept_inbound: z.boolean(),
  })
  .superRefine((values, ctx) => {
    if (values.kind === "SMTP") {
      if (!values.host) ctx.addIssue({ code: "custom", path: ["host"], message: "Enter the SMTP host" });
      const port = Number(values.port);
      if (!/^\d+$/.test(values.port) || port < 1 || port > 65535) {
        ctx.addIssue({ code: "custom", path: ["port"], message: "Port must be between 1 and 65535" });
      }
      if (!z.email().safeParse(values.from_email).success) {
        ctx.addIssue({ code: "custom", path: ["from_email"], message: "Enter a valid sender address" });
      }
    } else {
      if (!/^https?:\/\/\S+$/i.test(values.url)) {
        ctx.addIssue({ code: "custom", path: ["url"], message: "Enter an http(s) URL" });
      }
      if (values.events.length === 0) {
        ctx.addIssue({ code: "custom", path: ["events"], message: "Subscribe to at least one event" });
      }
    }
  });

export type IntegrationFormValues = z.infer<typeof integrationFormSchema>;

export function emptyIntegrationForm(allEvents: string[]): IntegrationFormValues {
  return {
    kind: "WEBHOOK",
    name: "",
    is_enabled: true,
    secret: "",
    host: "",
    port: "587",
    username: "",
    from_email: "",
    from_name: "",
    tls_mode: "starttls",
    url: "",
    events: allEvents,
    description: "",
    accept_inbound: false,
  };
}

export function isSmtpConfig(integration: Integration): integration is Integration & { config: SMTPConfig } {
  return integration.kind === "SMTP";
}

export function isWebhookConfig(integration: Integration): integration is Integration & { config: WebhookConfig } {
  return integration.kind === "WEBHOOK";
}

export function integrationToForm(integration: Integration, allEvents: string[]): IntegrationFormValues {
  const base = emptyIntegrationForm(allEvents);
  if (isSmtpConfig(integration)) {
    const cfg = integration.config;
    return {
      ...base,
      kind: "SMTP",
      name: integration.name,
      is_enabled: integration.is_enabled,
      host: cfg.host,
      port: String(cfg.port),
      username: cfg.username ?? "",
      from_email: cfg.from_email,
      from_name: cfg.from_name ?? "",
      tls_mode: cfg.use_ssl ? "ssl" : cfg.use_tls ? "starttls" : "none",
    };
  }
  if (isWebhookConfig(integration)) {
    const cfg = integration.config;
    return {
      ...base,
      kind: "WEBHOOK",
      name: integration.name,
      is_enabled: integration.is_enabled,
      url: cfg.url,
      events: cfg.events,
      description: cfg.description ?? "",
      accept_inbound: cfg.accept_inbound,
    };
  }
  return { ...base, name: integration.name, is_enabled: integration.is_enabled };
}

function configFromForm(values: IntegrationFormValues): Record<string, unknown> {
  if (values.kind === "SMTP") {
    const config: SMTPConfig = {
      host: values.host,
      port: Number(values.port),
      username: values.username || null,
      from_email: values.from_email,
      from_name: values.from_name || null,
      use_tls: values.tls_mode === "starttls",
      use_ssl: values.tls_mode === "ssl",
    };
    return config as unknown as Record<string, unknown>;
  }
  const config: WebhookConfig = {
    url: values.url,
    events: values.events,
    description: values.description || null,
    accept_inbound: values.accept_inbound,
  };
  return config as unknown as Record<string, unknown>;
}

export function toCreatePayload(values: IntegrationFormValues): IntegrationCreatePayload {
  return {
    kind: values.kind,
    name: values.name,
    config: configFromForm(values),
    ...(values.secret ? { secret: values.secret } : {}),
    is_enabled: values.is_enabled,
  };
}

export function toUpdatePayload(values: IntegrationFormValues): IntegrationUpdatePayload {
  return {
    name: values.name,
    config: configFromForm(values),
    is_enabled: values.is_enabled,
    ...(values.secret ? { secret: values.secret } : {}),
  };
}

/** One-line summary for the table. */
export function integrationSummary(integration: Integration): string {
  if (isSmtpConfig(integration)) {
    const cfg = integration.config;
    const mode = cfg.use_ssl ? "SSL" : cfg.use_tls ? "STARTTLS" : "plain";
    return `${cfg.host}:${cfg.port} · ${mode} · from ${cfg.from_email}`;
  }
  if (isWebhookConfig(integration)) {
    const cfg = integration.config;
    const count = cfg.events.length;
    return `${cfg.url} · ${count} event${count === 1 ? "" : "s"}${cfg.accept_inbound ? " · inbound" : ""}`;
  }
  return "";
}
