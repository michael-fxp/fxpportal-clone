import { test, expect } from "@playwright/test";
import type { Page, Request } from "@playwright/test";
import { loopback, ready, statePath } from "./support/accounts";

/**
 * Issue #398: /partners works like /users (one table with search, Status and Country filters, one status chip, a row menu, the one-step Add partner modal, and a
 * confirmation before Disable login and Archive), and the partner portal has the staff shell with the partner's pages only. Read only: every write the admin
 * cases make is answered by a stub (`page.route`), so no partner is added, changed or invited and no email is sent. The partner cases run against a local portal only.
 */
const STATUSES = ["Active", "Invited", "Disabled", "Archived", "No login"];
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
/** Every request to a partners API that would write. */
const writes = (page: Page) => {
  const seen: Request[] = [];
  page.on("request", request => { if (request.method() !== "GET" && /\/api\/partners(\/|$)/.test(new URL(request.url()).pathname)) seen.push(request); });
  return seen;
};
/** The row menu of the first row whose menu has `item`, opened; null when no row has it. */
async function openMenuWith(page: Page, item: string) {
  const triggers = page.getByRole("button", { name: /^Actions for / }).filter({ visible: true });
  for (let index = 0; index < await triggers.count(); index++) {
    await triggers.nth(index).click();
    const entry = page.getByRole("menuitem", { name: item, exact: true });
    if (await entry.count()) return entry;
    await page.keyboard.press("Escape");
  }
  return null;
}

test.describe("/partners (admin, issue #398)", () => {
  test.skip(!ready("admin"), "needs the admin sign-in");
  test.use({ storageState: statePath("admin") });

  test("one table: Partner, Countries, Login, Status, Updated; search; Status and Country filters; one status chip per row; a row menu", async ({ page }, testInfo) => {
    await page.goto("/partners");
    const mobile = testInfo.project.name === "mobile";
    // At 375px the rows are stacked cards (`stackOnMobile`); the table stays in the page for screen readers.
    const table = page.getByRole("table", { name: "Partners" });
    await expect(mobile ? page.locator(".ds-table-cards").first() : table).toBeVisible({ timeout: 30_000 });
    if (mobile) expect([...new Set(await page.locator(".ds-table-cards dt").allInnerTexts())]).toEqual(["Partner", "Countries", "Login", "Status", "Updated"]);
    else {
      for (const header of ["Partner", "Countries", "Login", "Status", "Updated"]) await expect(table.getByRole("columnheader", { name: header, exact: true })).toBeAttached();
      await expect(table.getByRole("columnheader", { name: "Players", exact: true })).toHaveCount(0);
    }
    await expect(page.getByPlaceholder("Search partners")).toBeVisible();
    await page.getByRole("button", { name: "Toggle filters" }).click();
    await expect(page.getByText("Status", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Country", { exact: true }).first()).toBeVisible();
    const rows = (mobile ? page.locator(".ds-table-cards > li") : table.locator("tbody tr")).filter({ has: page.locator(".ds-table-status") });
    for (let index = 0; index < await rows.count(); index++) {
      const chips = await rows.nth(index).locator(".ds-table-status").allInnerTexts();
      expect(chips).toHaveLength(1);
      expect(STATUSES).toContain(chips[0]!.trim());
      await expect(rows.nth(index).getByRole("button", { name: /^Actions for / })).toBeVisible();
      await expect(rows.nth(index).getByRole("button", { name: /^(Rename|Countries|Archive|Restore|Invite login)$/ })).toHaveCount(0);
    }
    await page.getByPlaceholder("Search partners").fill("zz-no-partner-has-this-name-zz");
    await expect(page.getByText("No partners match your search or filters.").filter({ visible: true })).toBeVisible();
    await noSidewaysScroll(page);
  });

  test("Archive and Disable login ask first; cancelling sends nothing", async ({ page }) => {
    const seen = writes(page);
    await page.goto("/partners");
    await expect(page.getByRole("button", { name: /^Actions for / }).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    let checked = 0;
    for (const [item, confirm] of [["Archive", "Archive"], ["Disable login", "Disable login"]] as const) {
      const entry = await openMenuWith(page, item);
      if (!entry) continue;
      await entry.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: confirm, exact: true })).toBeVisible();
      await dialog.getByRole("button", { name: "Cancel" }).click();
      await expect(dialog).toHaveCount(0);
      checked++;
    }
    test.skip(checked === 0, "no partner row offers Archive or Disable login");
    await page.waitForTimeout(500);
    expect(seen.map(request => `${request.method()} ${new URL(request.url()).pathname}`), "no PATCH or POST without confirming").toEqual([]);
  });

  test("Add partner: one modal, one save; an invite that fails keeps the saved partner and the modal open (every write stubbed)", async ({ page }) => {
    const calls: string[] = [];
    const partner = { id: "e2e-stub-partner", name: "E2E Stub Partner", archived: false, players: 0, accountId: null, updatedAt: new Date().toISOString(), countries: [], login: null };
    let inviteFails = true;
    await page.route("**/api/partners", async route => {
      if (route.request().method() !== "POST") return route.continue();
      calls.push("create"); await route.fulfill({ status: 201, json: { partner } });
    });
    await page.route("**/api/partners/e2e-stub-partner/countries", async route => { calls.push("countries"); await route.fulfill({ json: { countries: ["ES"] } }); });
    await page.route("**/api/partners/e2e-stub-partner/login", async route => {
      calls.push("invite");
      await route.fulfill(inviteFails ? { status: 502, json: { error: "The invitation email could not be sent. Try again." } } : { status: 201, json: { accountId: "x", status: "sent" } });
    });
    await page.goto("/partners");
    await page.getByRole("button", { name: "Add partner" }).click();
    const dialog = page.getByRole("dialog", { name: "Add partner" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Partner name").fill(partner.name);
    const picker = dialog.getByRole("button", { name: /^Countries/ });
    await picker.click();
    await page.getByRole("searchbox", { name: "Search Countries" }).fill("Spain");
    await page.getByRole("checkbox", { name: "Spain", exact: true }).check();
    await picker.click();
    await expect(picker).toContainText("Spain");
    await dialog.locator('input[name="loginName"]').fill("E2E Person");
    await dialog.locator('input[name="loginEmail"]').fill("e2e.partner@example.test");
    await dialog.getByRole("button", { name: "Add and send invite" }).click();
    await expect(dialog.getByRole("alert").filter({ hasText: "was added, but the invite was not sent" })).toBeVisible();
    await expect(dialog.locator('input[name="name"]')).toHaveAttribute("readonly", "");
    inviteFails = false;
    await dialog.getByRole("button", { name: "Try again" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "E2E Stub Partner added. e2e.partner@example.test gets an email" })).toBeVisible();
    expect(calls, "the partner is created once; the retry only sends the invite").toEqual(["create", "countries", "invite", "invite"]);
  });

  test("an admin who opens the partner portal goes to their own Dashboard", async ({ page }) => {
    // The server redirect can abort the first navigation; the address it lands on is what counts.
    await page.goto("/partner/settings").catch(() => undefined);
    await expect(page).toHaveURL(url => url.pathname === "/");
  });
});

test.describe("partner portal (local partner sign-in, issue #398)", () => {
  test.skip(!loopback() || !ready("partner"), "local only, with a seeded partner login (FUTXPERFORM_PARTNER_EMAIL)");
  test.use({ storageState: statePath("partner") });

  test("the sidebar is My players, Opportunities and Settings; the top bar names the page; no bell; each page opens", async ({ page }, testInfo) => {
    await page.goto("/partner");
    const mobile = testInfo.project.name === "mobile";
    const nav = page.locator("#app-sidebar").getByRole("navigation").first();
    // At 375px the sidebar is a drawer behind the menu button.
    const openMenu = async () => { if (mobile) await page.getByRole("button", { name: "Open menu" }).click(); };
    await openMenu();
    const labels = (await nav.getByRole("link").allInnerTexts()).map(text => text.trim()).filter(Boolean);
    expect(labels).toEqual(["My players", "Opportunities", "Settings"]);
    if (mobile) await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /Notifications/ })).toHaveCount(0);
    for (const [label, path] of [["Opportunities", "/partner/opportunities"], ["Settings", "/partner/settings"], ["My players", "/partner"]] as const) {
      await openMenu();
      await nav.getByRole("link", { name: label, exact: true }).click();
      await expect(page).toHaveURL(url => url.pathname === path);
      await expect(page.locator(".navbar__title")).toHaveCount(0);
      await expect(page.locator(".navbar__crumbs [aria-current=page]")).toHaveText(label);
      await noSidewaysScroll(page);
    }
    await page.goto("/partner/settings");
    await expect(page.getByRole("heading", { name: "Change password" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign out" })).toBeVisible();
  });

  test("issue #473: My players is a search and a paged table; Open shows the player in a modal and Escape returns focus to Open", async ({ page }) => {
    await page.goto("/partner");
    const search = page.getByRole("searchbox", { name: "Search players" });
    await expect(search).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".ds-table-footer--compact")).toBeVisible();
    const open = page.getByRole("button", { name: /^Open / }).filter({ visible: true });
    test.skip(await open.count() === 0, "no player is assigned to the seeded partner");
    const first = open.first(), label = (await first.getAttribute("aria-label"))!.replace(/^Open /, "");
    await first.click();
    const dialog = page.getByRole("dialog", { name: label });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(".ds-fact-strip")).toBeVisible();
    await expect(dialog.getByRole("region", { name: "CV" }).or(dialog.locator("section[aria-label=CV]"))).toBeAttached();
    expect(await dialog.locator("a[href*='/cv/'], a[href*='/card/']").count()).toBe(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(first).toBeFocused();
    await search.fill("zz-no-player-has-this-name-zz");
    await expect(page.getByText("No players match your search.").filter({ visible: true })).toBeVisible();
    await noSidewaysScroll(page);
  });

  test("issue #473: New opportunity is a modal; the positions stop at 4; Send posts the form (stubbed) and the notice shows", async ({ page }) => {
    const posts: unknown[] = [];
    await page.route("**/api/partner/opportunities", async route => {
      if (route.request().method() !== "POST") return route.fallback();
      posts.push(route.request().postDataJSON()); await route.fulfill({ status: 201, json: { id: "e2e-stub" } });
    });
    await page.goto("/partner/opportunities");
    await expect(page.getByRole("searchbox", { name: "Search opportunities" })).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "New opportunity" }).click();
    const dialog = page.getByRole("dialog", { name: "New opportunity" });
    await expect(dialog).toBeVisible();
    const chips = dialog.getByRole("group", { name: /^Positions/ }).getByRole("button");
    for (let index = 0; index < 4; index++) await chips.nth(index).click();
    await expect(dialog.getByText("4 / 4 selected")).toBeVisible();
    await expect(chips.nth(4)).toBeDisabled();
    await expect(chips.nth(0)).toHaveAttribute("aria-pressed", "true");
    await dialog.getByLabel("Team").fill("E2E Stub FC");
    await dialog.getByRole("button", { name: "Send" }).click();
    await expect(dialog).toHaveCount(0);
    expect(posts).toHaveLength(1);
    await expect(page.getByText("Sent. The FUTXPERFORM team will review it.")).toBeVisible();
  });

  test("a partner never reaches a staff page or API", async ({ page }) => {
    for (const path of ["/players", "/settings", "/users", "/partners", "/approvals"]) {
      await page.goto(path).catch(() => undefined);
      await expect(page, path).toHaveURL(url => url.pathname === "/partner");
    }
    // A partner session is no session for a staff API: refused (401, or 403 where the route answers a missing staff session that way), never data.
    for (const path of ["/api/players", "/api/partners", "/api/users"]) expect([401, 403], path).toContain((await page.request.get(path)).status());
  });
});
