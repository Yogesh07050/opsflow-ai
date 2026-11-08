import { QueryClient } from "@tanstack/react-query";
import { render, type RenderResult } from "@testing-library/react";
import type { ReactNode } from "react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";

import { AppProviders } from "@/App";
import { tokenStore } from "@/services/api-client";

interface RenderOptions {
  /** Initial URL. */
  route?: string;
  /** Full route tree; defaults to rendering `ui` for every path. */
  routes?: RouteObject[];
  /** Run the silent session refresh on mount (needs auth handlers). */
  bootstrapAuth?: boolean;
}

export interface RenderedApp extends RenderResult {
  router: ReturnType<typeof createMemoryRouter>;
  queryClient: QueryClient;
}

export function renderWithProviders(ui: ReactNode, options: RenderOptions = {}): RenderedApp {
  const { route = "/", routes, bootstrapAuth = false } = options;
  tokenStore.set(null);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });
  const router = createMemoryRouter(routes ?? [{ path: "*", element: ui }], { initialEntries: [route] });
  const result = render(
    <AppProviders queryClient={queryClient} bootstrapAuth={bootstrapAuth}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { ...result, router, queryClient };
}
