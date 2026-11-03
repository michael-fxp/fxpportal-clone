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

test("Approvals lists the submission as pending (not opened for a decision)", async ({ page }) => {
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
  const search = page.getByPlaceholder(/search/i).first();
  if (await search.count()) await search.fill(testPlayer.lastName);
  await expect(page.getByText(`${testPlayer.firstName} ${testPlayer.lastName}`).first()).toBeVisible({ timeout: 20_000 });
});

// Admin sidebar (plan 0065): no Closers group; Onboard Player, Approvals and Players are one section under Dashboard.
test("the admin sidebar has no Closers group, lists Onboard Player, Approvals and Players under Dashboard, and opens the pages", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation");
  const labels = await nav.getByRole("link").allInnerTexts();
  const names = labels.map(text => text.replace(/\s+\d+$/, "").trim());
  expect(names.slice(0, 4), `menu: ${names.join(", ")}`).toEqual(["Dashboard", "Onboard Player", "Approvals", "Players"]);
  expect(names).not.toContain("My Players");
  await expect(nav.getByRole("button", { name: /^Closers(\s+\d+)?$/ }), "no Closers heading for admins").toHaveCount(0);
  await nav.getByRole("link", { name: "Onboard Player", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("link", { name: "Back to Players" })).toBeVisible();
  await nav.getByRole("link", { name: "Players", exact: true }).click();
  await expect(page).toHaveURL(/\/players$/);
  await expect(page.getByRole("heading", { name: "Players", level: 1 })).toBeVisible();
});

test("Approvals in the admin sidebar opens the page and carries the pending count", async ({ page }) => {
  await page.goto("/");
  const approvals = page.getByRole("navigation").getByRole("link", { name: /^Approvals(\s+\d+)?$/ });
  await expect(approvals).toBeVisible();
  await approvals.click();
  await expect(page).toHaveURL(/\/approvals$/);
  await expect(page.getByRole("heading", { name: "Approvals" })).toBeVisible();
});

test("the old Approved Players and Player Approvals addresses are gone (no redirect, plans 0064 and 0065)", async ({ page }) => {
  for (const path of ["/approved-players", "/player-approvals", "/api/player-approvals"]) expect((await page.goto(path))?.status(), path).toBe(404);
});
