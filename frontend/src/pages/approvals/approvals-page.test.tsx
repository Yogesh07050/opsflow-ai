import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { approvalListItem, page } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { Permission } from "@/types/api";

import { ApprovalsPage } from "./approvals-page";

const MANAGER_PERMISSIONS: Permission[] = [
  "organization:view",
  "members:view",
  "requests:create",
  "requests:view_own",
  "requests:view_all",
  "approvals:decide",
  "workflows:view",
];
const EMPLOYEE_PERMISSIONS: Permission[] = ["organization:view", "members:view", "requests:create", "requests:view_own"];

const routes = [
  { path: "/approvals", element: <ApprovalsPage /> },
  { path: "/approvals/:id", element: <h1>Approval detail</h1> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

function listHandler(onQuery?: (params: URLSearchParams) => void) {
  return http.get(`${API_BASE_URL}/approvals`, ({ request }) => {
    onQuery?.(new URL(request.url).searchParams);
    return HttpResponse.json(
      page([
        approvalListItem(),
        approvalListItem({
          id: "bbbbbbbb-0000-4000-8000-000000000002",
          status: "APPROVED",
          request: { ...approvalListItem().request, reference: "PR-0002", title: "Monitor arms", amount: "320.00" },
        }),
      ]),
    );
  });
}

describe("ApprovalsPage", () => {
  it("renders the inbox with the pending count for approvers", async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: MANAGER_PERMISSIONS })),
      listHandler((params) => queries.push(params)),
      http.get(`${API_BASE_URL}/approvals/pending-count`, () => HttpResponse.json({ pending: 3 })),
    );
    renderWithProviders(null, { routes, route: "/approvals", bootstrapAuth: true });

    const rows = await screen.findAllByTestId("approval-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Office chairs for the design team")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("$450.00")).toBeInTheDocument();
    expect(within(rows[0]!).getByText("Manager")).toBeInTheDocument();
    expect(await screen.findByText("3 pending")).toBeInTheDocument();
    // The default view asks the API for pending approvals only.
    expect(queries[0]?.get("status")).toBe("PENDING");
    expect(screen.getByRole("switch", { name: /assigned to me/i })).toBeInTheDocument();
  });

  it("switches tabs and the 'mine' filter through the URL", async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: MANAGER_PERMISSIONS })),
      listHandler((params) => queries.push(params)),
      http.get(`${API_BASE_URL}/approvals/pending-count`, () => HttpResponse.json({ pending: 1 })),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/approvals", bootstrapAuth: true });
    await screen.findAllByTestId("approval-row");

    await user.click(screen.getByRole("tab", { name: "All" }));
    await waitFor(() => expect(router.state.location.search).toBe("?status=ALL"));
    await waitFor(() => expect(queries.at(-1)?.has("status")).toBe(false));

    await user.click(screen.getByRole("switch", { name: /assigned to me/i }));
    await waitFor(() => expect(router.state.location.search).toContain("mine=true"));
    await waitFor(() => expect(queries.at(-1)?.get("mine")).toBe("true"));

    await user.click(screen.getByRole("tab", { name: "Pending" }));
    await waitFor(() => expect(router.state.location.search).toContain("status=PENDING"));
  });

  it("hides approver controls from submitters and links to the request", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "EMPLOYEE", permissions: EMPLOYEE_PERMISSIONS })),
      listHandler(),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/approvals?request_id=aaaaaaaa-0000-4000-8000-000000000001", bootstrapAuth: true });

    await screen.findAllByTestId("approval-row");
    expect(screen.queryByRole("switch", { name: /assigned to me/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/pending$/)).not.toBeInTheDocument();
    expect(screen.getByText("Showing approvals for one request.")).toBeInTheDocument();

    await user.click(screen.getAllByRole("link", { name: /open request pr-0001/i })[0]!);
    expect(await screen.findByRole("heading", { name: "Request page" })).toBeInTheDocument();
  });

  it("shows an empty state when nothing is waiting", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: MANAGER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/approvals`, () => HttpResponse.json(page([]))),
      http.get(`${API_BASE_URL}/approvals/pending-count`, () => HttpResponse.json({ pending: 0 })),
    );
    renderWithProviders(null, { routes, route: "/approvals", bootstrapAuth: true });
    expect(await screen.findByText("Nothing waiting for you")).toBeInTheDocument();
  });
});
