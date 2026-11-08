import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { anonymousHandlers, authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { ProtectedRoute, RequireOrganization } from "./protected-route";

const routes = [
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <RequireOrganization />,
        children: [{ path: "/", element: <h1>Secret dashboard</h1> }],
      },
      { path: "/onboarding", element: <h1>Onboarding page</h1> },
    ],
  },
  { path: "/login", element: <h1>Login page</h1> },
];

describe("route guards", () => {
  it("redirects anonymous visitors to the login page", async () => {
    server.use(...anonymousHandlers());
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });
    expect(await screen.findByRole("heading", { name: "Login page" })).toBeInTheDocument();
  });

  it("sends authenticated users without an organisation to onboarding", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ organization: null, role: null, permissions: [], organizations: [] })),
    );
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });
    expect(await screen.findByRole("heading", { name: "Onboarding page" })).toBeInTheDocument();
  });

  it("renders protected content for members of an organisation", async () => {
    server.use(...authenticatedHandlers());
    renderWithProviders(null, { routes, route: "/", bootstrapAuth: true });
    expect(await screen.findByRole("heading", { name: "Secret dashboard" })).toBeInTheDocument();
  });
});
