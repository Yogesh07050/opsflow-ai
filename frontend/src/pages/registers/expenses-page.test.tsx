import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { expense, page } from "@/test/factories";
import { OWNER_PERMISSIONS, authenticatedHandlers, errorResponse, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { ExpensesPage } from "./expenses-page";

const routes = [
  { path: "/expenses", element: <ExpensesPage /> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
  { path: "/documents", element: <h1>Documents page</h1> },
];

const employeeMe = meResponse({
  role: "EMPLOYEE",
  permissions: ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"],
});
const totals = { RECORDED: { count: 2, amount: "276.00" }, REIMBURSED: { count: 1, amount: "92.00" } };

describe("ExpensesPage", () => {
  it("shows totals per status and the expense rows", async () => {
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/expenses/totals`, () => HttpResponse.json(totals)),
      http.get(`${API_BASE_URL}/expenses`, () =>
        HttpResponse.json(
          page([
            expense(),
            expense({ id: "20202020-0000-4000-8000-000000000002", reference: "EX-0002", merchant: "Metro Taxi", amount: "92.00", status: "REIMBURSED", reimbursed_at: "2026-11-08T08:00:00Z", receipt_document_id: null }),
          ]),
        ),
      ),
    );
    renderWithProviders(null, { routes, route: "/expenses", bootstrapAuth: true });

    expect(await screen.findByText("EX-0001")).toBeInTheDocument();
    expect(screen.getByText("$276.00")).toBeInTheDocument();
    expect(screen.getByText("2 expenses")).toBeInTheDocument();
    expect(screen.getByText("$92.00", { selector: ".text-2xl" })).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByText("Hartley Bistro")).toBeInTheDocument();
    expect(within(table).getByText("Reimbursed")).toBeInTheDocument();
    expect(within(table).getByText("Recorded")).toBeInTheDocument();
    expect(within(table).getByText("No receipt")).toBeInTheDocument();
    // Employees get no reimbursement column.
    expect(screen.queryByRole("button", { name: /mark reimbursed/i })).not.toBeInTheDocument();
  });

  it("marks an expense as reimbursed after confirmation", async () => {
    let posted: string | null = null;
    server.use(
      ...authenticatedHandlers(meResponse({ role: "OWNER", permissions: OWNER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/expenses/totals`, () => HttpResponse.json(totals)),
      http.get(`${API_BASE_URL}/expenses`, () =>
        HttpResponse.json(page([expense(posted ? { status: "REIMBURSED", reimbursed_at: "2026-11-08T08:00:00Z" } : {})])),
      ),
      http.post(`${API_BASE_URL}/expenses/:id/reimbursed`, ({ params }) => {
        posted = String(params.id);
        return HttpResponse.json(expense({ status: "REIMBURSED", reimbursed_at: "2026-11-08T08:00:00Z" }));
      }),
    );
    renderWithProviders(null, { routes, route: "/expenses", bootstrapAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /mark reimbursed/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("no money moves through OpsFlow");
    await user.click(within(dialog).getByRole("button", { name: "Mark reimbursed" }));

    await waitFor(() => expect(posted).toBe("20202020-0000-4000-8000-000000000001"));
    expect(await within(screen.getByRole("table")).findByText("Reimbursed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /mark reimbursed/i })).not.toBeInTheDocument();
  });

  it("surfaces the backend conflict when an expense was already reimbursed", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "OWNER", permissions: OWNER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/expenses/totals`, () => HttpResponse.json(totals)),
      http.get(`${API_BASE_URL}/expenses`, () => HttpResponse.json(page([expense()]))),
      http.post(`${API_BASE_URL}/expenses/:id/reimbursed`, () =>
        errorResponse(409, "already_reimbursed", "This expense is already marked as reimbursed"),
      ),
    );
    renderWithProviders(null, { routes, route: "/expenses", bootstrapAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /mark reimbursed/i }));
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Mark reimbursed" }));

    expect(await screen.findByText("This expense is already marked as reimbursed")).toBeInTheDocument();
  });

  it("forwards date and status filters from the URL", async () => {
    const captured: { params: URLSearchParams | null } = { params: null };
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/expenses/totals`, () => HttpResponse.json({})),
      http.get(`${API_BASE_URL}/expenses`, ({ request }) => {
        captured.params = new URL(request.url).searchParams;
        return HttpResponse.json(page([]));
      }),
    );
    renderWithProviders(null, { routes, route: "/expenses?status=RECORDED&date_from=2026-11-01&date_to=2026-11-30", bootstrapAuth: true });

    expect(await screen.findByText("No expenses match these filters")).toBeInTheDocument();
    expect(captured.params?.get("status")).toBe("RECORDED");
    expect(captured.params?.get("date_from")).toBe("2026-11-01");
    expect(captured.params?.get("date_to")).toBe("2026-11-30");
    expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(2); // empty totals
  });
});
