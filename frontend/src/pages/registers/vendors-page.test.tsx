import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { page, vendor } from "@/test/factories";
import { OWNER_PERMISSIONS, authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { VendorsPage } from "./vendors-page";

const routes = [
  { path: "/vendors", element: <VendorsPage /> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

const employeeMe = meResponse({
  role: "EMPLOYEE",
  permissions: ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"],
});

describe("VendorsPage", () => {
  it("lists vendors and opens the detail sheet", async () => {
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/vendors`, () =>
        HttpResponse.json(
          page([
            vendor(),
            vendor({ id: "30303030-0000-4000-8000-000000000002", legal_name: "Acme Freight Services", status: "INACTIVE", trading_name: null, website: "acme-freight.example.com" }),
          ]),
        ),
      ),
    );
    renderWithProviders(null, { routes, route: "/vendors", bootstrapAuth: true });
    const user = userEvent.setup();

    expect(await screen.findByRole("button", { name: "Nimbus Logistics GmbH" })).toBeInTheDocument();
    expect(screen.getByText("Active")).toBeInTheDocument();
    expect(screen.getByText("Inactive")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Acme Freight Services" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("link", { name: /acme-freight.example.com/ })).toHaveAttribute("rel", "noopener noreferrer");
    expect(within(sheet).getByRole("link", { name: "Open the onboarding request" })).toHaveAttribute(
      "href",
      "/requests/aaaaaaaa-0000-4000-8000-000000000003",
    );
    // Employees cannot change the status.
    expect(within(sheet).queryByRole("button", { name: /activate vendor/i })).not.toBeInTheDocument();
  });

  it("lets admins deactivate a vendor after confirming", async () => {
    let patched: { id: string; body: unknown } | null = null;
    server.use(
      ...authenticatedHandlers(meResponse({ role: "OWNER", permissions: OWNER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/vendors`, () => HttpResponse.json(page([vendor(patched ? { status: "INACTIVE" } : {})]))),
      http.patch(`${API_BASE_URL}/vendors/:id/status`, async ({ params, request }) => {
        patched = { id: String(params.id), body: await request.json() };
        return HttpResponse.json(vendor({ status: "INACTIVE" }));
      }),
    );
    renderWithProviders(null, { routes, route: "/vendors", bootstrapAuth: true });
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for Nimbus Logistics GmbH" }));
    await user.click(await screen.findByRole("menuitem", { name: "Deactivate" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Deactivate Nimbus Logistics GmbH?");
    await user.click(within(dialog).getByRole("button", { name: "Deactivate" }));

    await waitFor(() => expect(patched).toEqual({ id: "30303030-0000-4000-8000-000000000001", body: { status: "INACTIVE" } }));
    expect(await screen.findByText("Inactive")).toBeInTheDocument();
  });

  it("forwards search and status filters to the API", async () => {
    const captured: { params: URLSearchParams | null } = { params: null };
    server.use(
      ...authenticatedHandlers(employeeMe),
      http.get(`${API_BASE_URL}/vendors`, ({ request }) => {
        captured.params = new URL(request.url).searchParams;
        return HttpResponse.json(page([]));
      }),
    );
    renderWithProviders(null, { routes, route: "/vendors?status=INACTIVE&search=nimbus", bootstrapAuth: true });

    expect(await screen.findByText("No vendors match these filters")).toBeInTheDocument();
    expect(captured.params?.get("status")).toBe("INACTIVE");
    expect(captured.params?.get("search")).toBe("nimbus");
    expect(screen.getByLabelText("Search vendors")).toHaveValue("nimbus");
  });
});
