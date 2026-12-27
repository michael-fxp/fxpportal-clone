import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { loopback, statePath } from "./support/accounts";
import { needs, rowMenuTrigger } from "./support/page";

/**
 * Issue #635: admins set a player's level (tier) with Set level… on a Players row and with the Application Playing Level dropdown in Edit player (on its Overview tab, from Player Detail and from the Players row's Edit player…, issue #659). Both send the Edit player
 * save (`PATCH /api/players/<id>` with `cf.QLlLDsofbMdl5ZRlrfq0`). Against a deployed portal every save is answered by a stub (`page.route`), so no player and no GHL contact
 * changes. Against a local portal (loopback address, GHL_READ_ONLY with no live GHL) the save goes through to the local D1 copy, and the tests also check it after a reload.
 * Desktop only: the cards view at 375px shares the same row menu.
 */
const TIERS = ["Amateur", "High Amateur", "Entry Semi Pro", "Semi Pro", "High Semi Pro", "Entry Pro", "Mid-Level Pro"];
/** Issue #815: no longer offered; a player who holds it sees it as a disabled last option. */
const RETIRED = "College or academy";
const LEVEL_KEY = "cf.QLlLDsofbMdl5ZRlrfq0";

test.use({ storageState: statePath("admin") });
test.beforeEach(async ({ page }, testInfo) => {
  needs("admin", testInfo);
  testInfo.skip(testInfo.project.name === "mobile", "the table view; the cards share the row menu");
  const answer = await page.request.get("/api/players?tab=active&pageSize=1");
  const body = answer.ok() ? await answer.json() as { seeded?: boolean; total?: number } : {};
  testInfo.skip(body.seeded === false || !body.total, "no Active players in this environment");
});

/** The level saves the page sends; stubbed with a 200 unless the portal is local. */
async function levelSaves(page: Page) {
  const sent: Record<string, unknown>[] = [];
  await page.route(/\/api\/players\/[^/?]+$/, async route => {
    if (route.request().method() !== "PATCH") return route.continue();
    const changes = (route.request().postDataJSON() as { changes: Record<string, unknown> }).changes;
    sent.push(changes);
    if (loopback()) return route.continue();
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ fields: ["Application Playing Level"] }) });
  });
  return sent;
}

/** The open Dropdown's option names. */
const optionNames = async (page: Page) => (await page.getByRole("option").allInnerTexts()).map(text => text.trim());
/** The tier to save: Entry Pro (AC 2), or Mid-Level Pro when the player is Entry Pro already. */
const another = (current: string) => (current === "Entry Pro" ? "Mid-Level Pro" : "Entry Pro");
/** The row's Level cell, by the Level column's place in the header. */
async function levelCell(page: Page, row: Locator) {
  const headers = (await page.locator("table thead th").allTextContents()).map(text => text.trim());
  return row.locator(":scope > td, :scope > th").nth(headers.indexOf("Level"));
}

async function firstActiveRow(page: Page): Promise<Locator> {
  await page.goto("/players?tab=active&cols=level");
  await expect(page.getByRole("heading", { name: "Players", level: 1 })).toBeVisible();
  const row = page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) }).filter({ has: page.locator('a[href^="/players/"]') }).first();
  await expect(row, "the Active list has at least one player").toBeVisible({ timeout: 30_000 });
  return row;
}

test("Players: Set level… opens a modal with exactly the 7 tiers, the current one picked; Save updates the row's Level in place", async ({ page }) => {
  const sent = await levelSaves(page);
  const row = await firstActiveRow(page);
  const level = await levelCell(page, row);
  const current = (await level.innerText()).trim();
  await page.evaluate(() => { (window as unknown as { stayed: boolean }).stayed = true; });

  await rowMenuTrigger(row).click();
  await page.getByRole("menuitem", { name: "Set level…" }).click();
  const dialog = page.getByRole("dialog", { name: "Set level" });
  await expect(dialog).toBeVisible();
  const picker = dialog.getByRole("combobox");
  if ([...TIERS, RETIRED].includes(current)) await expect(picker).toHaveText(current);
  else {
    await expect(picker).toHaveText("Choose a level");
    await expect(dialog.getByRole("button", { name: "Save level" }), "no tier yet: Save waits for a pick").toBeDisabled();
  }
  await picker.click();
  expect(await optionNames(page), "exactly the 7 tiers, no empty option").toEqual(current === RETIRED ? [...TIERS, RETIRED] : TIERS);
  const next = another(current);
  await page.getByRole("option", { name: next, exact: true }).click();
  await dialog.getByRole("button", { name: "Save level" }).click();
  await expect(dialog).toBeHidden();
  expect(sent).toEqual([{ [LEVEL_KEY]: next }]);
  await expect(level).toHaveText(next);
  expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed), "no page reload").toBe(true);
  if (loopback()) {
    await page.reload();
    await expect(await levelCell(page, await firstActiveRow(page)), "saved to the D1 copy").toHaveText(next);
  }
});

test("Players: Edit player… in the row menu opens the modal on Overview with the page's tabs, and the level dropdown is on it (issue #659)", async ({ page }) => {
  const row = await firstActiveRow(page);
  await rowMenuTrigger(row).click();
  await page.getByRole("menuitem", { name: "Edit player…" }).click();
  const modal = page.getByRole("dialog", { name: "Edit player" });
  await expect(modal).toBeVisible({ timeout: 30_000 });
  await expect(modal.getByRole("tab").filter({ hasText: /^(Overview|GHL Details|Assets|Opportunities)/ }), "the page's four tabs").toHaveCount(4);
  await expect(modal.getByRole("tab", { name: /^Overview/ })).toHaveAttribute("aria-selected", "true");
  await expect(modal.locator(`.fxp-dropdown:has(select[name="${LEVEL_KEY}"]) [role="combobox"]`), "the level is on Overview").toBeVisible();
});

test("Player Detail: Edit player has Application Playing Level as a tier dropdown on the Overview tab; saving it sends the tier and the summary shows it", async ({ page }) => {
  const sent = await levelSaves(page);
  const row = await firstActiveRow(page);
  const href = (await row.locator('a[href^="/players/"]').first().getAttribute("href"))!;
  await page.goto(`${href}?edit=1`);
  const modal = page.getByRole("dialog", { name: "Edit player" });
  await expect(modal).toBeVisible({ timeout: 30_000 });
  await expect(modal.getByRole("tab", { name: /^Overview/ })).toHaveAttribute("aria-selected", "true");
  const picker = modal.locator(`.fxp-dropdown:has(select[name="${LEVEL_KEY}"]) [role="combobox"]`);
  await expect(picker, "the level is on the Overview tab").toBeVisible();
  const current = (await picker.innerText()).trim();
  await picker.click();
  expect(await optionNames(page), "exactly the 7 tiers, no empty option").toEqual(current === RETIRED ? [...TIERS, RETIRED] : TIERS);
  const next = another(current);
  await page.getByRole("option", { name: next, exact: true }).click();
  await modal.getByRole("button", { name: "Save changes" }).click();
  await expect(modal).toBeHidden();
  expect(sent).toEqual([{ [LEVEL_KEY]: next }]);
  await expect(page.getByText("Saved: Application Playing Level.")).toBeVisible();
  if (loopback()) {
    await page.reload();
    await expect(page.locator(".player-info div").filter({ has: page.getByText("Level", { exact: true }) }).locator("dd"), "the summary shows the new tier").toHaveText(next);
  }
});
