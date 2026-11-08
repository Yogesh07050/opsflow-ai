import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { notification, page } from "@/test/factories";
import { authenticatedHandlers } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { NotificationsPage } from "./notifications-page";

const routes = [
  { path: "/notifications", element: <NotificationsPage /> },
  { path: "/requests/:id", element: <div>request detail</div> },
];

describe("NotificationsPage", () => {
  it("lists notifications with read state and e-mail hints", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 1 })),
      http.get(`${API_BASE_URL}/notifications`, () =>
        HttpResponse.json(
          page([
            notification(),
            notification({ id: "n2", kind: "request_completed", title: "PR-0002 completed", read_at: "2026-11-07T10:00:00Z", email_status: "skipped", approval_request_id: null, request_id: "req-2" }),
          ]),
        ),
      ),
    );
    renderWithProviders(null, { routes, route: "/notifications", bootstrapAuth: true });

    expect(await screen.findByText("Approval needed: PR-0001")).toBeInTheDocument();
    expect(screen.getByText("PR-0002 completed")).toBeInTheDocument();
    expect(screen.getByText("No e-mail relay configured")).toBeInTheDocument();
    expect(screen.getByText("1 unread.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Mark ".*" as read/ })).toHaveLength(1);
  });

  it("filters to unread only through the URL", async () => {
    const seen: string[] = [];
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 1 })),
      http.get(`${API_BASE_URL}/notifications`, ({ request }) => {
        seen.push(new URL(request.url).searchParams.get("unread_only") ?? "none");
        return HttpResponse.json(page([notification()]));
      }),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/notifications", bootstrapAuth: true });

    await screen.findByText("Approval needed: PR-0001");
    await user.click(screen.getByRole("switch", { name: "Unread only" }));

    await waitFor(() => expect(router.state.location.search).toBe("?unread=1"));
    await waitFor(() => expect(seen).toContain("true"));
  });

  it("marks one and all notifications read", async () => {
    let markedOne: string | null = null;
    let markedAll = false;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 2 })),
      http.get(`${API_BASE_URL}/notifications`, () => HttpResponse.json(page([notification(), notification({ id: "n2", title: "Second" })]))),
      http.post(`${API_BASE_URL}/notifications/:id/read`, ({ params }) => {
        markedOne = String(params.id);
        return HttpResponse.json(notification({ read_at: "2026-11-08T00:00:00Z" }));
      }),
      http.post(`${API_BASE_URL}/notifications/read-all`, () => {
        markedAll = true;
        return HttpResponse.json({ unread: 0 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/notifications", bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: 'Mark "Second" as read' }));
    await waitFor(() => expect(markedOne).toBe("n2"));

    await user.click(screen.getByRole("button", { name: "Mark all read" }));
    await waitFor(() => expect(markedAll).toBe(true));
    expect(await screen.findByText("All notifications marked as read")).toBeInTheDocument();
  });

  it("opens the linked request and marks it read on the way", async () => {
    let marked: string | null = null;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 1 })),
      http.get(`${API_BASE_URL}/notifications`, () =>
        HttpResponse.json(page([notification({ approval_request_id: null, request_id: "req-9" })])),
      ),
      http.post(`${API_BASE_URL}/notifications/:id/read`, ({ params }) => {
        marked = String(params.id);
        return HttpResponse.json(notification({ read_at: "2026-11-08T00:00:00Z" }));
      }),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/notifications", bootstrapAuth: true });

    await user.click(await screen.findByRole("link", { name: "Open" }));

    await waitFor(() => expect(marked).toBe(notification().id));
    await waitFor(() => expect(router.state.location.pathname).toBe("/requests/req-9"));
  });
});
