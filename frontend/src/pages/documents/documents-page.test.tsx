import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeAll, describe, expect, it } from "vitest";

import { API_BASE_URL } from "@/services/api-client";
import { document as documentFactory, page } from "@/test/factories";
import { OWNER_PERMISSIONS, authenticatedHandlers, meResponse } from "@/test/fixtures";
import { server } from "@/test/server";
import { renderWithProviders } from "@/test/utils";

import { DocumentsPage } from "./documents-page";

/**
 * jsdom's Blob/File lack `arrayBuffer()`, `text()` and `stream()`, which Node's fetch needs to
 * serialise multipart bodies — without them MSW never finishes reading an upload. Polyfill via
 * FileReader (which jsdom does implement) so the real XHR upload path can be exercised.
 */
beforeAll(() => {
  function read<T>(blob: Blob, method: "readAsArrayBuffer" | "readAsText"): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as T);
      reader.onerror = () => reject(reader.error);
      reader[method](blob);
    });
  }
  const define = (name: string, value: unknown) => {
    if (typeof (Blob.prototype as unknown as Record<string, unknown>)[name] !== "function") {
      Object.defineProperty(Blob.prototype, name, { value, configurable: true, writable: true });
    }
  };
  define("arrayBuffer", function arrayBuffer(this: Blob) {
    return read<ArrayBuffer>(this, "readAsArrayBuffer");
  });
  define("text", function text(this: Blob) {
    return read<string>(this, "readAsText");
  });
  define("stream", function stream(this: Blob) {
    const bytes = read<ArrayBuffer>(this, "readAsArrayBuffer");
    return new ReadableStream<Uint8Array>({
      async start(controller) {
        controller.enqueue(new Uint8Array(await bytes));
        controller.close();
      },
    });
  });
});

const routes = [
  { path: "/documents", element: <DocumentsPage /> },
  { path: "/requests/:id", element: <h1>Request page</h1> },
];

function renderPage(route = "/documents") {
  return renderWithProviders(null, { routes, route, bootstrapAuth: true });
}

describe("DocumentsPage", () => {
  it("lists documents with their declared and detected types and highlights mismatches", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/documents`, () =>
        HttpResponse.json(
          page([
            documentFactory(),
            documentFactory({
              id: "dddddddd-0000-4000-8000-000000000002",
              original_filename: "scan.png",
              content_type: "image/png",
              document_type: "SUPPORTING",
              detected_document_type: "EXPENSE_RECEIPT",
              processing_status: "needs_review",
              request_id: null,
            }),
          ]),
        ),
      ),
    );
    renderPage();

    expect(await screen.findByText("quotation.pdf")).toBeInTheDocument();
    expect(screen.getByText("scan.png")).toBeInTheDocument();
    expect(screen.getByText("Processed")).toBeInTheDocument();
    expect(screen.getByText("Needs review")).toBeInTheDocument();
    // The mismatch row shows the detected type next to the declared one.
    const mismatchRow = screen.getByText("scan.png").closest("tr");
    expect(mismatchRow).not.toBeNull();
    expect(within(mismatchRow as HTMLElement).getByText("Receipt")).toBeInTheDocument();
    expect(within(mismatchRow as HTMLElement).getByText("Supporting document")).toBeInTheDocument();
  });

  it("sends URL filters to the API and writes the search term into the URL", async () => {
    const seen: URLSearchParams[] = [];
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/documents`, ({ request }) => {
        seen.push(new URL(request.url).searchParams);
        return HttpResponse.json(page([documentFactory()]));
      }),
    );
    const { router } = renderPage("/documents?document_type=INVOICE&processing_status=failed&request_id=aaaaaaaa-0000-4000-8000-000000000001");

    await screen.findByText("quotation.pdf");
    const first = seen[0];
    expect(first?.get("document_type")).toBe("INVOICE");
    expect(first?.get("processing_status")).toBe("failed");
    expect(first?.get("request_id")).toBe("aaaaaaaa-0000-4000-8000-000000000001");
    expect(screen.getByText("Filtered by request")).toBeInTheDocument();

    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Search documents"), "quote");
    await waitFor(() => expect(router.state.location.search).toContain("search=quote"));
    await waitFor(() => expect(seen.at(-1)?.get("search")).toBe("quote"));
  });

  it("opens the analysis sheet and lazily loads the extracted text", async () => {
    let textRequested = false;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page([documentFactory()]))),
      http.get(`${API_BASE_URL}/documents/:id/text`, () => {
        textRequested = true;
        return HttpResponse.json({
          id: "dddddddd-0000-4000-8000-000000000001",
          extracted_text: "QUOTATION\nVendor: Nimbus Tech Ltd\nPayment terms: 30 days net",
          extraction_method: "pymupdf",
          text_char_count: 52,
        });
      }),
    );
    renderPage();
    const user = userEvent.setup();

    expect(textRequested).toBe(false);
    await user.click(await screen.findByRole("button", { name: "quotation.pdf" }));

    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("AI classification")).toBeInTheDocument();
    expect(within(sheet).getAllByText("Nimbus Tech Ltd").length).toBeGreaterThan(0); // extracted + normalised value
    expect(within(sheet).getByText("Confidence 95%")).toBeInTheDocument();
    expect(await within(sheet).findByText(/Payment terms: 30 days net/)).toBeInTheDocument();
    expect(textRequested).toBe(true);
  });

  it("deletes a document after confirmation", async () => {
    let deletedId: string | null = null;
    server.use(
      ...authenticatedHandlers(meResponse({ role: "OWNER", permissions: OWNER_PERMISSIONS })),
      http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page(deletedId ? [] : [documentFactory()]))),
      http.delete(`${API_BASE_URL}/documents/:id`, ({ params }) => {
        deletedId = String(params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderPage();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for quotation.pdf" }));
    await user.click(await screen.findByRole("menuitem", { name: /delete/i }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Delete this document?");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(deletedId).toBe("dddddddd-0000-4000-8000-000000000001"));
    expect(await screen.findByText("No documents yet")).toBeInTheDocument();
  });

  it("hides delete for files uploaded by someone else when the user cannot see all documents", async () => {
    server.use(
      ...authenticatedHandlers(
        meResponse({
          role: "EMPLOYEE",
          permissions: ["organization:view", "members:view", "requests:create", "requests:view_own", "vendors:view"],
        }),
      ),
      http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page([documentFactory()]))),
    );
    renderPage();
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Actions for quotation.pdf" }));
    expect(await screen.findByRole("menuitem", { name: /download/i })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /delete/i })).not.toBeInTheDocument();
  });

  it("uploads a file as multipart form data with the chosen document type", async () => {
    let received: { filename: string; documentType: string | null; requestId: string | null } | null = null;
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page([]))),
      http.post(`${API_BASE_URL}/documents/upload`, async ({ request }) => {
        const form = await request.formData();
        const file = form.get("file") as { name?: string } | string | null;
        received = {
          filename: file !== null && typeof file === "object" ? (file.name ?? "missing") : "missing",
          documentType: form.get("document_type") as string | null,
          requestId: form.get("request_id") as string | null,
        };
        return HttpResponse.json(
          documentFactory({ original_filename: "receipt.pdf", processing_status: "queued", detected_document_type: null }),
          { status: 201 },
        );
      }),
    );
    renderPage("/documents?request_id=aaaaaaaa-0000-4000-8000-000000000001");
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: /upload document/i }));
    const dialog = await screen.findByRole("dialog");
    const fileInput = within(dialog).getByLabelText("File");
    await user.upload(fileInput, new File(["%PDF-1.4 receipt"], "receipt.pdf", { type: "application/pdf" }));
    expect(within(dialog).getByLabelText("Request id (optional)")).toHaveValue("aaaaaaaa-0000-4000-8000-000000000001");
    await user.click(within(dialog).getByRole("button", { name: "Upload" }));

    await waitFor(() => expect(received).not.toBeNull());
    expect(received).toEqual({
      filename: "receipt.pdf",
      documentType: "SUPPORTING",
      requestId: "aaaaaaaa-0000-4000-8000-000000000001",
    });
    expect(await within(dialog).findByText("Queued")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Done" })).toBeInTheDocument();
  });

  it("rejects unsupported or oversized files before uploading", async () => {
    server.use(
      ...authenticatedHandlers(),
      http.get(`${API_BASE_URL}/documents`, () => HttpResponse.json(page([]))),
    );
    renderPage();
    const user = userEvent.setup({ applyAccept: false });

    await user.click(await screen.findByRole("button", { name: /upload document/i }));
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("File") as HTMLInputElement;
    await user.upload(input, new File(["hello"], "notes.txt", { type: "text/plain" }));
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("Unsupported file type");
    expect(within(dialog).getByRole("button", { name: "Upload" })).toBeDisabled();
  });
});
