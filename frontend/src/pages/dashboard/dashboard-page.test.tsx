import { screen, waitFor, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { approvalListItem, overviewMetrics, page, requestListItem } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { Permission } from "@/types/api";

import { DashboardPage } from "./dashboard-page";

const EMPLOYEE_PERMISSIONS: Permission[] = ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"];
const MANAGER_PERMISSIONS: Permission[] = [
  ...EMPLOYEE_PERMISSIONS,
  "requests:view_all",
  "documents:view_all",
  "approvals:decide",
  "workflows:view",
  "expenses:view_all",
  "purchases:view_all",
  "analytics:view",
  "audit:view",
];

const routes = [{ path: "/", element: <DashboardPage /> }];

function dashboardHandlers() {
  const seen = { pendingCount: 0, approvals: 0, requests: [] as URL[] };
  server.use(
    http.get(`${API_BASE_URL}/organizations/current/summary`, () =>
      HttpResponse.json({ members_total: 4, members_by_role: { OWNER: 1, ADMIN: 1, MANAGER: 1, EMPLOYEE: 1 }, pending_invitations: 0, created_at: "2026-11-01T10:00:00Z" }),
    ),
    http.get(`${API_BASE_URL}/analytics/overview`, ({ request }) => {
      const url = new URL(request.url);
      expect(url.searchParams.get("date_from")).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      return HttpResponse.json(overviewMetrics({ completed: 7, rejected: 2, pending_approval: 3, total_amount_completed: "12345.50" }));
    }),
    http.get(`${API_BASE_URL}/operations`, ({ request }) => {
      const url = new URL(request.url);
      seen.requests.push(url);
      if (url.searchParams.get("mine") === "true") {
        return HttpResponse.json(
          page([
            requestListItem({ id: "r1", reference: "PR-0001", status: "PENDING_APPROVAL" }),
            requestListItem({ id: "r2", reference: "PR-0002", status: "NEEDS_INFORMATION" }),
            requestListItem({ id: "r3", reference: "EX-0001", request_type: "EXPENSE", status: "COMPLETED" }),
            requestListItem({ id: "r4", reference: "PR-0003", status: "DRAFT" }),
          ]),
        );
      }
      return HttpResponse.json(
        page([
          requestListItem({ id: "r1", reference: "PR-0001", title: "Office chairs for the design team" }),
          requestListItem({ id: "r3", reference: "EX-0001", request_type: "EXPENSE", title: "Team dinner", amount: "184.00", status: "COMPLETED" }),
        ]),
      );
    }),
    http.get(`${API_BASE_URL}/approvals/pending-count`, () => {
      seen.pendingCount += 1;
      return HttpResponse.json({ pending: 3 });
    }),
    http.get(`${API_BASE_URL}/approvals`, () => {
      seen.approvals += 1;
      return HttpResponse.json(page([approvalListItem({ id: "ap1" })]));
    }),
    http.get(`${API_BASE_URL}/audit-logs`, () =>
      HttpResponse.json(
        page([
          {
            id: "log-1",
            organization_id: null,
            actor: { id: "u1", email: "ethan@example.com", full_name: "Ethan Employee" },
            event_type: "request.submitted",
            entity_type: "request",
            entity_id: "r1",
            details: {},
            created_at: "2026-11-07T09:05:00Z",
          },
        ]),
      ),
    ),
  );
  return seen;
}

describe("DashboardPage", () => {
  it("shows an approver their inbox count, pending approvals and the 30-day figures", async () => {
    server.use(...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: MANAGER_PERMISSIONS })));
    const seen = dashboardHandlers();
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    const inbox = await screen.findByRole("link", { name: "Awaiting your approval" });
    expect(inbox).toHaveAttribute("href", "/approvals?mine=true");
    await waitFor(() => expect(inbox).toHaveTextContent("3"));

    const open = screen.getByRole("link", { name: "My open requests" });
    await waitFor(() => expect(open).toHaveTextContent("3")); // 4 mine, one completed
    expect(open).toHaveTextContent("2 need your input");

    expect(screen.getByRole("link", { name: "Completed (30 days)" })).toHaveTextContent("7");
    expect(screen.getByRole("link", { name: "Amount approved (30 days)" })).toHaveTextContent("$12,345.50");

    const pending = await screen.findByRole("list", { name: "Pending approvals" });
    expect(within(pending).getByText("PR-0001")).toBeInTheDocument();
    expect(within(pending).getByRole("link")).toHaveAttribute("href", "/approvals/ap1");

    const recent = screen.getByRole("list", { name: "Recent requests" });
    expect(within(recent).getByText("Team dinner")).toBeInTheDocument();
    expect(within(recent).getAllByRole("link")[0]).toHaveAttribute("href", "/requests/r1");
    expect(within(recent).getByText("Completed")).toBeInTheDocument();

    expect(screen.getByText("Ethan Employee")).toBeInTheDocument(); // recent activity
    expect(screen.queryByText("Getting started")).not.toBeInTheDocument();
    expect(seen.pendingCount).toBeGreaterThan(0);
  });

  it("hides approval widgets from employees and keeps the quick actions", async () => {
    server.use(...authenticatedHandlers(meResponse({ role: "EMPLOYEE", permissions: EMPLOYEE_PERMISSIONS })));
    const seen = dashboardHandlers();
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    await screen.findByRole("link", { name: "My open requests" });
    expect(screen.queryByText("Awaiting your approval")).not.toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Pending approvals" })).not.toBeInTheDocument();
    expect(screen.getByText("Your role")).toBeInTheDocument();

    expect(screen.getByRole("link", { name: /new purchase/i })).toHaveAttribute("href", "/requests/new?type=PURCHASE");
    expect(screen.getByRole("link", { name: /new expense/i })).toHaveAttribute("href", "/requests/new?type=EXPENSE");
    expect(screen.getByRole("link", { name: /onboard vendor/i })).toHaveAttribute("href", "/requests/new?type=VENDOR_ONBOARDING");
    expect(screen.getByText("Your latest requests.")).toBeInTheDocument();

    await waitFor(() => expect(seen.requests.length).toBeGreaterThan(0));
    expect(seen.pendingCount).toBe(0);
    expect(seen.approvals).toBe(0);
  });

  it("offers the getting-started checklist while the organisation is empty", async () => {
    server.use(...authenticatedHandlers());
    dashboardHandlers();
    server.use(
      http.get(`${API_BASE_URL}/organizations/current/summary`, () =>
        HttpResponse.json({ members_total: 1, members_by_role: { OWNER: 1, ADMIN: 0, MANAGER: 0, EMPLOYEE: 0 }, pending_invitations: 0, created_at: "2026-11-01T10:00:00Z" }),
      ),
      http.get(`${API_BASE_URL}/operations`, () => HttpResponse.json(page([]))),
    );
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    expect(await screen.findByText("Getting started")).toBeInTheDocument();
    expect(screen.getByText("No requests yet")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Create the first request" })).toHaveAttribute("href", "/requests/new?type=PURCHASE");
    expect(screen.getByRole("link", { name: "Add managers and employees" })).toHaveAttribute("href", "/settings/members");
  });
});
