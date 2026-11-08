/**
 * Captures real application screens for the showcase film.
 *
 * Requires the Compose stack (http://localhost:8088) with the demo seed loaded:
 *   docker compose up -d && make seed
 *   npm run capture
 *
 * Output: public/screens/*.png (2x device pixel ratio). Every screen is the live application with
 * the seeded demo history (requests at every stage, approvals, registers, analytics).
 */
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const BASE = process.env.APP_URL ?? "http://localhost:8088";
const API = `${BASE}/api/v1`;
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../public/screens");
const PASSWORD = "OpsFlowDemo2026!";
const USERS = {
  owner: "owner@acme.demo",
  manager: "manager@acme.demo",
  employee: "employee@acme.demo",
} as const;

mkdirSync(OUT, { recursive: true });

interface Request {
  id: string;
  reference: string;
  status: string;
  title: string;
}

async function apiToken(email: string): Promise<string> {
  const res = await fetch(`${API}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!res.ok) throw new Error(`login failed for ${email}: ${res.status}`);
  return ((await res.json()) as { access_token: string }).access_token;
}

async function listRequests(token: string): Promise<Request[]> {
  const res = await fetch(`${API}/operations?page_size=50`, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`list requests failed: ${res.status}`);
  return ((await res.json()) as { items: Request[] }).items;
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState("networkidle");
  await page.waitForFunction(() => !document.querySelector('[data-slot="skeleton"]'), null, { timeout: 20_000 });
  await page
    .locator("[data-sonner-toast]")
    .first()
    .waitFor({ state: "detached", timeout: 8_000 })
    .catch(() => undefined);
  await page.waitForTimeout(400);
}

async function shot(page: Page, name: string): Promise<void> {
  await settle(page);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log("captured", name);
}

async function login(page: Page, email: string): Promise<void> {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByRole("heading", { level: 1 }).waitFor();
}

function desktopContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 2, colorScheme: "light" });
}

/** A tiny PDF with a text layer, generated in-process (no extra dependencies). */
function quotationPdf(): Buffer {
  const lines = [
    "QUOTATION",
    "Vendor: Nimbus Tech Ltd",
    "Quote number: Q-2026-131",
    "Date: 2026-11-05",
    "6 x Standing desk at 530.00 USD",
    "Subtotal 3,180.00 USD",
    "Total 3,180.00 USD",
  ];
  const content = `BT /F1 12 Tf 72 720 Td 16 TL ${lines.map((l) => `(${l}) Tj T*`).join(" ")} ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let body = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body);
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

async function employeeScreens(browser: Browser, requests: Request[]): Promise<void> {
  const context = await desktopContext(browser);
  const page = await context.newPage();
  await login(page, USERS.employee);
  await shot(page, "dashboard-employee");

  await page.goto(`${BASE}/requests`);
  await page.getByRole("row").nth(3).waitFor();
  await shot(page, "requests");

  // New purchase request with a quotation attached (uploaded for real, then the draft is discarded).
  await page.goto(`${BASE}/requests/new?type=PURCHASE`);
  await page.getByPlaceholder("e.g. Office chairs for the design team").fill("Standing desks for the platform team");
  await page.getByPlaceholder("Context the approver should know.").fill("Six adjustable desks requested by the platform team.");
  const amount = page.getByPlaceholder("0.00").first();
  await amount.fill("3180.00");
  await page.getByPlaceholder("Why is this needed, and what happens without it?").fill(
    "Ergonomic improvement requested by six team members after the workplace survey.",
  );
  await shot(page, "request-new");
  await page.getByLabel("Choose files").setInputFiles({
    name: "nimbus-quotation-desks.pdf",
    mimeType: "application/pdf",
    buffer: quotationPdf(),
  });
  await page.getByLabel("Attached documents").getByText(/nimbus-quotation-desks\.pdf/).waitFor({ timeout: 30_000 });
  await page.waitForFunction(() => !document.querySelector('[aria-label="Uploads in progress"]'), null, { timeout: 30_000 });
  await page.waitForTimeout(2500); // let the first processing poll land (classification/extraction)
  await page.mouse.wheel(0, 900);
  await shot(page, "request-new-document");
  await page.mouse.wheel(0, -900);

  // Detail of the large purchase that is waiting for the owner tier (AI insights + validation).
  const laptops = requests.find((r) => r.title.startsWith("Laptops"));
  if (!laptops) throw new Error("seed request 'Laptops…' not found");
  await page.goto(`${BASE}/requests/${laptops.id}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot(page, "request-detail");
  await page.mouse.wheel(0, 650);
  await shot(page, "request-detail-ai");
  await page.mouse.wheel(0, 650);
  await shot(page, "request-detail-validation");

  const booth = requests.find((r) => r.status === "NEEDS_INFORMATION" && r.reference.startsWith("PR"));
  if (!booth) throw new Error("seed request in NEEDS_INFORMATION not found");
  await page.goto(`${BASE}/requests/${booth.id}`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot(page, "request-needs-info");

  await page.goto(`${BASE}/documents`);
  await page.getByRole("row").nth(2).waitFor();
  await shot(page, "documents");

  await context.close();
}

async function managerScreens(browser: Browser, requests: Request[]): Promise<void> {
  const context = await desktopContext(browser);
  const page = await context.newPage();
  await login(page, USERS.manager);
  await shot(page, "dashboard");

  await page.goto(`${BASE}/approvals`);
  await page.getByRole("row").nth(1).waitFor();
  await shot(page, "approvals");

  await page.getByRole("button", { name: /notification/i }).first().click();
  await page.getByLabel("Latest notifications").waitFor();
  await shot(page, "notifications");
  await page.keyboard.press("Escape");

  await page.goto(`${BASE}/analytics`);
  await page.getByRole("heading", { name: /overview/i }).waitFor();
  await shot(page, "analytics");
  await page.getByRole("heading", { name: /approvals/i }).scrollIntoViewIfNeeded();
  await shot(page, "analytics-approvals");

  const pendingExpense = requests.find((r) => r.status === "PENDING_APPROVAL" && r.reference.startsWith("EX"));
  if (pendingExpense) {
    await page.goto(`${BASE}/approvals?request_id=${pendingExpense.id}`);
    await page.getByRole("row").nth(1).click();
    await page.getByRole("heading", { level: 1 }).waitFor();
    await shot(page, "approval-detail");
  }
  await context.close();
}

async function ownerScreens(browser: Browser, requests: Request[]): Promise<void> {
  const context = await desktopContext(browser);
  const page = await context.newPage();
  await login(page, USERS.owner);

  await page.goto(`${BASE}/workflows`);
  await page.getByText("purchase-standard").first().waitFor();
  await shot(page, "workflows");

  const completed = requests.find((r) => r.status === "COMPLETED" && r.reference.startsWith("PR"));
  if (!completed) throw new Error("completed purchase not found");
  await page.goto(`${BASE}/workflows/executions?request_id=${completed.id}`);
  await page.getByRole("row").nth(1).click();
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot(page, "execution-detail");

  await page.goto(`${BASE}/purchases`);
  await page.getByRole("row").nth(1).waitFor();
  await shot(page, "purchases");
  await page.goto(`${BASE}/expenses`);
  await page.getByRole("row").nth(1).waitFor();
  await shot(page, "expenses");
  await page.goto(`${BASE}/vendors`);
  await page.getByRole("row").nth(1).waitFor();
  await shot(page, "vendors");

  await page.goto(`${BASE}/settings/policies`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot(page, "policies");
  await page.goto(`${BASE}/settings/integrations`);
  await page.getByRole("heading", { level: 1 }).waitFor();
  await shot(page, "integrations");
  await page.goto(`${BASE}/settings/members`);
  await page.getByRole("row").nth(4).waitFor();
  await shot(page, "members");
  await page.goto(`${BASE}/activity`);
  await page.getByRole("row").nth(3).waitFor();
  await shot(page, "activity");

  await context.close();
}

async function anonymous(browser: Browser): Promise<void> {
  const context = await desktopContext(browser);
  const page = await context.newPage();
  await page.goto(`${BASE}/login`);
  await shot(page, "login");
  await page.goto(`${BASE}/register`);
  await shot(page, "register");
  await context.close();
}

async function mobile(browser: Browser, requests: Request[]): Promise<void> {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    colorScheme: "light",
  });
  const page = await context.newPage();
  await login(page, USERS.manager);
  await shot(page, "mobile-dashboard");

  await page.goto(`${BASE}/approvals`);
  await page.getByRole("row").nth(1).waitFor();
  await shot(page, "mobile-approvals");

  const laptops = requests.find((r) => r.title.startsWith("Laptops"));
  if (laptops) {
    await page.goto(`${BASE}/requests/${laptops.id}`);
    await page.getByRole("heading", { level: 1 }).waitFor();
    await shot(page, "mobile-request");
  }

  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("navigation", { name: "Main navigation" }).waitFor();
  await shot(page, "mobile-nav");
  await context.close();
}

/** Remove the draft created while capturing the new-request form (keeps the demo data stable). */
async function cleanupCaptureDrafts(token: string): Promise<void> {
  for (const request of await listRequests(token)) {
    if (request.status === "DRAFT" && request.title.startsWith("Standing desks for the platform team")) {
      await fetch(`${API}/operations/${request.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ reason: "capture artefact" }),
      });
      console.log("cancelled capture draft", request.reference);
    }
  }
}

async function main(): Promise<void> {
  const ownerToken = await apiToken(USERS.owner);
  const employeeToken = await apiToken(USERS.employee);
  await cleanupCaptureDrafts(employeeToken);
  const requests = await listRequests(ownerToken);
  if (requests.length < 5) throw new Error("run `make seed` first — the demo history is missing");

  const browser = await chromium.launch();
  try {
    await employeeScreens(browser, requests);
    await managerScreens(browser, requests);
    await ownerScreens(browser, requests);
    await anonymous(browser);
    await mobile(browser, requests);
  } finally {
    await browser.close();
    await cleanupCaptureDrafts(employeeToken);
  }
  console.log(`done → ${OUT}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
