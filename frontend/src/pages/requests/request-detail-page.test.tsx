import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { document, execution, managerBrief, operationRequest, page } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { OperationRequest, RequestTimeline } from "@/types/api";

import { RequestDetailPage } from "./request-detail-page";

const routes = [{ path: "/requests/:id", element: <RequestDetailPage /> }];

function timeline(requestId: string): RequestTimeline {
  return {
    request_id: requestId,
    entries: [
      { at: "2026-11-07T09:00:00Z", kind: "audit", title: "Created", detail: "request.created", actor: null, status: null, data: null },
      { at: "2026-11-07T09:05:00Z", kind: "step", title: "Workflow step: validate", detail: null, actor: null, status: "COMPLETED", data: null },
      { at: "2026-11-07T09:05:30Z", kind: "approval", title: "Approval created (MANAGER)", detail: null, actor: managerBrief, status: "PENDING", data: null },
    ],
  };
}

function detailHandlers(request: OperationRequest) {
  return [
    ...authenticatedHandlers(meResponse()),
    http.get(`${API_BASE_URL}/operations/${request.id}`, () => HttpResponse.json(request)),
    http.get(`${API_BASE_URL}/operations/${request.id}/timeline`, () => HttpResponse.json(timeline(request.id))),
    http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page([document()]))),
    http.get(`${API_BASE_URL}/documents/:id`, () => HttpResponse.json(document())),
  ];
}

describe("RequestDetailPage", () => {
  it("renders the request, AI insights, validation, documents, timeline and only the allowed actions", async () => {
    const request = operationRequest();
    server.use(...detailHandlers(request));
    renderWithProviders(null, { routes, route: `/requests/${request.id}`, bootstrapAuth: true });

    expect(await screen.findByRole("heading", { name: request.title })).toBeInTheDocument();
    expect(screen.getByText("PR-0001")).toBeInTheDocument();
    expect(screen.getByText(request.ai_summary as string)).toBeInTheDocument();
    expect(screen.getByText("Assistive — does not approve")).toBeInTheDocument();
    expect(screen.getByText("Policy validation")).toBeInTheDocument();
    expect(screen.getByText("Passed")).toBeInTheDocument();
    expect(screen.getByText("Approval route")).toBeInTheDocument();
    expect(await screen.findByText("quotation.pdf")).toBeInTheDocument();
    expect(screen.getAllByText("Nimbus Tech Ltd").length).toBeGreaterThan(0);
    expect(await screen.findByText("Workflow step: validate")).toBeInTheDocument();
    expect(screen.getByText("Approval created (MANAGER)")).toBeInTheDocument();

    expect(screen.getByRole("button", { name: /cancel request/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /submit for approval/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /resubmit/i })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /approvals for this request/i })).toHaveAttribute("href", `/approvals?request_id=${request.id}`);
    expect(screen.getByRole("link", { name: /workflow execution/i })).toHaveAttribute(
      "href",
      `/workflows/executions/${request.current_execution_id}`,
    );
  });

  it("cancels with a reason", async () => {
    const request = operationRequest();
    let body: unknown = null;
    server.use(
      ...detailHandlers(request),
      http.post(`${API_BASE_URL}/operations/${request.id}/cancel`, async ({ request: req }) => {
        body = await req.json();
        return HttpResponse.json({ ...request, status: "CANCELLED", allowed_actions: [] });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: `/requests/${request.id}`, bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: /cancel request/i }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Reason (optional)"), "No longer needed");
    await user.click(within(dialog).getByRole("button", { name: /cancel request/i }));

    await waitFor(() => expect(body).toEqual({ reason: "No longer needed" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("shows the information request and resubmits with a message", async () => {
    const request = operationRequest({
      status: "NEEDS_INFORMATION",
      information_request: "Please attach the supplier quote.",
      information_requested_at: "2026-11-07T10:00:00Z",
      allowed_actions: ["edit", "resubmit", "cancel"],
    });
    let body: unknown = null;
    server.use(
      ...detailHandlers(request),
      http.post(`${API_BASE_URL}/operations/${request.id}/resubmit`, async ({ request: req }) => {
        body = await req.json();
        return HttpResponse.json({ ...request, status: "PENDING_APPROVAL", information_request: null, allowed_actions: ["cancel"] });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: `/requests/${request.id}`, bootstrapAuth: true });

    expect(await screen.findByText("More information is needed")).toBeInTheDocument();
    expect(screen.getAllByText("Please attach the supplier quote.").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: /^edit$/i })).toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: /^resubmit$/i })[0] as HTMLElement);
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Message (optional)"), "Quote attached.");
    await user.click(within(dialog).getByRole("button", { name: /^resubmit$/i }));

    await waitFor(() => expect(body).toEqual({ message: "Quote attached." }));
  });

  it("explains failures and retries the workflow execution", async () => {
    const request = operationRequest({
      status: "FAILED",
      failure_reason: "ai_provider_error: groq returned HTTP 503",
      allowed_actions: ["retry", "cancel"],
    });
    let retried = false;
    server.use(
      ...detailHandlers(request),
      http.post(`${API_BASE_URL}/executions/${request.current_execution_id}/retry`, () => {
        retried = true;
        return HttpResponse.json(execution({ status: "WAITING", retry_count: 1 }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: `/requests/${request.id}`, bootstrapAuth: true });

    expect(await screen.findByText("The workflow failed")).toBeInTheDocument();
    expect(screen.getByText("ai_provider_error: groq returned HTTP 503")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /retry workflow/i }));
    await waitFor(() => expect(retried).toBe(true));
  });
});
