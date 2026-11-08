import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { integration, page, webhookDelivery } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { IntegrationCreatePayload, IntegrationUpdatePayload } from "@/types/api";

import { IntegrationsPage } from "./integrations-page";

const EVENTS = ["request.submitted", "request.completed", "approval.decided", "integration.test"];

const smtp = integration({
  id: "50505050-0000-4000-8000-000000000002",
  kind: "SMTP",
  name: "Company mail",
  config: { host: "smtp.example.com", port: 587, username: "ops", from_email: "ops@example.com", from_name: null, use_tls: true, use_ssl: false },
  last_tested_at: null,
  last_test_ok: null,
  last_test_message: null,
});

function baseHandlers(items = [integration(), smtp], deliveries = [webhookDelivery()]) {
  return [
    ...authenticatedHandlers(),
    http.get(`${API_BASE_URL}/ai/status`, () =>
      HttpResponse.json({
        provider: "groq",
        model: "openai/gpt-oss-120b",
        base_url: "https://api.groq.com/openai/v1",
        configured: true,
        timeout_seconds: 60,
        max_retries: 3,
      }),
    ),
    http.get(`${API_BASE_URL}/integrations/events`, () => HttpResponse.json(EVENTS)),
    http.get(`${API_BASE_URL}/integrations/deliveries`, () => HttpResponse.json(page(deliveries))),
    http.get(`${API_BASE_URL}/integrations`, () => HttpResponse.json(page(items))),
  ];
}

describe("IntegrationsPage", () => {
  it("lists integrations, the AI provider and deliveries", async () => {
    server.use(...baseHandlers());
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    expect((await screen.findAllByText("Partner ERP")).length).toBeGreaterThan(0);
    expect(screen.getByText("Company mail")).toBeInTheDocument();
    expect(screen.getByText("openai/gpt-oss-120b")).toBeInTheDocument();
    expect(screen.getByText("Configured")).toBeInTheDocument();
    expect(screen.getByText("request.submitted")).toBeInTheDocument();
    expect(screen.getAllByText(/smtp\.example\.com:587/).length).toBeGreaterThan(0);
  });

  it("hides everything from members without integrations:manage", async () => {
    server.use(...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["organization:view"] })));
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    expect(await screen.findByText("Administrators only")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "New integration" })).not.toBeInTheDocument();
  });

  it("creates a webhook with its secret and selected events", async () => {
    let body: IntegrationCreatePayload | null = null;
    server.use(
      ...baseHandlers(),
      http.post(`${API_BASE_URL}/integrations`, async ({ request }) => {
        body = (await request.json()) as IntegrationCreatePayload;
        return HttpResponse.json(integration({ id: "new", name: body.name }), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await screen.findAllByText("Partner ERP");
    await user.click(screen.getByRole("button", { name: "New integration" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "Data warehouse");
    await user.type(within(dialog).getByLabelText("Endpoint URL"), "https://dw.example.com/opsflow");
    await user.type(within(dialog).getByLabelText("Signing secret"), "whsec_123456");
    // unsubscribe from one event
    await user.click(within(dialog).getByLabelText("integration.test"));
    await user.click(within(dialog).getByLabelText("Accept inbound calls"));
    await user.click(within(dialog).getByRole("button", { name: "Create integration" }));

    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({
      kind: "WEBHOOK",
      name: "Data warehouse",
      config: {
        url: "https://dw.example.com/opsflow",
        events: ["request.submitted", "request.completed", "approval.decided"],
        description: null,
        accept_inbound: true,
      },
      secret: "whsec_123456",
      is_enabled: true,
    });
    expect(await screen.findByText("Integration created")).toBeInTheDocument();
  });

  it("requires a signing secret for new webhooks", async () => {
    server.use(...baseHandlers());
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await screen.findAllByText("Partner ERP");
    await user.click(screen.getByRole("button", { name: "New integration" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Name"), "No secret");
    await user.type(within(dialog).getByLabelText("Endpoint URL"), "https://x.example.com/h");
    await user.click(within(dialog).getByRole("button", { name: "Create integration" }));

    expect(await within(dialog).findByText("Webhooks need a signing secret")).toBeInTheDocument();
  });

  it("runs a live test and shows the outcome inline", async () => {
    server.use(
      ...baseHandlers(),
      http.post(`${API_BASE_URL}/integrations/${integration().id}/test`, () =>
        HttpResponse.json({ ok: false, message: "HTTP 503", details: { delivery_id: "d1", response_status: 503 } }),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await screen.findAllByText("Partner ERP");
    await user.click(screen.getByRole("button", { name: "Test Partner ERP" }));

    expect(await screen.findByRole("status")).toHaveTextContent("Test: HTTP 503 (HTTP 503)");
  });

  it("toggles the enabled flag with a PATCH", async () => {
    let patch: { id: string; body: IntegrationUpdatePayload } | null = null;
    server.use(
      ...baseHandlers(),
      http.patch(`${API_BASE_URL}/integrations/:id`, async ({ request, params }) => {
        patch = { id: String(params.id), body: (await request.json()) as IntegrationUpdatePayload };
        return HttpResponse.json(integration({ is_enabled: false }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await user.click(await screen.findByRole("switch", { name: "Disable Partner ERP" }));

    await waitFor(() => expect(patch).not.toBeNull());
    expect(patch).toEqual({ id: integration().id, body: { is_enabled: false } });
    expect(await screen.findByText("Partner ERP disabled")).toBeInTheDocument();
  });

  it("redelivers a failed webhook delivery", async () => {
    const failed = webhookDelivery({ id: "fail-1", status: "RETRYING", attempts: 2, error: "HTTP 503", response_status: 503 });
    let redelivered: string | null = null;
    server.use(
      ...baseHandlers([integration(), smtp], [failed]),
      http.post(`${API_BASE_URL}/integrations/deliveries/:id/redeliver`, ({ params }) => {
        redelivered = String(params.id);
        return HttpResponse.json(webhookDelivery({ id: "fail-1", attempts: 3 }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: "Redeliver request.submitted" }));

    await waitFor(() => expect(redelivered).toBe("fail-1"));
    expect(await screen.findByText("Delivered (HTTP 200)")).toBeInTheDocument();
  });

  it("deletes an integration after confirmation", async () => {
    let deleted: string | null = null;
    server.use(
      ...baseHandlers(),
      http.delete(`${API_BASE_URL}/integrations/:id`, ({ params }) => {
        deleted = String(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<IntegrationsPage />, { bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: "More actions for Company mail" }));
    await user.click(await screen.findByRole("menuitem", { name: "Delete" }));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() => expect(deleted).toBe(smtp.id));
  });
});
