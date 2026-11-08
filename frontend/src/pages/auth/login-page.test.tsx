import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { errorResponse, meResponse, tokenResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { LoginPage } from "./login-page";

const routes = [
  { path: "/login", element: <LoginPage /> },
  { path: "/", element: <h1>Dashboard home</h1> },
  { path: "/onboarding", element: <h1>Onboarding home</h1> },
];

describe("LoginPage", () => {
  it("shows validation errors without calling the API", async () => {
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/login" });

    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByText("Enter a valid e-mail address")).toBeInTheDocument();
    expect(screen.getByText("Password is required")).toBeInTheDocument();
  });

  it("surfaces the backend error for wrong credentials", async () => {
    server.use(
      http.post(`${API_BASE_URL}/auth/login`, () =>
        errorResponse(401, "invalid_credentials", "Invalid e-mail or password"),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/login" });

    await user.type(screen.getByLabelText(/e-mail/i), "owner@example.com");
    await user.type(screen.getByLabelText(/password/i), "wrong-password-1");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid e-mail or password");
  });

  it("signs in and lands on the dashboard when the user has an organisation", async () => {
    let loginBody: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/auth/login`, async ({ request }) => {
        loginBody = await request.json();
        return HttpResponse.json(tokenResponse());
      }),
      http.get(`${API_BASE_URL}/auth/me`, () => HttpResponse.json(meResponse())),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/login" });

    await user.type(screen.getByLabelText(/e-mail/i), "owner@example.com");
    await user.type(screen.getByLabelText(/password/i), "Str0ng-Passw0rd-123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    expect(await screen.findByRole("heading", { name: "Dashboard home" })).toBeInTheDocument();
    expect(loginBody).toEqual({ email: "owner@example.com", password: "Str0ng-Passw0rd-123" });
  });

  it("sends users without an organisation to onboarding", async () => {
    server.use(
      http.post(`${API_BASE_URL}/auth/login`, () =>
        HttpResponse.json(tokenResponse({ organization: null, role: null })),
      ),
      http.get(`${API_BASE_URL}/auth/me`, () =>
        HttpResponse.json(meResponse({ organization: null, role: null, permissions: [], organizations: [] })),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/login" });

    await user.type(screen.getByLabelText(/e-mail/i), "new@example.com");
    await user.type(screen.getByLabelText(/password/i), "Str0ng-Passw0rd-123");
    await user.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(screen.getByRole("heading", { name: "Onboarding home" })).toBeInTheDocument());
  });
});
