import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { workflowDefinition } from "@/test/factories";
import { authenticatedHandlers, errorResponse, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { WorkflowsPage } from "./workflows-page";

const routes = [
  { path: "/workflows", element: <WorkflowsPage /> },
  { path: "/workflows/executions", element: <h1>Executions</h1> },
];

const definitions = [
  workflowDefinition(),
  workflowDefinition({
    id: "ffffffff-0000-4000-8000-000000000002",
    key: "expense-standard",
    name: "Expense claim",
    request_type: "EXPENSE",
    steps: [
      { name: "process_documents", type: "process_documents", config: {} },
      { name: "validate", type: "validate", config: { explain_with_ai: true } },
      { name: "approval", type: "approval", config: {} },
      { name: "create_expense_record", type: "create_record", config: { record: "expense" } },
      { name: "notify", type: "notify", config: { recipients: ["submitter", "finance"] } },
      { name: "finalize", type: "finalize", config: {} },
    ],
  }),
];

describe("WorkflowsPage", () => {
  it("renders every template with its step chain, read-only for viewers", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["workflows:view"] })),
      http.get(`${API_BASE_URL}/workflows`, () => HttpResponse.json(definitions)),
    );
    renderWithProviders(null, { routes, route: "/workflows", bootstrapAuth: true });

    const cards = await screen.findAllByTestId("workflow-card");
    expect(cards).toHaveLength(2);
    const purchase = within(cards[0]!);
    expect(purchase.getAllByText("Purchase request")).toHaveLength(2); // title + request-type badge
    const steps = purchase.getAllByRole("listitem");
    expect(steps).toHaveLength(7);
    expect(purchase.getByText("create purchase record")).toBeInTheDocument();
    expect(purchase.getByText("· record: purchase")).toBeInTheDocument();
    expect(purchase.getByText("· explain with AI")).toBeInTheDocument();
    expect(within(cards[1]!).getByText("· recipients: submitter, finance")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /edit/i })).not.toBeInTheDocument();
  });

  it("lets administrators rename a template", async () => {
    let body: unknown = null;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/workflows`, () => HttpResponse.json(definitions)),
      http.patch(`${API_BASE_URL}/workflows/${definitions[0]!.id}`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(workflowDefinition({ name: "Purchase approval (standard)" }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/workflows", bootstrapAuth: true });

    await user.click((await screen.findAllByRole("button", { name: /edit purchase request/i }))[0]!);
    const name = await screen.findByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Purchase approval (standard)");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(body).toEqual({
        name: "Purchase approval (standard)",
        description: "Documents → AI enrichment → policy validation → approvals → purchase record.",
      }),
    );
  });

  it("toggles a template and surfaces the server's refusal inline", async () => {
    let body: unknown = null;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/workflows`, () => HttpResponse.json(definitions)),
      http.patch(`${API_BASE_URL}/workflows/${definitions[0]!.id}`, async ({ request }) => {
        body = await request.json();
        return errorResponse(
          409,
          "last_active_workflow",
          "This is the only active workflow for purchase requests; new requests would have nothing to run",
        );
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/workflows", bootstrapAuth: true });

    const toggle = (await screen.findAllByRole("switch", { name: /purchase request active/i }))[0]!;
    expect(toggle).toBeChecked();
    await user.click(toggle);

    await waitFor(() => expect(body).toEqual({ is_active: false }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/only active workflow for purchase requests/i);
  });
});
