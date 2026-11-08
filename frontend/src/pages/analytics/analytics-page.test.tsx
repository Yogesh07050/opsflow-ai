import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { approvalMetrics, operationsMetrics, overviewMetrics } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { ApprovalMetrics, OperationsMetrics, OverviewMetrics } from "@/types/api";

import { AnalyticsPage } from "./analytics-page";

interface Captured {
  overview: URL[];
  operations: URL[];
  approvals: URL[];
}

function analyticsHandlers(
  data: { overview?: OverviewMetrics; operations?: OperationsMetrics; approvals?: ApprovalMetrics } = {},
): Captured {
  const captured: Captured = { overview: [], operations: [], approvals: [] };
  server.use(
    http.get(`${API_BASE_URL}/analytics/overview`, ({ request }) => {
      captured.overview.push(new URL(request.url));
      return HttpResponse.json(data.overview ?? overviewMetrics());
    }),
    http.get(`${API_BASE_URL}/analytics/operations`, ({ request }) => {
      captured.operations.push(new URL(request.url));
      return HttpResponse.json(data.operations ?? operationsMetrics());
    }),
    http.get(`${API_BASE_URL}/analytics/approvals`, ({ request }) => {
      captured.approvals.push(new URL(request.url));
      return HttpResponse.json(data.approvals ?? approvalMetrics());
    }),
  );
  return captured;
}

const routes = [{ path: "/analytics", element: <AnalyticsPage /> }];

describe("AnalyticsPage", () => {
  it("renders the overview and approval KPIs from the API", async () => {
    server.use(...authenticatedHandlers());
    analyticsHandlers();
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });

    expect(await screen.findByRole("heading", { name: "Analytics" })).toBeInTheDocument();
    const totals = await screen.findByText("Total requests");
    expect(totals.parentElement).toHaveTextContent("42");
    expect(screen.getByText("Amount completed").parentElement).toHaveTextContent("$18,450");
    expect(screen.getByText("Approval rate").parentElement).toHaveTextContent("88%");
    expect(screen.getByText("Avg. processing time").parentElement).toHaveTextContent("1h 30m");
    expect(screen.getByText("Pending decisions").parentElement).toHaveTextContent("5");
    expect(screen.getByText("Turnaround").parentElement).toHaveTextContent("1h 0m");

    // Approver table lists every approver with their figures.
    const approvers = screen.getByRole("table");
    expect(within(approvers).getByText("Maya Manager")).toBeInTheDocument();
    expect(within(approvers).getByText("24")).toBeInTheDocument();
  });

  it("sends the selected date range and request type to every endpoint", async () => {
    server.use(...authenticatedHandlers());
    const captured = analyticsHandlers();
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/analytics?request_type=EXPENSE", bootstrapAuth: true });

    await screen.findByText("Total requests");
    await waitFor(() => expect(captured.overview.length).toBeGreaterThan(0));
    const first = captured.overview[0]!;
    expect(first.searchParams.get("request_type")).toBe("EXPENSE");
    expect(first.searchParams.get("date_from")).toMatch(/^\d{4}-\d{2}-\d{2}$/); // default: last 30 days
    expect(captured.operations[0]!.searchParams.get("request_type")).toBe("EXPENSE");
    expect(captured.approvals[0]!.searchParams.get("request_type")).toBe("EXPENSE");

    await user.click(screen.getByRole("button", { name: /date range/i }));
    await user.click(await screen.findByRole("button", { name: "All time" }));

    await waitFor(() => {
      const last = captured.overview[captured.overview.length - 1]!;
      expect(last.searchParams.get("date_from")).toBeNull();
      expect(last.searchParams.get("request_type")).toBe("EXPENSE");
    });
    expect(screen.getByRole("button", { name: /date range: all time/i })).toBeInTheDocument();
  });

  it("applies a custom range from the filter footer", async () => {
    server.use(...authenticatedHandlers());
    const captured = analyticsHandlers();
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });
    await screen.findByText("Total requests");

    await user.click(screen.getByRole("button", { name: /date range/i }));
    const from = await screen.findByLabelText("From");
    await user.clear(from);
    await user.type(from, "2026-10-01");
    await user.type(screen.getByLabelText("To"), "2026-10-31");
    await user.click(screen.getByRole("button", { name: "Apply range" }));

    await waitFor(() => {
      const last = captured.approvals[captured.approvals.length - 1]!;
      expect(last.searchParams.get("date_from")).toBe("2026-10-01");
      expect(last.searchParams.get("date_to")).toBe("2026-10-31");
    });
  });

  it("exposes every chart as an accessible image with a table twin", async () => {
    server.use(...authenticatedHandlers());
    analyticsHandlers();
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });
    await screen.findByText("Total requests");

    const images = await screen.findAllByRole("img");
    expect(images.some((img) => img.getAttribute("aria-label")?.includes("13 created, 9 completed, 1 rejected"))).toBe(true);
    expect(images.some((img) => img.getAttribute("aria-label")?.includes("highest is Hardware with 12 requests"))).toBe(true);

    // Legend present for the three-series chart.
    expect(screen.getByRole("list", { name: "Legend" })).toHaveTextContent("Created");

    // Toggle the category chart to its table view.
    const toggles = screen.getAllByRole("button", { name: "Table" });
    expect(toggles.length).toBeGreaterThanOrEqual(5);
    await user.click(toggles[0]!); // Requests per day
    const table = await screen.findByRole("table", { name: "Requests per day" });
    expect(within(table).getByText("Created")).toBeInTheDocument();
    expect(within(table).getAllByRole("row")).toHaveLength(4); // header + 3 days
    expect(screen.getByRole("button", { name: "Chart" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows empty states when the period has no requests", async () => {
    server.use(...authenticatedHandlers());
    analyticsHandlers({
      overview: overviewMetrics({ total_requests: 0, completed: 0, pending_approval: 0, rejected: 0, failed: 0, in_progress: 0, approval_rate: null, total_amount_completed: "0", by_type: [], by_status: [] }),
      operations: operationsMetrics({ series: [], by_category: [], by_priority: [], top_submitters: [] }),
      approvals: approvalMetrics({ pending: 0, pending_by_role: [], by_approver: [] }),
    });
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });

    expect(await screen.findByText("No requests were created in this period.")).toBeInTheDocument();
    expect(screen.getAllByText("Nothing to chart yet").length).toBeGreaterThanOrEqual(5);
    expect(screen.getByText("No decisions yet")).toBeInTheDocument();
    expect(screen.getByText("Approval rate").parentElement).toHaveTextContent("—");
    expect(screen.queryByRole("button", { name: "Table" })).not.toBeInTheDocument();
  });

  it("tells users without the analytics permission that figures are scoped to them", async () => {
    server.use(
      ...authenticatedHandlers(
        meResponse({ role: "EMPLOYEE", permissions: ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"] }),
      ),
    );
    analyticsHandlers();
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });
    expect(await screen.findByText(/your requests only/i)).toBeInTheDocument();
  });

  it("surfaces API errors with a retry", async () => {
    server.use(...authenticatedHandlers());
    analyticsHandlers();
    server.use(
      http.get(`${API_BASE_URL}/analytics/overview`, () =>
        HttpResponse.json({ error: { code: "server_error", message: "Analytics are temporarily unavailable" } }, { status: 500 }),
      ),
    );
    renderWithProviders(null, { routes, route: "/analytics", bootstrapAuth: true });
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Analytics are temporarily unavailable");
    expect(within(alert).getByRole("button", { name: /try again/i })).toBeInTheDocument();
  });
});
