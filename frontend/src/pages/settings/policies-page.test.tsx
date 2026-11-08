import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { organizationPolicies } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { OrganizationPolicies } from "@/types/api";

import { PoliciesPage } from "./policies-page";

const MANAGER_PERMISSIONS = ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"] as const;

function mountPolicies(policies: OrganizationPolicies = organizationPolicies()) {
  server.use(http.get(`${API_BASE_URL}/organizations/current/policies`, () => HttpResponse.json(policies)));
}

describe("PoliciesPage", () => {
  it("renders the stored thresholds and tiers", async () => {
    server.use(...authenticatedHandlers());
    mountPolicies();
    renderWithProviders(<PoliciesPage />, { bootstrapAuth: true });

    const tier1 = await screen.findByRole("group", { name: "Approval tier 1" });
    expect(within(tier1).getByLabelText("Up to amount")).toHaveValue("500");
    expect(within(tier1).getByLabelText("Label")).toHaveValue("Up to 500");
    const tier3 = screen.getByRole("group", { name: "Approval tier 3" });
    expect(within(tier3).getByLabelText("Up to amount")).toHaveValue("");
    expect(screen.getByLabelText("Quotation required above")).toHaveValue("1000");
    expect(screen.getByLabelText("Quotation variance tolerance (%)")).toHaveValue("10");
    expect(screen.getByText("Hardware")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save policies" })).toBeInTheDocument();
  });

  it("refuses a second unbounded tier before calling the API", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.put(`${API_BASE_URL}/organizations/current/policies`, () => {
        throw new Error("PUT must not be called for an invalid form");
      }),
    );
    mountPolicies();
    const user = userEvent.setup();
    renderWithProviders(<PoliciesPage />, { bootstrapAuth: true });

    await screen.findByRole("group", { name: "Approval tier 1" });
    await user.click(screen.getByRole("button", { name: "Add tier" }));
    expect(screen.getByRole("group", { name: "Approval tier 4" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save policies" }));

    expect(await screen.findByText(/Only one tier may have no upper bound/)).toBeInTheDocument();
  });

  it("sends the full payload with decimal strings and sorted tiers", async () => {
    let body: OrganizationPolicies | null = null;
    server.use(
      ...authenticatedHandlers(),
      http.put(`${API_BASE_URL}/organizations/current/policies`, async ({ request }) => {
        body = (await request.json()) as OrganizationPolicies;
        return HttpResponse.json(body);
      }),
    );
    mountPolicies();
    const user = userEvent.setup();
    renderWithProviders(<PoliciesPage />, { bootstrapAuth: true });

    await screen.findByRole("group", { name: "Approval tier 1" });
    await user.click(screen.getByRole("tab", { name: "Expenses" }));
    const limit = await screen.findByLabelText("Per-expense limit");
    await user.clear(limit);
    await user.type(limit, "250");
    await user.click(screen.getByRole("button", { name: "Save policies" }));

    await waitFor(() => expect(body).not.toBeNull());
    const sent = body as unknown as OrganizationPolicies;
    expect(sent.expense.max_amount).toBe("250");
    expect(sent.expense.max_age_days).toBe(90);
    expect(sent.purchase.approval_tiers).toEqual([
      { max_amount: "500", roles: ["MANAGER"], label: "Up to 500" },
      { max_amount: "5000", roles: ["MANAGER"], label: "501 - 5,000" },
      { max_amount: null, roles: ["MANAGER", "OWNER"], label: "Above 5,000" },
    ]);
    expect(sent.purchase.quotation_variance_tolerance).toBe("0.10");
    expect(sent.purchase.quotation_required_above).toBe("1000");
    expect(sent.vendor.required_documents).toEqual(["VENDOR_REGISTRATION"]);
    expect(await screen.findByText(/Policies saved/)).toBeInTheDocument();
  });

  it("is read-only without the policies:manage permission", async () => {
    server.use(...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: [...MANAGER_PERMISSIONS] })));
    mountPolicies();
    renderWithProviders(<PoliciesPage />, { bootstrapAuth: true });

    const tier1 = await screen.findByRole("group", { name: "Approval tier 1" });
    expect(screen.getByText("Read-only")).toBeInTheDocument();
    expect(within(tier1).getByLabelText("Up to amount")).toBeDisabled();
    expect(screen.getByLabelText("Quotation required above")).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Save policies" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add tier" })).not.toBeInTheDocument();
  });
});
