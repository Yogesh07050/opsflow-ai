import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { executionListItem, page } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { ExecutionsPage } from "./executions-page";

const routes = [
  { path: "/workflows/executions", element: <ExecutionsPage /> },
  { path: "/workflows/executions/:id", element: <h1>Execution detail</h1> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

describe("ExecutionsPage", () => {
  it("lists executions with status, timings and duration", async () => {
    const queries: URLSearchParams[] = [];
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["workflows:view"] })),
      http.get(`${API_BASE_URL}/executions`, ({ request }) => {
        queries.push(new URL(request.url).searchParams);
        return HttpResponse.json(
          page([
            executionListItem(),
            executionListItem({
              id: "eeeeeeee-0000-4000-8000-000000000002",
              status: "COMPLETED",
              outcome: "completed",
              started_at: "2026-11-06T09:00:00Z",
              finished_at: "2026-11-06T11:15:00Z",
              request: { ...executionListItem().request, reference: "PR-0002", title: "Monitor arms" },
            }),
          ]),
        );
      }),
    );
    renderWithProviders(null, { routes, route: "/workflows/executions?status=WAITING", bootstrapAuth: true });

    const rows = await screen.findAllByTestId("execution-row");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByText("Waiting")).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText("Completed")).toHaveLength(2); // status + outcome
    expect(within(rows[1]!).getByText("2h 15m")).toBeInTheDocument();
    expect(queries[0]?.get("status")).toBe("WAITING");
  });

  it("navigates to the detail page from a row", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["workflows:view"] })),
      http.get(`${API_BASE_URL}/executions`, () => HttpResponse.json(page([executionListItem()]))),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/workflows/executions", bootstrapAuth: true });

    await user.click((await screen.findAllByTestId("execution-row"))[0]!);
    await waitFor(() => expect(screen.getByRole("heading", { name: "Execution detail" })).toBeInTheDocument());
  });

  it("shows an empty state", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["workflows:view"] })),
      http.get(`${API_BASE_URL}/executions`, () => HttpResponse.json(page([]))),
    );
    renderWithProviders(null, { routes, route: "/workflows/executions", bootstrapAuth: true });
    expect(await screen.findByText("No executions yet")).toBeInTheDocument();
  });
});
