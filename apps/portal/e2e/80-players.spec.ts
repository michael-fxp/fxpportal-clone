import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs, rowMenuTrigger } from "./support/page";

/**
 * The Actions menu of Players (plan 0044, renamed in plan 0064). Read only: it opens the menu of the first Active row, looks at the items, copies the profile and closes the menu.
 * It never clicks a workflow item (Mark complete, Pause), because that writes to GHL, and never clicks an Open item, which would leave the page.
 */
test.use({ storageState: statePath("admin"), permissions: ["clipboard-read", "clipboard-write"] });
test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

const LINKS = ["Open CV", "Copy CV link", "Open video", "Copy video link", "Open TM", "Copy TM link", "Copy profile"];
const WORKFLOW = ["Mark complete", "Pause"];

/** The table rows that hold an Actions menu (the header row does not). */
const rowsWithMenu = (page: Page): Locator => page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) });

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

test("the Onboarding tab's menu has the links only, with no separator", async ({ page }) => {
  await firstActiveRow(page);
  await page.getByRole("tab", { name: "Onboarding" }).click();
  const row = rowsWithMenu(page).first();
  // An empty Onboarding list has nothing to open; the check is skipped then.
  test.skip(!(await row.isVisible({ timeout: 30_000 }).catch(() => false)), "no onboarding players to look at");
  await rowMenuTrigger(row).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem")).toHaveText(LINKS);
  await expect(menu.getByRole("separator")).toHaveCount(0);
  await page.keyboard.press("Escape");
});
