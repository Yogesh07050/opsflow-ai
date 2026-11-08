import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { PASSWORD_RULES } from "@/lib/validation";
import { API_BASE_URL } from "@/services/api-client";
import { errorResponse, meResponse, tokenResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { RegisterPage } from "./register-page";

const routes = [
  { path: "/register", element: <RegisterPage /> },
  { path: "/onboarding", element: <h1>Onboarding home</h1> },
];

async function fillForm(overrides: Partial<Record<"name" | "email" | "password" | "confirm", string>> = {}) {
  const user = userEvent.setup();
  const values = {
    name: "Alex Morgan",
    email: "alex@example.com",
    password: "Str0ng-Passw0rd",
    confirm: "Str0ng-Passw0rd",
    ...overrides,
  };
  await user.type(screen.getByLabelText(/full name/i), values.name);
  await user.type(screen.getByLabelText(/work e-mail/i), values.email);
  await user.type(screen.getByLabelText(/^password$/i), values.password);
  await user.type(screen.getByLabelText(/confirm password/i), values.confirm);
  await user.click(screen.getByRole("button", { name: /create account/i }));
}

describe("RegisterPage", () => {
  it("rejects a weak password client-side", async () => {
    renderWithProviders(null, { routes, route: "/register" });
    await fillForm({ password: "short1", confirm: "short1" });
    // Exact match: the helper text below the field ends with a period, the error message does not.
    const error = await screen.findByText(PASSWORD_RULES.message);
    expect(error).toBeInTheDocument();
    expect(error).toHaveAttribute("data-slot", "form-message");
  });

  it("rejects mismatching passwords", async () => {
    renderWithProviders(null, { routes, route: "/register" });
    await fillForm({ confirm: "Different-Passw0rd" });
    expect(await screen.findByText("Passwords do not match")).toBeInTheDocument();
  });

  it("shows a conflict error from the backend", async () => {
    server.use(
      http.post(`${API_BASE_URL}/auth/register`, () =>
        errorResponse(409, "email_taken", "An account with this e-mail already exists"),
      ),
    );
    renderWithProviders(null, { routes, route: "/register" });
    await fillForm();
    expect(await screen.findByRole("alert")).toHaveTextContent("An account with this e-mail already exists");
  });

  it("registers and continues to onboarding", async () => {
    let body: unknown = null;
    server.use(
      http.post(`${API_BASE_URL}/auth/register`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(tokenResponse({ organization: null, role: null }), { status: 201 });
      }),
      http.get(`${API_BASE_URL}/auth/me`, () =>
        HttpResponse.json(meResponse({ organization: null, role: null, permissions: [], organizations: [] })),
      ),
    );
    renderWithProviders(null, { routes, route: "/register" });
    await fillForm();

    expect(await screen.findByRole("heading", { name: "Onboarding home" })).toBeInTheDocument();
    expect(body).toEqual({ full_name: "Alex Morgan", email: "alex@example.com", password: "Str0ng-Passw0rd" });
  });
});
