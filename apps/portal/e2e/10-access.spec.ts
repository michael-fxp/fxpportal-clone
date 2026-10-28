import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

// Plan 0048: the version the deployed portal reports is the one in apps/portal/package.json (the tests run from apps/portal).
const portalVersion = (JSON.parse(readFileSync(resolve(process.cwd(), "package.json"), "utf8")) as { version: string }).version;

// Signed out: the Closer and suggestion APIs answer 401 and the pages send you to sign in.
test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the Closer and suggestion APIs refuse without a session", async ({ request }) => {
    for (const path of ["/api/closers/players", "/api/closers/players/x", "/api/onboarding/contacts/suggest?q=jo"]) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
  });
  test("GET /api/health is public and answers ready true with the version and the environment", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    const body = await response.json() as { ready: boolean; version: unknown; environment: unknown };
    expect(body.ready).toBe(true);
    expect(typeof body.version).toBe("string");
    expect(body.version).toBe(portalVersion);
    expect(["production", "staging"]).toContain(body.environment); // plan 0055: the suite targets a deployed portal, never a local run
    expect(await response.text()).toContain('"ready":true');
  });
  test("the Closers pages send a visitor to sign in", async ({ page }) => {
    for (const path of ["/closers", "/closers/players", "/closers/onboarding", "/onboarding"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });
});

// Closer only: skipped while the closer details in the root .env do not sign in as a closer.
test.describe("closer", () => {
  test.use({ storageState: statePath("closer") });
  test.beforeEach(async ({}, testInfo) => needs("closer", testInfo));

  test("the closer lands on the Closer Dashboard and the menu has only the Closers items (including Player Approvals, plan 0053) and Settings", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/closers$/);
    const links = await page.getByRole("navigation").getByRole("link").allInnerTexts();
    expect(links).toEqual(["Dashboard", "Onboard Player", "My Players", "Player Approvals", "Settings"]);
  });

  test("admin pages refuse the closer (Player Approvals is not one of them since plan 0053: it opens read only, see 75-closer-approval.spec.ts)", async ({ page }) => {
    for (const path of ["/users", "/approved-players", "/players"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/forbidden/);
    }
    await page.goto("/player-approvals");
    await expect(page).toHaveURL(/\/player-approvals$/);
  });

  test("a closer's list holds only their own rows and another closer's player is not found", async ({ page, browser }) => {
    const own = await (await page.request.get("/api/closers/players?pageSize=100")).json() as { rows: { id: string; closerName: string }[]; isAdmin: boolean };
    expect(own.isAdmin).toBe(false);
    const admin = await browser.newContext({ storageState: statePath("admin") });
    const all = await (await admin.request.get("/api/closers/players?pageSize=100")).json() as { rows: { id: string }[] };
    await admin.close();
    const mine = new Set(own.rows.map(row => row.id));
    const foreign = all.rows.find(row => !mine.has(row.id));
    test.skip(!foreign, "no other player exists to try");
    expect((await page.request.get(`/api/closers/players/${foreign!.id}`)).status()).toBe(404);
  });
});

// Any signed-in user (the admin, or the closer when one signs in): Settings ends with the About card.
test.describe("settings About card", () => {
  test.use({ storageState: statePath("actor") });
  test("Settings shows the portal name, the version from package.json and the environment", async ({ page }) => {
    await page.goto("/settings");
    const card = page.locator("section.form-card", { has: page.getByRole("heading", { name: "About", exact: true }) });
    await expect(card).toBeVisible();
    await expect(card.getByText("FutXPerform Portal", { exact: true })).toBeVisible();
    await expect(card.getByText(`Version ${portalVersion}`, { exact: true })).toBeVisible();
    await expect(card.getByText(/^Environment (production|staging)$/)).toBeVisible();
    await expect(page.locator("h2").last()).toHaveText("About");
  });
});
