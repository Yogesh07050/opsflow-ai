import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { page, requestListItem } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { RequestsPage } from "./requests-page";

const routes = [{ path: "/requests", element: <RequestsPage /> }];

describe("RequestsPage", () => {
  it("lists requests and forwards URL filters to the API", async () => {
    const seen: URL[] = [];
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/operations`, ({ request }) => {
        seen.push(new URL(request.url));
        return HttpResponse.json(
          page([
            requestListItem(),
            requestListItem({
              id: "aaaaaaaa-0000-4000-8000-000000000002",
              reference: "EX-0001",
              request_type: "EXPENSE",
              status: "COMPLETED",
              title: "Team dinner",
              amount: "184.00",
            }),
          ]),
        );
      }),
    );

    renderWithProviders(null, { routes, route: "/requests?status=DRAFT&type=PURCHASE", bootstrapAuth: true });

    expect(await screen.findByText("PR-0001")).toBeInTheDocument();
    expect(screen.getByText("EX-0001")).toBeInTheDocument();
    expect(screen.getByText("Team dinner")).toBeInTheDocument();
    expect(screen.getByText("$450.00")).toBeInTheDocument();
    expect(screen.getAllByText("Pending approval").length).toBeGreaterThan(0);

    const last = seen.at(-1);
    expect(last?.searchParams.get("status")).toBe("DRAFT");
    expect(last?.searchParams.get("request_type")).toBe("PURCHASE");
    expect(last?.searchParams.get("page_size")).toBe("20");
  });

  it("writes the search box and the 'only mine' switch into the URL and the query", async () => {
    const seen: URL[] = [];
    server.use(
      ...authenticatedHandlers(meResponse()),
      http.get(`${API_BASE_URL}/operations`, ({ request }) => {
        seen.push(new URL(request.url));
        return HttpResponse.json(page([requestListItem()]));
      }),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/requests", bootstrapAuth: true });
    await screen.findByText("PR-0001");

    await user.type(screen.getByLabelText("Search requests"), "chairs");
    await waitFor(() => expect(router.state.location.search).toContain("search=chairs"));
    await waitFor(() => expect(seen.at(-1)?.searchParams.get("search")).toBe("chairs"));

    await user.click(await screen.findByRole("switch", { name: /only mine/i }));
    await waitFor(() => expect(router.state.location.search).toContain("mine=true"));
    await waitFor(() => expect(seen.at(-1)?.searchParams.get("mine")).toBe("true"));
  });

  it("hides the 'only mine' switch and shows an empty state for employees without requests", async () => {
    server.use(
      ...authenticatedHandlers(
        meResponse({ role: "EMPLOYEE", permissions: ["requests:create", "requests:view_own", "vendors:view"] }),
      ),
      http.get(`${API_BASE_URL}/operations`, () => HttpResponse.json(page([]))),
    );
    renderWithProviders(null, { routes, route: "/requests", bootstrapAuth: true });

    expect(await screen.findByText("No requests yet")).toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /only mine/i })).not.toBeInTheDocument();
  });
});
