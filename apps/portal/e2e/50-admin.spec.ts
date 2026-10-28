import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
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
  expect(names.slice(names.indexOf("Onboard Player") - 1, names.indexOf("Player Approvals") + 1), `menu: ${names.join(", ")}`).toEqual(["Dashboard", "Onboard Player", "My Players", "Player Approvals"]);
  await page.getByRole("navigation").getByRole("link", { name: "Approved Players", exact: true }).click();
  await expect(page).toHaveURL(/\/approved-players$/);
  await expect(page.getByRole("heading", { name: "Approved Players" })).toBeVisible();
});

// The Closers group of the admin sidebar is a collapsible with indented items (plan 0050 follow-up); it is open to start with.
// While it is collapsed its toggle also carries the pending approvals count, so the button's name is "Closers" or "Closers <count>" (plan 0051).
const closersToggle = (page: Page) => page.getByRole("navigation").getByRole("button", { name: /^Closers(\s+\d+)?$/ });

test("the Closers group of the sidebar collapses and opens again", async ({ page }) => {
  await page.goto("/");
  const toggle = closersToggle(page);
  const mine = page.getByRole("navigation").getByRole("link", { name: "My Players", exact: true });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(mine).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(mine).toBeHidden();
  await toggle.click();
  await expect(mine).toBeVisible();
});

// Plan 0051: Player Approvals moved into the Closers group, after My Players, and its count moves to the heading while the group is collapsed.
test("Player Approvals sits in the Closers group and its pending count shows on the heading while the group is collapsed", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation");
  const toggle = closersToggle(page);
  const group = page.locator(`[id="${await toggle.getAttribute("aria-controls")}"]`);
  const approvals = group.getByRole("link", { name: /^Player Approvals(\s+\d+)?$/ });
  await expect(approvals, "Player Approvals is inside the Closers group").toBeVisible();
  expect((await group.getByRole("link").allInnerTexts()).map(text => text.replace(/\s+\d+$/, "").trim())).toEqual(["Dashboard", "Onboard Player", "My Players", "Player Approvals"]);
  const pending = Number(/(\d+)$/.exec((await approvals.innerText()).trim())?.[1] ?? 0);
  await expect(toggle.locator(".app-badge"), "open: the count is on the item only").toHaveCount(0);
  test.skip(pending === 0, "no pending approvals, so there is no count to show on the heading");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(approvals).toBeHidden();
  await expect(toggle.locator(".app-badge")).toHaveText(String(pending));
  await expect(nav.getByRole("link", { name: "Approved Players", exact: true }), "Approved Players stays in the main group").toBeVisible();
  await toggle.click();
  await expect(approvals).toBeVisible();
  await expect(toggle.locator(".app-badge")).toHaveCount(0);
});

test("the old Players address redirects to Approved Players", async ({ page }) => {
  await page.goto("/players");
  await expect(page).toHaveURL(/\/approved-players$/);
});
