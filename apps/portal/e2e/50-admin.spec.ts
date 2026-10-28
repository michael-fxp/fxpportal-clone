import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";
import { testPlayer } from "./support/identity";

/** The admin's view of the submission written by 40-submit.spec.ts. Read only: it never opens Approve, Reject or Request changes. */
test.use({ storageState: statePath("admin") });
test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

test("the My Players table shows the new row to the admin, with its closer", async ({ page }) => {
  await page.goto("/closers/players");
  await expect(page.getByRole("columnheader", { name: "Closer" })).toBeVisible();
  await page.getByPlaceholder("Search name, email or program").fill(testPlayer.lastName);
  await expect(page.getByRole("row").filter({ hasText: `${testPlayer.firstName} ${testPlayer.lastName}` })).toHaveCount(1, { timeout: 20_000 });
});

test("Player Approvals lists the submission as pending (not opened for a decision)", async ({ page }) => {
  await page.goto("/player-approvals");
  await expect(page.getByRole("heading", { name: "Player Approvals" })).toBeVisible();
  const search = page.getByPlaceholder(/search/i).first();
  if (await search.count()) await search.fill(testPlayer.lastName);
  await expect(page.getByText(`${testPlayer.firstName} ${testPlayer.lastName}`).first()).toBeVisible({ timeout: 20_000 });
});

// Plan 0038: the Players page is now Approved Players, directly under Player Approvals in the menu.
test("the sidebar lists the Closers items and Approved Players directly under Player Approvals, and opens the page", async ({ page }) => {
  await page.goto("/");
  const labels = await page.getByRole("navigation").getByRole("link").allInnerTexts();
  const names = labels.map(text => text.replace(/\s+\d+$/, "").trim());
  expect(names.indexOf("Approved Players"), `menu: ${names.join(", ")}`).toBe(names.indexOf("Player Approvals") + 1);
  expect(names.slice(names.indexOf("Onboard Player") - 1, names.indexOf("My Players") + 1), `menu: ${names.join(", ")}`).toEqual(["Dashboard", "Onboard Player", "My Players"]);
  await page.getByRole("navigation").getByRole("link", { name: "Approved Players", exact: true }).click();
  await expect(page).toHaveURL(/\/approved-players$/);
  await expect(page.getByRole("heading", { name: "Approved Players" })).toBeVisible();
});

// The Closers group of the admin sidebar is a collapsible with indented items (plan 0050 follow-up); it is open to start with.
test("the Closers group of the sidebar collapses and opens again", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("navigation").getByRole("button", { name: "Closers", exact: true });
  const mine = page.getByRole("navigation").getByRole("link", { name: "My Players", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(mine).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(mine).toBeHidden();
  await toggle.click();
  await expect(mine).toBeVisible();
});

test("the old Players address redirects to Approved Players", async ({ page }) => {
  await page.goto("/players");
  await expect(page).toHaveURL(/\/approved-players$/);
});
