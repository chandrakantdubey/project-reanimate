import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { execFileSync } from "child_process";
import { randomBytes } from "crypto";

/** A throwaway approver created with the real user CLI (needs DATABASE_URL, i.e. the local stack) */
function createE2eUser(): { email: string; password: string } {
  const email = `e2e-${randomBytes(4).toString("hex")}@test.local`;
  const out = execFileSync("node", ["dist/cli/user.js", "add", email, "approver"], {
    cwd: resolve(process.cwd(), "../api"),
    encoding: "utf-8",
  });
  const password = /password: (\S+)/.exec(out)?.[1];
  if (!password) throw new Error(`user CLI gave no password: ${out}`);
  return { email, password };
}
function removeE2eUser(email: string) {
  execFileSync("node", ["dist/cli/user.js", "remove", email], { cwd: resolve(process.cwd(), "../api") });
}
async function signIn(page: Page, user: { email: string; password: string }) {
  await page.goto("/login");
  await page.locator("input[name=email]").fill(user.email);
  await page.locator("input[name=password]").fill(user.password);
  await page.locator("button[type=submit]").click();
  await expect(page).toHaveURL(/\/incidents/);
}

/** Fail on serious/critical WCAG A/AA violations */
async function expectAccessible(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  const blocking = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(blocking.map((v) => `${v.id}: ${v.nodes.length} nodes`)).toEqual([]);
}

async function expectNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test.describe("public surfaces", () => {
  test("landing page explains the workflow and links to replay", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("verified fix");
    await expect(page.getByRole("link", { name: /recorded investigations/i })).toBeVisible();
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
  });

  test("replay A is labelled, read-only, and shows the verified change and PR", async ({ page }) => {
    await page.goto("/replay/scenario-a");
    await expect(page.getByText("Recorded investigation — not live").first()).toBeVisible();
    await expect(page.getByRole("heading", { name: "Client timeout regression" })).toBeVisible();
    await expect(page.getByLabel("Recorded unified diff")).toContainText("+const PAYMENT_TIMEOUT_MS = 800;");
    await expect(page.getByRole("link", { name: /reanimate-shop-workload\/pull\// })).toBeVisible();
    // No live write controls in replay
    await expect(page.getByRole("button")).toHaveCount(0);
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
  });

  test("replay B shows a different diagnosis and no remediation", async ({ page }) => {
    await page.goto("/replay/scenario-b");
    await expect(page.getByText("Recorded investigation — not live").first()).toBeVisible();
    await expect(page.getByText(/remediation withheld/i)).toBeVisible();
    await expect(page.getByLabel("Recorded unified diff")).toHaveCount(0);
    await expect(page.getByRole("button")).toHaveCount(0);
    await expectAccessible(page);
  });

  test("private pages send anonymous visitors to sign in", async ({ page, request }) => {
    await page.goto("/incidents");
    await expect(page).toHaveURL(/\/login\?next=%2Fincidents/);
    await expect(page.getByRole("heading", { name: "Sign in to Reanimate" })).toBeVisible();
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
    expect((await request.get("/api/reanimate/incidents")).status()).toBe(401);
    expect((await request.post("/api/shop/checkout", { data: {} })).status()).toBe(401);
  });
  test("a wrong password shows an error and stays on the sign-in page", async ({ page }) => {
    await page.goto("/login");
    await page.locator("input[name=email]").fill("nobody@test.local");
    await page.locator("input[name=password]").fill("wrong-password");
    await page.locator("button[type=submit]").click();
    await expect(page.getByRole("alert").filter({ hasText: /incorrect|too many/i })).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });
  test("replay API rejects writes", async ({ request }) => {
    const res = await request.post("/api/reanimate/replay/incidents/scenario-a", { data: {} });
    // 403 when PUBLIC_ORIGIN is set (no same-origin Origin header), otherwise no such route
    expect([403, 404, 405]).toContain(res.status());
  });
});

test.describe("live product", () => {
  let user: { email: string; password: string };
  test.beforeAll(() => {
    user = createE2eUser();
  });
  test.afterAll(() => {
    removeE2eUser(user.email);
  });
  test.beforeEach(async ({ page }) => {
    await signIn(page, user);
  });
  test("signed-in user sees their role and can sign out", async ({ page }) => {
    await expect(page.getByRole("navigation", { name: "Main navigation" })).toContainText("approver");
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/incidents");
    await expect(page).toHaveURL(/\/login/);
  });
  test("Mission Control lists persisted incidents with integration health", async ({ page }) => {
    await page.goto("/incidents");
    await expect(page.getByRole("heading", { name: "Mission Control" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Integration health" })).toBeVisible();
    await expect(page.getByRole("table", { name: "Incidents" })).toBeVisible();
    await expectAccessible(page);
  });

  test("Incident Room opens from the list and shows investigation state", async ({ page }) => {
    await page.goto("/incidents");
    await page.getByRole("table", { name: "Incidents" }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { name: "TIMELINE" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "INVESTIGATION" })).toBeVisible();
    await expectAccessible(page);
    await expectNoHorizontalOverflow(page);
  });

  test("keyboard: skip link moves focus to main content", async ({ page }) => {
    await page.goto("/incidents");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "Skip to main content" })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/#main-content$/);
  });

  test("Lab page shows readiness checks", async ({ page }) => {
    await page.goto("/lab");
    await expect(page.getByRole("list", { name: "Readiness checks" })).toBeVisible();
    await expectAccessible(page);
  });

  test("the API secret never reaches the browser", async ({ page }) => {
    const envFile = resolve(process.cwd(), "../../.env");
    test.skip(!existsSync(envFile), "no .env");
    const secret = /^REANIMATE_API_SECRET=(.+)$/m.exec(readFileSync(envFile, "utf-8"))?.[1]?.trim();
    test.skip(!secret, "no secret configured");
    const bodies: string[] = [];
    page.on("response", async (r) => {
      if (/\.(js|html)$|\/$|\/incidents/.test(r.url())) bodies.push(await r.text().catch(() => ""));
    });
    await page.goto("/incidents");
    await page.waitForLoadState("networkidle");
    bodies.push(await page.content());
    expect(bodies.some((b) => b.includes(secret!))).toBe(false);
  });
});
