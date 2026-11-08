import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { execution } from "@/test/factories";
import { authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";
import type { Execution } from "@/types/api";

import { ExecutionDetailPage } from "./execution-detail-page";

const EXECUTION_ID = "eeeeeeee-0000-4000-8000-000000000001";
const routes = [
  { path: "/workflows/executions/:id", element: <ExecutionDetailPage /> },
  { path: "/workflows/executions", element: <h1>Executions</h1> },
];

function failedExecution(): Execution {
  const base = execution();
  return {
    ...base,
    status: "FAILED",
    error: "ai_provider_error: groq returned HTTP 503: overloaded",
    current_step_index: 1,
    steps: base.steps.map((step) =>
      step.index === 1
        ? { ...step, status: "FAILED", error: "ai_provider_error: groq returned HTTP 503: overloaded", completed_at: null }
        : step.index > 1
          ? { ...step, status: "PENDING", started_at: null, completed_at: null, output_ref: null }
          : step,
    ),
  };
}

describe("ExecutionDetailPage", () => {
  it("renders every step with its status, the context and no retry for a waiting run", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/executions/${EXECUTION_ID}`, () => HttpResponse.json(execution())),
    );
    renderWithProviders(null, { routes, route: `/workflows/executions/${EXECUTION_ID}`, bootstrapAuth: true });

    expect(await screen.findByRole("heading", { name: /execution · pr-0001/i })).toBeInTheDocument();
    const steps = screen.getAllByTestId("execution-step");
    expect(steps).toHaveLength(7);
    expect(within(steps[0]!).getByText("Completed")).toBeInTheDocument();
    expect(within(steps[3]!).getByText("Waiting")).toBeInTheDocument();
    expect(within(steps[6]!).getByText("Pending")).toBeInTheDocument();
    expect(screen.getByText(/"approval_roles"/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });

  it("retries a failed execution when the user manages requests", async () => {
    let retried = false;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/executions/${EXECUTION_ID}`, () => HttpResponse.json(failedExecution())),
      http.post(`${API_BASE_URL}/executions/${EXECUTION_ID}/retry`, () => {
        retried = true;
        return HttpResponse.json(execution({ retry_count: 1 }));
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: `/workflows/executions/${EXECUTION_ID}`, bootstrapAuth: true });

    expect(await screen.findByText("Execution failed")).toBeInTheDocument();
    expect(screen.getAllByText(/groq returned HTTP 503/).length).toBeGreaterThan(0);
    await user.click(screen.getByRole("button", { name: /retry from failed step/i }));
    await user.click(await screen.findByRole("button", { name: "Retry" }));

    await waitFor(() => expect(retried).toBe(true));
    await waitFor(() => expect(screen.getAllByText("Waiting", { selector: "span" }).length).toBeGreaterThan(0));
    expect(screen.queryByRole("button", { name: /retry from failed step/i })).not.toBeInTheDocument();
  });

  it("hides the retry button from users without requests:manage", async () => {
    server.use(
      ...authenticatedHandlers(meResponse({ role: "MANAGER", permissions: ["workflows:view"] })),
      http.get(`${API_BASE_URL}/executions/${EXECUTION_ID}`, () => HttpResponse.json(failedExecution())),
    );
    renderWithProviders(null, { routes, route: `/workflows/executions/${EXECUTION_ID}`, bootstrapAuth: true });

    expect(await screen.findByText("Execution failed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retry/i })).not.toBeInTheDocument();
  });
});
