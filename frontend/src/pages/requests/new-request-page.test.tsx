import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { document, operationRequest, organizationPolicies } from "@/test/factories";
import { authenticatedHandlers, errorResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { NewRequestPage } from "./new-request-page";
import { FetchBackedXHR } from "./test-support";

const routes = [
  { path: "/requests/new", element: <NewRequestPage /> },
  { path: "/requests/:id", element: <h1>Detail page</h1> },
];

function baseHandlers() {
  return [
    ...authenticatedHandlers(),
    http.get(`${API_BASE_URL}/organizations/current/policies`, () => HttpResponse.json(organizationPolicies())),
    http.get(`${API_BASE_URL}/documents/:id`, () => HttpResponse.json(document({ request_id: null }))),
  ];
}

async function fillPurchase(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Title"), "Office chairs for the design team");
  await user.type(screen.getByLabelText("Estimated amount"), "450.00");
  await user.type(screen.getByLabelText("Category"), "Hardware");
  await user.type(screen.getByLabelText("Preferred vendor (optional)"), "Nimbus Tech Ltd");
  await user.type(screen.getByLabelText("Business justification"), "Replacement equipment for the design team.");
}

describe("NewRequestPage", () => {
  beforeEach(() => vi.stubGlobal("XMLHttpRequest", FetchBackedXHR));
  afterEach(() => vi.unstubAllGlobals());

  it("offers the three request types when none is chosen", async () => {
    server.use(...baseHandlers());
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/requests/new", bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: /start expense claim/i }));
    expect(router.state.location.search).toBe("?type=EXPENSE");
    expect(await screen.findByLabelText("Merchant")).toBeInTheDocument();
  });

  it("validates before anything is sent", async () => {
    server.use(...baseHandlers());
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/requests/new?type=PURCHASE", bootstrapAuth: true });

    await user.click(await screen.findByRole("button", { name: /submit for approval/i }));

    expect(await screen.findByText("Title must be at least 3 characters")).toBeInTheDocument();
    expect(screen.getByText("Estimated amount is required")).toBeInTheDocument();
    expect(screen.getByText("Explain the business need in at least 10 characters")).toBeInTheDocument();
  });

  it("uploads a document, posts the exact payload and navigates to the new request", async () => {
    let uploadForm: FormData | null = null;
    let body: unknown = null;
    const uploaded = document({ request_id: null });
    server.use(
      ...baseHandlers(),
      http.post(`${API_BASE_URL}/documents/upload`, async ({ request }) => {
        uploadForm = await request.formData();
        return HttpResponse.json(uploaded, { status: 201 });
      }),
      http.post(`${API_BASE_URL}/operations`, async ({ request }) => {
        body = await request.json();
        return HttpResponse.json(operationRequest(), { status: 201 });
      }),
    );
    const user = userEvent.setup();
    const { router } = renderWithProviders(null, { routes, route: "/requests/new?type=PURCHASE", bootstrapAuth: true });

    await fillPurchase(user);
    const file = new File(["%PDF-1.4 quotation"], "quotation.pdf", { type: "application/pdf" });
    await user.upload(screen.getByLabelText("Choose files"), file);
    expect(await screen.findByTestId("document-card", {}, { timeout: 4000 })).toHaveTextContent("quotation.pdf");
    await waitFor(() => expect(uploadForm).not.toBeNull());
    expect((uploadForm as unknown as FormData).get("document_type")).toBe("PURCHASE_QUOTATION");

    await user.click(screen.getByRole("button", { name: /submit for approval/i }));

    await waitFor(() => expect(body).not.toBeNull());
    expect(body).toEqual({
      request_type: "PURCHASE",
      title: "Office chairs for the design team",
      description: "",
      priority: "NORMAL",
      data: {
        estimated_amount: "450.00",
        currency: "USD",
        category: "Hardware",
        business_justification: "Replacement equipment for the design team.",
        vendor_name: "Nimbus Tech Ltd",
        items: [],
      },
      document_ids: [uploaded.id],
      submit: true,
    });
    await waitFor(() => expect(router.state.location.pathname).toBe(`/requests/${operationRequest().id}`));
  }, 15_000);

  it("maps backend field errors onto the form", async () => {
    server.use(
      ...baseHandlers(),
      http.post(`${API_BASE_URL}/operations`, () =>
        errorResponse(422, "invalid_request_data", "Invalid request data", [
          { loc: ["data", "estimated_amount"], msg: "Amount exceeds the policy maximum", type: "value_error" },
        ]),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(null, { routes, route: "/requests/new?type=PURCHASE", bootstrapAuth: true });

    await fillPurchase(user);
    await user.click(screen.getByRole("button", { name: /save draft/i }));

    expect(await screen.findByText("Amount exceeds the policy maximum")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Please fix the highlighted fields.");
  });
});
