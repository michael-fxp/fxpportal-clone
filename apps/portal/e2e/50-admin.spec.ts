import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs } from "./support/page";
import { testPlayer } from "./support/identity";

/** The admin's view of the submission written by 40-submit.spec.ts. Read only: it never opens Approve, Reject or Request changes. */
test.use({ storageState: statePath("admin") });
test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

test("the Closers table shows the new row to the admin, with its closer", async ({ page }) => {
  await page.goto("/closers");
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
