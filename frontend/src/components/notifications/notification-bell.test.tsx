import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { notification, page } from "@/test/factories";
import { authenticatedHandlers } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { NotificationBell } from "./notification-bell";

const routes = [
  { path: "/", element: <NotificationBell /> },
  { path: "/approvals/:id", element: <div>approval detail</div> },
  { path: "/requests/:id", element: <div>request detail</div> },
  { path: "/notifications", element: <div>all notifications</div> },
];

describe("NotificationBell", () => {
  it("shows the unread count and the latest notifications", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 3 })),
      http.get(`${API_BASE_URL}/notifications`, () =>
        HttpResponse.json(page([notification(), notification({ id: "n2", kind: "request_completed", title: "PR-0002 completed", read_at: "2026-11-07T10:00:00Z", request_id: "req-2", approval_request_id: null })])),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    const trigger = await screen.findByRole("button", { name: "Notifications, 3 unread" });
    await user.click(trigger);

    expect(await screen.findByText("Approval needed: PR-0001")).toBeInTheDocument();
    expect(screen.getByText("PR-0002 completed")).toBeInTheDocument();
    expect(screen.getByText("3 unread")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All notifications" })).toHaveAttribute("href", "/notifications");
  });

  it("marks an item read and navigates to the approval", async () => {
    let marked: string | null = null;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: 1 })),
      http.get(`${API_BASE_URL}/notifications`, () => HttpResponse.json(page([notification()]))),
      http.post(`${API_BASE_URL}/notifications/:id/read`, ({ params }) => {
        marked = String(params.id);
        return HttpResponse.json(notification({ read_at: "2026-11-08T00:00:00Z" }));
      }),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: "Notifications, 1 unread" }));
    await user.click(await screen.findByRole("button", { name: /Approval needed: PR-0001/ }));

    await waitFor(() => expect(marked).toBe(notification().id));
    await waitFor(() => expect(router.state.location.pathname).toBe(`/approvals/${notification().approval_request_id}`));
  });

  it("marks everything read", async () => {
    let called = false;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/notifications/unread-count`, () => HttpResponse.json({ unread: called ? 0 : 2 })),
      http.get(`${API_BASE_URL}/notifications`, () => HttpResponse.json(page([notification()]))),
      http.post(`${API_BASE_URL}/notifications/read-all`, () => {
        called = true;
        return HttpResponse.json({ unread: 0 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: "Notifications, 2 unread" }));
    await user.click(await screen.findByRole("button", { name: "Mark all notifications as read" }));

    await waitFor(() => expect(called).toBe(true));
    expect(await screen.findByRole("button", { name: "Notifications" })).toBeInTheDocument();
  });
});
