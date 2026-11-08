import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { approval, managerBrief } from "@/test/factories";
import { authenticatedHandlers, errorResponse, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { Approval } from "@/types/api";

import { ApprovalDetailPage } from "./approval-detail-page";

const APPROVAL_ID = "bbbbbbbb-0000-4000-8000-000000000001";
const routes = [
  { path: "/approvals/:id", element: <ApprovalDetailPage /> },
  { path: "/approvals", element: <h1>Inbox</h1> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

/** Minimal server state: GET returns whatever the last decision produced (as the real API would). */
let current: Approval;

function respondWith(updated: Approval) {
  current = updated;
  return HttpResponse.json(updated);
}

function render(data: Approval) {
  current = data;
  server.use(
    ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["approvals:decide", "requests:view_all"] })),
    http.get(`${API_BASE_URL}/approvals/${APPROVAL_ID}`, () => HttpResponse.json(current)),
  );
  return renderWithProviders(null, { routes, route: `/approvals/${APPROVAL_ID}`, bootstrapAuth: true });
}

describe("ApprovalDetailPage", () => {
  it("renders the request context, policy rule and history without decision controls when the user may not decide", async () => {
    render(approval({ can_decide: false }));

    expect(await screen.findByRole("heading", { name: /approval · pr-0001/i })).toBeInTheDocument();
    expect(screen.getByText("Office chairs for the design team")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /open request/i })).toHaveAttribute("href", "/requests/aaaaaaaa-0000-4000-8000-000000000001");
    expect(screen.getByText("Up to 500")).toBeInTheDocument(); // policy rule tier
    expect(within(screen.getByRole("list", { name: /approval history/i })).getByText(/approval created/i)).toBeInTheDocument();
    expect(screen.getByText(/waiting for maya manager/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reject" })).not.toBeInTheDocument();
    // Commenting is still possible.
    expect(screen.getByRole("button", { name: /post comment/i })).toBeInTheDocument();
  });

  it("approves with an optional comment", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/approvals/${APPROVAL_ID}/approve`, async ({ request }) => {
        body = await request.json();
        return respondWith(
          approval({
            status: "APPROVED",
            can_decide: false,
            decided_by: managerBrief,
            decided_at: "2026-11-07T10:00:00Z",
            history: [
              ...approval().history,
              { id: "h2", action: "APPROVED", actor: managerBrief, comment: "Looks good", details: null, created_at: "2026-11-07T10:00:00Z" },
            ],
          }),
        );
      }),
    );
    render(approval());
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Approve" }));
    await user.type(await screen.findByLabelText(/comment \(optional\)/i), "Looks good");
    await user.click(screen.getByRole("button", { name: /confirm approval/i }));

    await waitFor(() => expect(body).toEqual({ comment: "Looks good" }));
    expect(await screen.findByText("Approved", { selector: "span" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Approve" })).not.toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: /approval history/i })).getByText("Looks good")).toBeInTheDocument();
  });

  it("requires a reason to reject and sends it", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/approvals/${APPROVAL_ID}/reject`, async ({ request }) => {
        body = await request.json();
        return respondWith(approval({ status: "REJECTED", can_decide: false, decision_reason: "Budget frozen" }));
      }),
    );
    render(approval());
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Reject" }));
    await user.click(await screen.findByRole("button", { name: /reject request/i }));
    expect(await screen.findByText(/give a reason of at least 3 characters/i)).toBeInTheDocument();
    expect(body).toBeNull();

    await user.type(screen.getByLabelText(/reason/i), "Budget frozen");
    await user.click(screen.getByRole("button", { name: /reject request/i }));
    await waitFor(() => expect(body).toEqual({ reason: "Budget frozen" }));
    expect(await screen.findByText("Budget frozen")).toBeInTheDocument();
  });

  it("requests information and posts comments", async () => {
    let infoBody: unknown = null;
    let commentBody: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/approvals/${APPROVAL_ID}/request-information`, async ({ request }) => {
        infoBody = await request.json();
        return respondWith(approval({ status: "INFO_REQUESTED", can_decide: false }));
      }),
      http.post(`${API_BASE_URL}/approvals/${APPROVAL_ID}/comments`, async ({ request }) => {
        commentBody = await request.json();
        return respondWith(
          approval({
            history: [
              ...approval().history,
              { id: "h3", action: "COMMENTED", actor: managerBrief, comment: "Checking with finance", details: null, created_at: "2026-11-07T09:30:00Z" },
            ],
          }),
        );
      }),
    );
    render(approval());
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText(/add a comment/i), "Checking with finance");
    await user.click(screen.getByRole("button", { name: /post comment/i }));
    await waitFor(() => expect(commentBody).toEqual({ comment: "Checking with finance" }));
    expect(await screen.findByText("Checking with finance", { selector: "p" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /request information/i }));
    await user.type(await screen.findByLabelText(/what do you need/i), "Please attach the quotation");
    await user.click(screen.getByRole("button", { name: /send request/i }));
    await waitFor(() => expect(infoBody).toEqual({ message: "Please attach the quotation" }));
    expect(await screen.findByText("Information requested", { selector: "span" })).toBeInTheDocument();
  });

  it("shows the server's refusal when a decision is not allowed", async () => {
    server.use(
      http.post(`${API_BASE_URL}/approvals/${APPROVAL_ID}/approve`, () =>
        errorResponse(409, "approval_resolved", "This approval has already been decided"),
      ),
    );
    render(approval());
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Approve" }));
    await user.click(await screen.findByRole("button", { name: /confirm approval/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This approval has already been decided");
  });
});
