import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";

// Signed out: the Closer and suggestion APIs answer 401 and the pages send you to sign in.
test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the Closer and suggestion APIs refuse without a session", async ({ request }) => {
    for (const path of ["/api/closers/players", "/api/closers/players/x", "/api/onboarding/contacts/suggest?q=jo"]) {
      expect((await request.get(path)).status(), path).toBe(401);
    }
  });
  test("the Closers pages send a visitor to sign in", async ({ page }) => {
    for (const path of ["/closers", "/closers/onboarding", "/onboarding"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/login/);
    }
  });
});

// Closer only: skipped while the closer details in the root .env do not sign in as a closer.
test.describe("closer", () => {
  test.use({ storageState: statePath("closer") });
  test.beforeEach(async ({}, testInfo) => needs("closer", testInfo));

  test("the closer lands on the Closer Dashboard and the menu has only Closers and Settings", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/closers$/);
    const links = await page.getByRole("navigation").getByRole("link").allInnerTexts();
    expect(links.filter(text => !/^Dashboard$/.test(text))).toEqual(["Closers", "Settings"]);
  });

  test("admin pages refuse the closer", async ({ page }) => {
    for (const path of ["/users", "/approved-players", "/players", "/player-approvals"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/forbidden/);
    }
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
