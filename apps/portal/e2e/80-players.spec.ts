import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs, rowMenuTrigger } from "./support/page";

/**
 * The Actions menu of Players (plan 0044, renamed in plan 0064). Read only: it opens the menu of the first Active row, looks at the items, copies the profile and closes the menu.
 * Plan 0068: the name and View details open the Player Detail page; the tabs switch with ?tab= and Back to Players returns. Only reads.
 * Plan 0071: the columns of each tab (Payment Plan on all four, Partners off Onboarding).
 * Plan 0083 PR B: Players reads D1; the Onboarding menu has Activate after a separator. Before the seed the list is empty ("Not seeded yet"), so every test is skipped then.
 * It never clicks a workflow item (Activate, Mark complete, Pause), because that changes a real player's status, and never clicks an Open item, which would leave the page.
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
const WORKFLOW = ["Mark complete", "Pause"];

/** The table rows that hold an Actions menu (the header row does not), players only: a saved registration's name links to /approvals instead. */
const rowsWithMenu = (page: Page): Locator => page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) }).filter({ has: page.locator('a[href^="/players/"]') });

/** Loads the Active list and returns the first row that has an Actions menu. */
async function firstActiveRow(page: Page): Promise<Locator> {
  await page.goto("/players");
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
  await expect(menu.getByRole("menuitem")).toHaveText([...LINKS, ...WORKFLOW]);
  await expect(menu.getByRole("separator")).toHaveCount(1);
  // The separator sits between the links and the workflow actions, in the document order.
  const order = await menu.locator('[role="menuitem"], [role="separator"]').evaluateAll(nodes => nodes.map(node => node.getAttribute("role") === "separator" ? "---" : node.textContent));
  expect(order).toEqual([...LINKS, "---", ...WORKFLOW]);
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
  await page.getByRole("tab", { name: "Onboarding" }).click();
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

test("the player name opens the detail page: header, six tabs that change ?tab=, a reload keeps the tab, Back to Players returns (plan 0068)", async ({ page }) => {
  const row = await firstActiveRow(page);
  const link = row.getByRole("cell").first().getByRole("link");
  const name = (await link.innerText()).trim();
  await link.click();
  await expect(page).toHaveURL(/\/players\/[^/?]+$/);
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("navigation", { name: /breadcrumb/i }).getByText(name)).toBeVisible();
  for (const button of [/^Send Message$/, /^Edit/]) await expect(page.getByRole("button", { name: button })).toBeDisabled();
  const tabs = page.getByRole("tablist", { name: "Player sections" }).getByRole("tab");
  await expect(tabs).toHaveText(["Overview", "Assets", "Opportunities", "Activity", "Social Media", "Payments"]);
  await expect(page.getByRole("tab", { name: "Overview" })).toHaveAttribute("aria-selected", "true");
  for (const heading of ["Player Information", "Next Action", "Recent Activity"]) await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
  await page.getByRole("tab", { name: "Assets" }).click();
  await expect(page).toHaveURL(/\?tab=assets$/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Assets" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("link", { name: "Back to Players" }).click();
  await expect(page).toHaveURL(/\/players$/);
});

test("View details in the row menu opens the same page (plan 0068)", async ({ page }) => {
  const row = await firstActiveRow(page);
  const href = await row.getByRole("cell").first().getByRole("link").getAttribute("href");
  await rowMenuTrigger(row).click();
  await page.getByRole("menuitem", { name: "View details" }).click();
  await expect(page).toHaveURL(new RegExp(`${href}$`));
});

test("Payment Plan is on all four tabs and Partners is on all but Onboarding, with no page reload (plan 0071)", async ({ page }) => {
  await firstActiveRow(page);
  const url = page.url();
  for (const [tab, partners] of [["Active Players", 1], ["Completed Players", 1], ["Paused Players", 1], ["Onboarding", 0], ["Active Players", 1]] as const) {
    await page.getByRole("tab", { name: tab }).click();
    await expect(page.getByRole("columnheader", { name: "Payment Plan", exact: true }), tab).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Partners", exact: true }), tab).toHaveCount(partners);
    expect(page.url()).toBe(url);
  }
});
