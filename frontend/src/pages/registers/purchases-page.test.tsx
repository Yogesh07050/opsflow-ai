import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { page, purchaseRecord } from "@/test/factories";
import { OWNER_PERMISSIONS, authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { PurchasesPage } from "./purchases-page";

const routes = [
  { path: "/purchases", element: <PurchasesPage /> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

const employeeMe = meResponse({
  role: "EMPLOYEE",
  permissions: ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"],
});

describe("PurchasesPage", () => {
  it("lists purchase records with amounts and status", async () => {
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/purchases`, () =>
        HttpResponse.json(
          page([
            purchaseRecord(),
            purchaseRecord({ id: "10101010-0000-4000-8000-000000000002", reference: "PO-0002", status: "ORDERED", amount: "7200.00", title: "MacBooks" }),
          ]),
        ),
      ),
    );
    renderWithProviders(null, { routes, route: "/purchases", bootstrapAuth: true });

    expect(await screen.findByRole("button", { name: "PO-0001" })).toBeInTheDocument();
    expect(screen.getByText("$450.00")).toBeInTheDocument();
    expect(screen.getByText("$7,200.00")).toBeInTheDocument();
    const table = screen.getByRole("table");
    expect(within(table).getByRole("cell", { name: "Approved" })).toBeInTheDocument();
    expect(within(table).getByRole("cell", { name: "Ordered" })).toBeInTheDocument();
  });

  it("hides status changes from users without requests:manage", async () => {
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/purchases`, () => HttpResponse.json(page([purchaseRecord()]))),
    );
    renderWithProviders(null, { routes, route: "/purchases", bootstrapAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for PO-0001" }));
    expect(await screen.findByRole("menuitem", { name: "View details" })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /mark ordered/i })).not.toBeInTheDocument();

    // The detail sheet has no action buttons either.
    await user.click(screen.getByRole("menuitem", { name: "View details" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("Office chair")).toBeInTheDocument(); // line item
    expect(within(sheet).getByText("Maya Manager")).toBeInTheDocument(); // approval chain
    expect(within(sheet).queryByRole("button", { name: /mark ordered/i })).not.toBeInTheDocument();
  });

  it("lets procurement mark a purchase as ordered after confirming", async () => {
    let patched: { id: string; body: unknown } | null = null;
    server.use(
      ...authenticatedHandlers(meResponse({ role: "OWNER", permissions: OWNER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/purchases`, () =>
        HttpResponse.json(page([purchaseRecord(patched ? { status: "ORDERED" } : {})])),
      ),
      http.patch(`${API_BASE_URL}/purchases/:id/status`, async ({ params, request }) => {
        patched = { id: String(params.id), body: await request.json() };
        return HttpResponse.json(purchaseRecord({ status: "ORDERED" }));
      }),
    );
    renderWithProviders(null, { routes, route: "/purchases", bootstrapAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for PO-0001" }));
    await user.click(await screen.findByRole("menuitem", { name: "Mark ordered" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("nothing is ordered or paid from OpsFlow");
    await user.click(within(dialog).getByRole("button", { name: "Mark ordered" }));

    await waitFor(() => expect(patched).toEqual({ id: "10101010-0000-4000-8000-000000000001", body: { status: "ORDERED" } }));
    expect(await within(screen.getByRole("table")).findByRole("cell", { name: "Ordered" })).toBeInTheDocument();
  });

  it("passes the status filter from the URL to the API", async () => {
    let status: string | null = null;
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/purchases`, ({ request }) => {
        status = new URL(request.url).searchParams.get("status");
        return HttpResponse.json(page([]));
      }),
    );
    renderWithProviders(null, { routes, route: "/purchases?status=RECEIVED", bootstrapAuth: true });

    expect(await screen.findByText("No purchases match these filters")).toBeInTheDocument();
    expect(status).toBe("RECEIVED");
  });
});
