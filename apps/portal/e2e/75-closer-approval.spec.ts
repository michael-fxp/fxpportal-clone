import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { statePath } from "./support/accounts";
import { needs, rowMenuTrigger } from "./support/page";

/**
 * A closer's read-only Approvals (plan 0053): the sidebar item, the queue with only their own submissions, the review page without a decision, and another closer's
 * submission answering 404. Written ahead of the deploy: every test is skipped (reported as fixme) until it is deployed, then run with E2E_CLOSER_APPROVALS=1.
 *
 * Read only, as in production rules of plan 0035: it never clicks Approve, Reject, Request changes, Verify or Edit price (it checks they are absent) and never submits a form.
 * Edit and resubmit is only opened (it navigates to the form); nothing is sent. Needs the closer details in the root .env; the admin session is used to find a submission
 * of another closer, and the test is skipped when none exists.
 */
test.describe.configure({ mode: "serial" });
test.fixme(process.env.E2E_CLOSER_APPROVALS !== "1", "plan 0053 (read-only Approvals for closers) is built but not deployed yet; set E2E_CLOSER_APPROVALS=1 once it is deployed");
test.use({ storageState: statePath("closer") });
test.beforeEach(async ({}, testInfo) => needs("closer", testInfo));

const STATUSES = ["pending_review", "awaiting_payment", "approved", "changes_requested", "rejected"] as const;
type Listing = { rows: { id: string; canResubmit?: boolean }[]; total: number; counts: Record<string, number>; approvers?: unknown };
const rowsWithMenu = (page: Page): Locator => page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) });
const card = (page: Page, heading: string): Locator => page.locator("section.form-card").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });
const list = async (page: Page, view: string) => await (await page.request.get(`/api/approvals?view=${view}&pageSize=100`)).json() as Listing;

test("Approvals is the fourth item of the Closers group, after My Players, with no pending count", async ({ page }) => {
  await page.goto("/closers");
  const links = page.getByRole("navigation").getByRole("link");
  expect(await links.allInnerTexts()).toEqual(["Dashboard", "Onboard Player", "My Players", "Approvals", "Settings"]);
  await links.filter({ hasText: "Approvals" }).click();
  await expect(page).toHaveURL(/\/approvals$/);
  await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
});

test("the queue is read only: no approver banner, the tabs and columns of the admin queue, and every row has an Action menu", async ({ page }) => {
  await page.goto("/approvals");
  await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: /^Pending \(\d+\)$/ })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("tab", { name: /^Awaiting payment \(\d+\)$/ })).toBeVisible(); // plan 0067: closers see their own awaiting rows, read only
  await expect(page.getByText(/Player Approvers?:|No active Player Approver/)).toHaveCount(0);
  const headers = await page.getByRole("columnheader").allInnerTexts();
  for (const header of ["Player name", "Program", "Program price", "Amount reported", "Payment agreement", "Submission date", "Status", "Action"]) expect(headers, header).toContain(header);
  const first = rowsWithMenu(page).first();
  test.skip(await first.count() === 0, "the closer has no pending submission to look at");
  await rowMenuTrigger(first).click();
  const items = await first.getByRole("menuitem").allInnerTexts();
  expect(items.slice(0, 2)).toEqual(["View details", "View proof of payment"]);
  expect(items, "a Pending row cannot be edited and resubmitted").not.toContain("Edit and resubmit");
  await page.keyboard.press("Escape");
});

test("only the closer's own submissions are listed, the counts match, and another closer's submission answers 404 (detail and receipt)", async ({ page, browser }) => {
  const own = new Set<string>();
  for (const view of STATUSES) {
    const listing = await list(page, view);
    expect(listing.approvers, "no approver list is sent to a closer").toBeUndefined();
    expect(listing.total, `${view}: the tab count is the number of their rows`).toBe(listing.counts[view]);
    for (const row of listing.rows) {
      own.add(row.id);
      // The Closer Dashboard applies the same owner rule, so every listed row must open there too.
      expect((await page.request.get(`/api/closers/players/${row.id}`)).status(), row.id).toBe(200);
    }
  }
  const admin = await browser.newContext({ storageState: statePath("admin") });
  let foreign: string | undefined;
  for (const view of STATUSES) foreign ??= ((await (await admin.request.get(`/api/approvals?view=${view}&pageSize=100`)).json()) as Listing).rows.find(row => !own.has(row.id))?.id;
  await admin.close();
  test.skip(!foreign, "no other closer's submission exists to try");
  expect((await page.request.get(`/api/approvals/${foreign}`)).status()).toBe(404);
  expect((await page.request.get(`/api/approvals/${foreign}/receipt`)).status()).toBe(404);
});

test("the review page shows the read-only note and no decision button, no Verify, no Edit price and no approver banner", async ({ page }) => {
  let id: string | undefined;
  for (const view of STATUSES) id ??= (await list(page, view)).rows[0]?.id;
  test.skip(!id, "the closer has no submission to look at");
  await page.goto(`/approvals/${id}`);
  await expect(page.getByText("Read only. The approver decides; the reason appears here.")).toBeVisible({ timeout: 20_000 });
  for (const name of ["Approve", "Request changes", "Reject"]) await expect(page.getByRole("button", { name, exact: true }), name).toHaveCount(0);
  await expect(page.getByRole("button", { name: /payment link/i }), "plan 0067: a closer sends the link from their player page, not from Approvals").toHaveCount(0);
  await expect(page.getByText(/Player Approvers?:|No active Player Approver|Only a Player Approver can record/)).toHaveCount(0);
  const payments = card(page, "Payments");
  await expect(payments).toBeVisible({ timeout: 20_000 });
  for (const name of ["Verify", "Edit price", "Add payment", "Propose schedule"]) await expect(payments.getByRole("button", { name }), name).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Activity history" })).toBeVisible();
});

test("a Changes requested row that was not replaced offers Edit and resubmit, which opens the form for that submission (nothing is submitted)", async ({ page }) => {
  const sentBack = (await list(page, "changes_requested")).rows.some(row => row.canResubmit);
  test.skip(!sentBack, "the closer has no returned submission waiting for a correction");
  await page.goto("/approvals");
  await page.getByRole("tab", { name: /^Changes requested/ }).click();
  await expect(rowsWithMenu(page).first()).toBeVisible({ timeout: 20_000 });
  // Open the menu of a row that has the item: not every row in this tab does (a replaced one has none).
  for (let index = 0; index < await rowsWithMenu(page).count(); index++) {
    const candidate = rowsWithMenu(page).nth(index);
    await rowMenuTrigger(candidate).click();
    const edit = candidate.getByRole("menuitem", { name: "Edit and resubmit" });
    if (await edit.count()) {
      await edit.click();
      await expect(page).toHaveURL(/\/onboarding\?from=[A-Za-z0-9-]+$/);
      await expect(page.getByRole("form", { name: "Player Onboarding" })).toBeVisible({ timeout: 20_000 });
      return;
    }
    await page.keyboard.press("Escape");
  }
  throw new Error("no row offered Edit and resubmit");
});

test("plan 0067: on the player page of their own Awaiting payment registration the closer is offered Send payment link (looked at, never clicked: it would email the player)", async ({ page }) => {
  const awaiting = (await list(page, "awaiting_payment")).rows[0]?.id;
  test.skip(!awaiting, "the closer has no registration waiting for payment");
  await page.goto(`/closers/${awaiting}`);
  await expect(page.getByText("Awaiting payment").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("button", { name: /^(Send|Resend) payment link$/ })).toBeVisible();
});
