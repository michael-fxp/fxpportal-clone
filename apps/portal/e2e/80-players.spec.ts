import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs, rowMenuTrigger } from "./support/page";

/**
 * The Actions menu of Players (plan 0044, renamed in plan 0064). Read only: it opens the menu of the first Active row, looks at the items, copies the profile and closes the menu.
 * Plan 0068: the name and View details open the Player Detail page; the tabs switch with ?tab= and Back to Players returns. Only reads.
 * Plan 0071: the columns of each tab (Payment Plan on all four, Partners off Onboarding).
 * Issue #153 (plan 0115 PR A): the tabs (All first, with counts), the filter panel and the sort live in the URL, so Back restores the view before; a tab change is a new URL.
 * Plan 0083 PR B: Players reads D1; the Onboarding menu has Activate after a separator. Before the seed the list is empty ("Not seeded yet"), so every test is skipped then.
 * It never clicks a workflow item (Activate, Mark complete, Pause), because that changes a real player's status, and never clicks an Open item, which would leave the page.
 * Issue #153 PR C: selection across pages, "Select all N matching", Export (a download) and Copy (the clipboard), and a saved view. The saved view is the e2e admin's own
 * row in player_views, deleted at the end; Export and Copy only read players.
 * Issue #394: the Stitch layout (section cards and the Next Action card on every tab), GHL Details (was Intake) and an old ?tab=intake link. Only reads; the cards are opened and closed.
 * Issue #414: the Next Action is a full-width banner under the header on every tab; Message and Edit are icon-only buttons with tooltips; Player Information is a 4, 2 or 1 column grid.
 * Plan 0084: Player Detail's "Copied from GHL" line and Sync with GHL (named Refresh from GHL before). Sync rewrites the player's D1 copy (never the status, never a GHL write), so that test
 * runs against a local portal only (loopback address, the GHL read stub); its failure case answers the request in the browser and writes nothing.
 */
test.use({ storageState: statePath("admin"), permissions: ["clipboard-read", "clipboard-write"] });
test.beforeEach(async ({ page }, testInfo) => {
  needs("admin", testInfo);
  // GET /api/players answers seeded: false until the one-time seed (plan 0083); there are no players to look at then.
  const answer = await page.request.get("/api/players?tab=active&pageSize=1");
  const body = answer.ok() ? await answer.json() as { seeded?: boolean } : {};
  testInfo.skip(body.seeded === false, "Players is not seeded yet in this environment (plan 0083): run the seed on Players › Import from GHL first");
});

const LINKS = ["View details", "Open CV", "Copy CV link", "Open video", "Copy video link", "Open TM", "Copy TM link", "Copy profile"];
/** What an admin also gets after the links (Set level… is issue #635; Edit player… is issue #659, the same modal as Player detail's Edit). */
const ADMIN_EDITS = ["Set manager…", "Set level…", "Edit player…"];
const WORKFLOW = ["Mark complete", "Pause"];

/** The table rows that hold an Actions menu (the header row does not), players only: a saved registration's name links to /approvals instead. */
const rowsWithMenu = (page: Page): Locator => page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) }).filter({ has: page.locator('a[href^="/players/"]') });

/** Loads the Active list and returns the first row that has an Actions menu. */
async function firstActiveRow(page: Page): Promise<Locator> {
  await page.goto("/players?tab=active");
  await expect(page.getByRole("heading", { name: "Players", level: 1 })).toBeVisible();
  const row = rowsWithMenu(page).first();
  await expect(row, "the Active list has at least one player").toBeVisible({ timeout: 30_000 });
  return row;
}

test("the table has one Actions column instead of the CV, Video, TM and Profile columns", async ({ page }) => {
  await firstActiveRow(page);
  await expect(page.getByRole("columnheader", { name: "Actions" })).toBeVisible();
  for (const name of ["CV", "Video", "TM", "Profile"]) await expect(page.getByRole("columnheader", { name, exact: true })).toHaveCount(0);
});

test("an Active row's menu lists the links, a separator and the workflow actions", async ({ page }) => {
  const row = await firstActiveRow(page);
  await rowMenuTrigger(row).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  await expect(menu.getByRole("menuitem")).toHaveText([...LINKS, ...ADMIN_EDITS, ...WORKFLOW]);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  // The separator sits between the links and the workflow actions, in the document order.
  const order = await menu.locator('[role="menuitem"], [role="separator"]').evaluateAll(nodes => nodes.map(node => node.getAttribute("role") === "separator" ? "---" : node.textContent));
  expect(order).toEqual([...LINKS, ...ADMIN_EDITS, "---", ...WORKFLOW]);
});

test("Copy profile shows a toast and puts the player's name and links on the clipboard", async ({ page }) => {
  const row = await firstActiveRow(page);
  const name = (await row.getByRole("cell").first().innerText()).trim();
  await rowMenuTrigger(row).click();
  await page.getByRole("menuitem", { name: "Copy profile" }).click();
  await expect(page.getByText("Profile copied")).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0); // choosing an item closes the menu
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied.startsWith(name)).toBe(true);
  expect(copied).toMatch(/- CV - .+\n- Video - .+\n- TM - .+/);
  await expect(page.getByText("Profile copied")).toHaveCount(0, { timeout: 10_000 }); // the toast goes away by itself
});

test("Escape closes the menu and returns focus to its button", async ({ page }) => {
  const row = await firstActiveRow(page);
  const trigger = rowMenuTrigger(row);
  await trigger.click();
  await expect(page.getByRole("menu")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("the Onboarding tab's menu has the links, a separator and Activate (plan 0083)", async ({ page }) => {
  await firstActiveRow(page);
  await page.getByRole("tab", { name: /^Onboarding/ }).click();
  const row = rowsWithMenu(page).first();
  // An empty Onboarding list has nothing to open; the check is skipped then.
  // isVisible does not wait, so wait for the list to load before deciding it is empty.
  test.skip(!(await row.waitFor({ timeout: 30_000 }).then(() => true, () => false)), "no onboarding players to look at");
  await rowMenuTrigger(row).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText([...LINKS, "Activate"]);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  await page.keyboard.press("Escape");
});

test("the player name opens the detail page: six tabs that change ?tab=, a reload keeps the tab, the breadcrumb returns to Players (plan 0068; header buttons and Back link removed by #43)", async ({ page }) => {
  const row = await firstActiveRow(page);
  const link = row.getByRole("cell").first().getByRole("link");
  const name = (await link.innerText()).trim();
  await link.click();
  await expect(page).toHaveURL(/\/players\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: /breadcrumb/i }).getByText(name)).toBeVisible();
  const tabs = page.getByRole("tablist", { name: "Player sections" }).getByRole("tab");
  await expect(tabs).toHaveText(["Overview", "GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  // Issue #394: the Overview's section cards (h2 headers) and the Next Action (issue #414: the banner above the tabs). Stitch mockup (portal 0.118.0): Player Information (h3) sits inside Profile & Status.
  for (const heading of ["Profile & Status", "Market & Opportunities", "Management & Operations", "Recent Activity", "Next Action"]) await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Player Information" })).toBeVisible();
  // Plan 0086: the field map tab (GHL Details since issue #394), a field sheet with one switcher tab per collection of the field map.
  await page.getByRole("tab", { name: "GHL Details" }).click();
  await expect(page).toHaveURL(/\?tab=ghl$/);
  const collections = page.getByRole("tablist", { name: "GHL Details collections" });
  for (const name of ["Application form", "CV + highlights", "Shortlist"]) await expect(collections.getByRole("tab", { name: new RegExp(`^${name.replace("+", "\\+")}`) })).toBeVisible();
  await collections.getByRole("tab", { name: /^Shortlist/ }).click();
  await expect(page.getByRole("heading", { level: 3, name: "Shortlist", exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Assets" }).click();
  await expect(page).toHaveURL(/\?tab=assets$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Assets" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("navigation", { name: /breadcrumb/i }).getByRole("link", { name: "Players" }).click();
  await expect(page).toHaveURL(/\/players$/);
});

/** Issue #394: the first Active player's detail page, at `query`. */
async function openDetail(page: Page, query = "") {
  const row = await firstActiveRow(page);
  const href = await row.locator('a[href^="/players/"]').first().getAttribute("href");
  await page.goto(`${href}${query}`);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 30_000 });
  return href!;
}

test("issue #394: an old ?tab=intake link opens GHL Details, and no tab of the staff page shows the word Intake", async ({ page }) => {
  await openDetail(page, "?tab=intake");
  await expect(page.getByRole("tab", { name: "GHL Details" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tablist", { name: "GHL Details collections" })).toBeVisible();
  for (const tab of ["Overview", "GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("main"), tab).not.toContainText(/\bIntake\b/);
  }
});

test("issue #394: a section card toggles with Enter and Space, shows its focus ring, says aria-expanded, and stays closed across a tab change", async ({ page }) => {
  await openDetail(page);
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  const header = page.getByRole("button", { name: /^Player Information/ });
  await expect(header).toHaveAttribute("aria-expanded", "true");
  const region = page.getByRole("region", { name: /^Player Information/ });
  await expect(region).toBeVisible();
  await header.focus();
  await page.keyboard.press("Enter");
  await expect(header).toHaveAttribute("aria-expanded", "false");
  await expect(region).toHaveCount(0);
  expect(await header.evaluate(element => getComputedStyle(element).outlineStyle), "a visible focus ring").toBe("solid");
  await page.keyboard.press("Space");
  await expect(header).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Enter");
  await expect(header).toHaveAttribute("aria-expanded", "false");
  // Still closed after a trip to the Overview and back; the other cards keep their own state. Stitch container card: on the Overview only Profile & Status starts open.
  await page.getByRole("tab", { name: "Overview", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Profile & Status/ })).toHaveAttribute("aria-expanded", "true");
  for (const name of [/^Market & Opportunities/, /^Management & Operations/, /^Recent Activity/]) await expect(page.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("tab", { name: "Payments", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Player Information/ })).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("button", { name: /^Payments/ })).toHaveAttribute("aria-expanded", "true");
});

test("issue #414: the Next Action banner sits under the header on every tab, full width with its action on the right; below 768px it stacks; at 375px nothing scrolls sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDetail(page);
  const header = page.locator("header.ds-detail-header"), next = page.getByRole("region", { name: "Next Action" }), tabs = page.getByRole("tablist", { name: "Player sections" });
  await expect(next).toHaveCount(1);
  const [head, banner, strip] = [await header.boundingBox(), await next.boundingBox(), await tabs.boundingBox()];
  expect(banner!.y, "the banner under the header").toBeGreaterThanOrEqual(head!.y + head!.height - 1);
  expect(strip!.y, "the tabs under the banner").toBeGreaterThanOrEqual(banner!.y + banner!.height - 1);
  expect(Math.abs(banner!.width - head!.width), "as wide as the header").toBeLessThan(2);
  const title = next.locator(".ds-next-action__title"), action = next.locator(".ds-next-action__action");
  if (await action.count()) expect((await action.boundingBox())!.x, "the action on the right").toBeGreaterThan((await title.boundingBox())!.x + 200);
  for (const tab of ["GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments", "Overview"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await expect(next, `${tab}: the Next Action shows once`).toHaveCount(1);
    expect((await next.boundingBox())!.y, `${tab}: above the tabs`).toBeLessThan((await tabs.boundingBox())!.y);
  }
  await page.setViewportSize({ width: 375, height: 812 });
  for (const tab of ["Overview", "GHL Details", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    expect((await next.boundingBox())!.y, `${tab}: the banner above the tabs`).toBeLessThan((await tabs.boundingBox())!.y);
    if (await action.count()) expect((await action.boundingBox())!.y, `${tab}: the action under the text`).toBeGreaterThan((await title.boundingBox())!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${tab}: no sideways scroll`).toBe(true);
  }
});

test("issue #414: Player Information is a label-over-value grid of 4 columns from 1024px, 2 from 640px and 1 below; every row stays", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDetail(page);
  const grid = page.locator(".player-info--grid");
  const columns = () => grid.evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  for (const label of ["Date of Birth", "Position", "Passport", "Current Location", "Pathway", "Payment Status", "Assigned Staff", "Target Markets", "Guardian"]) await expect(grid.getByText(label, { exact: true })).toBeVisible();
  expect(await columns(), "1440px").toBe(4);
  await page.setViewportSize({ width: 800, height: 900 });
  expect(await columns(), "800px").toBe(2);
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await columns(), "375px").toBe(1);
});

test("issue #414: Message and Edit are icon-only buttons named for screen readers with a tooltip; Sync with GHL keeps its words; Edit opens the Edit player modal", async ({ page }) => {
  await openDetail(page);
  const actions = page.getByRole("group", { name: "Player actions" });
  const message = actions.getByRole("button", { name: "Message", exact: true }), edit = actions.getByRole("button", { name: "Edit", exact: true });
  await expect(message).toBeVisible();
  await expect(edit).toBeVisible();
  await expect(message).toHaveText("");
  await expect(edit).toHaveText("");
  await expect(actions.getByRole("button", { name: "Sync with GHL" })).toBeVisible();
  await edit.hover();
  // Radix also keeps a visually hidden copy with the tooltip role; the first is the pill.
  await expect(page.getByRole("tooltip").first()).toContainText("Edit");
  if (await message.isDisabled()) {
    await message.hover();
    await expect(page.getByRole("tooltip").first(), "why Message is off").toContainText("The player has no portal account yet");
  }
  if (await edit.isEnabled()) {
    await edit.click();
    await expect(page.getByRole("dialog")).toBeVisible();
  } else {
    await edit.hover();
    await expect(page.getByRole("tooltip").first(), "why Edit is off: a portal-only player has no GHL contact to save to").toContainText("The player is not in GHL yet");
  }
});

test("View details in the row menu opens the same page (plan 0068)", async ({ page }) => {
  const row = await firstActiveRow(page);
  const href = await row.getByRole("cell").first().getByRole("link").getAttribute("href");
  await rowMenuTrigger(row).click();
  await page.getByRole("menuitem", { name: "View details" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("Payment Plan is on every tab and Partners on all but Onboarding; each tab is its own URL and Back returns to the one before (plan 0071, issue #153)", async ({ page }) => {
  await firstActiveRow(page);
  for (const [tab, partners] of [["Completed", 1], ["Paused", 1], ["Onboarding", 0], ["All", 1], ["Active", 1]] as const) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await expect(page.getByRole("tab", { name: new RegExp(`^${tab}`) })).toHaveAttribute("aria-selected", "true");
    await expect(page, tab).toHaveURL(tab === "All" ? /\/players$/ : new RegExp(`[?&]tab=${tab.toLowerCase()}`));
    await expect(page.getByRole("columnheader", { name: "Payment", exact: true }), tab).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Partners", exact: true }), tab).toHaveCount(partners);
  }
  await page.goBack();
  await expect(page.getByRole("tab", { name: /^All/ })).toHaveAttribute("aria-selected", "true");
});

test("a filter, a sort and the search go to the URL; a reload keeps them, Back undoes the last change and Clear keeps the tab (issue #153)", async ({ page }) => {
  await page.goto("/players?tab=active");
  await expect(page.getByRole("heading", { name: "Players", level: 1 })).toBeVisible();
  await page.getByRole("group", { name: "Positions" }).getByRole("button", { name: /^ST\b/ }).click();
  await expect(page).toHaveURL(/[?&]pos=ST/);
  await expect(page.getByRole("group", { name: "Positions" }).getByRole("button", { name: /^ST\b/ })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("radio", { name: "EU", exact: true }).click();
  await expect(page).toHaveURL(/[?&]region=EU/);
  await page.reload();
  await expect(page.getByRole("radio", { name: "EU", exact: true })).toHaveAttribute("aria-checked", "true");
  await page.goBack();
  await expect(page).not.toHaveURL(/region=EU/);
  await expect(page).toHaveURL(/[?&]pos=ST/);
  // "/" focuses the filter panel search (the only one since the second mockup; shown on phones too); typing replaces the URL entry (no new history step).
  await page.locator("body").press("/");
  await expect(page.getByRole("searchbox", { name: "Search players" })).toBeFocused();
  await page.keyboard.type("zz-no-such-player");
  await expect(page).toHaveURL(/[?&]q=zz-no-such-player/);
  await expect(page.getByText("No players match these filters.")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/players\?tab=active$/);
  await expect(page.getByRole("searchbox", { name: "Search players" })).toHaveValue("");
});

test("selection survives a page change and clears on a filter change; Select all N matching, Export and Copy cover the whole set (issue #153 PR C)", async ({ page, browserName }) => {
  test.skip((page.viewportSize()?.width ?? 1280) <= 700, "the page's Select all box is in the table header (desktop)");
  await page.goto("/players?pageSize=20");
  const boxes = page.getByRole("checkbox", { name: /^Select (?!all)/ });
  await expect(boxes.first()).toBeVisible({ timeout: 30_000 });
  const total = Number((await page.locator(".players-results__count").textContent())?.match(/\d+/)?.[0] ?? 0);
  test.skip(total <= 20, "needs more than one page of players");
  await boxes.first().check();
  await page.getByRole("button", { name: /next page/i }).first().click();
  await expect(page).toHaveURL(/[?&]page=2/);
  await boxes.first().check();
  await expect(page.getByText("2 selected", { exact: true })).toBeVisible();
  const [picked] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export 2 selected" }).click()]);
  expect(picked.suggestedFilename()).toMatch(/^players-\d{4}-\d{2}-\d{2}\.csv$/);
  await page.getByRole("radio", { name: "EU", exact: true }).click();
  await expect(page.getByText(/^\d+ selected$/)).toHaveCount(0);

  await page.goto("/players?pageSize=20");
  await expect(boxes.first()).toBeVisible({ timeout: 30_000 });
  await page.getByRole("checkbox", { name: /select all/i }).first().check();
  await page.getByRole("button", { name: `Select all ${total} matching` }).click();
  await expect(page.getByText(`All ${total} selected`)).toBeVisible();
  await page.getByRole("button", { name: /^Copy \d+ blocks?$/ }).click();
  await expect(page.getByText(/^Copied \d+ profiles?$/).first()).toBeVisible();
  if (browserName === "chromium") expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/- CV - /);
});

test("Save view stores the current list by name; opening it restores the URL; it can be deleted (issue #153 PR C)", async ({ page }) => {
  const name = `e2e view ${Date.now()}`;
  await page.goto("/players?tab=active&region=EU&sort=age");
  await expect(page.getByRole("heading", { name: "Players", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Save view" }).click();
  await page.getByLabel("View name").fill(name);
  await page.getByRole("dialog").getByRole("button", { name: "Save view" }).click();
  await expect(page.getByText(`View "${name}" saved`)).toBeVisible();
  await page.goto("/players");
  await page.getByRole("button", { name: /^Saved views/ }).click();
  await page.getByRole("menuitem", { name }).click();
  await expect(page).toHaveURL(/\/players\?tab=active&region=EU&sort=age$/);
  await page.getByRole("button", { name: /^Saved views/ }).click();
  await page.getByRole("menuitem", { name: "Manage saved views" }).click();
  await page.getByRole("button", { name: `Delete ${name}` }).click();
  await page.getByRole("button", { name: "Delete view" }).click();
  await expect(page.getByText(`View "${name}" deleted`)).toBeVisible();
});

test("Player Detail: Copied from GHL, then Sync with GHL (in the header band) updates the time with a success alert below the button; a failed refresh shows an error and keeps the copy (plan 0084, local only)", async ({ page, baseURL }) => {
  test.skip(!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(baseURL ?? ""), "Refresh rewrites the player's copy in D1: local portal with the GHL read stub only");
  const row = await firstActiveRow(page);
  await row.getByRole("cell").first().getByRole("link").click();
  await expect(page).toHaveURL(/\/players\/[^/?]+$/);
  const url = page.url();
  const copied = page.getByText(/^Copied from GHL /), time = copied.locator("time");
  await expect(copied, "the seed wrote the copy").toBeVisible({ timeout: 30_000 });
  const before = await time.getAttribute("datetime");
  const button = page.getByRole("button", { name: "Sync with GHL" });
  await button.click();
  const success = page.getByRole("status").filter({ hasText: "Synced with GHL." });
  await expect(success).toBeVisible({ timeout: 30_000 });
  await expect(time).not.toHaveAttribute("datetime", before ?? "", { timeout: 30_000 });
  const [buttonBox, alertBox] = [await button.boundingBox(), await success.boundingBox()];
  expect(alertBox!.y, "the alert sits below the button").toBeGreaterThan(buttonBox!.y + buttonBox!.height - 1);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  expect(page.url()).toBe(url);

  const kept = await time.getAttribute("datetime");
  await page.route("**/api/players/*/refresh", route => route.fulfill({ status: 503, json: { error: "GHL could not be read, so nothing was changed. Try again." } }));
  await button.click();
  await expect(page.getByRole("alert").filter({ hasText: "GHL could not be read" })).toBeVisible();
  await expect(time).toHaveAttribute("datetime", kept ?? "");
  await expect(page.getByRole("heading", { level: 2, name: "Player Information" })).toBeVisible();
});
