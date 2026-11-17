import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { actorRole, statePath } from "./support/accounts";
import { choose, field, form, needs, openOnboarding, openRowMenu, rowMenuTrigger, verifyPlayerEmail } from "./support/page";
import { testPlayer } from "./support/identity";

/**
 * Closer submission and admin approval (plans 0039 and 0067): the Save registration button, the Awaiting payment wording and tab, the duplicate refusal, the Approvals
 * dashboard columns, the Send payment link button (looked at, never clicked: it would email the player), the Payments summary and the approval dialog's payment tick.
 * Plan 0067: a new registration has no receipt and is Awaiting payment; it reaches Pending Approval only when the player uploads a receipt from the payment link, which this
 * spec never sends, so the tests that need a receipt (proof of payment, the Approve dialog, Edit price) run only on a Pending row and are skipped otherwise. Written ahead of the build and adjusted to the built pages:
 * every test is skipped (reported as fixme) until the feature is deployed with migration 0014, then run with E2E_APPROVAL=1. Not run against production yet.
 *
 * It looks at the PWTest submission written by 40-submit.spec.ts in the same run, or at an existing one when E2E_RUN_ID names its run id. Production rules of plan 0035
 * apply: nothing here ever clicks Approve, Reject, Request Changes or Verify in a confirmation. The only write attempt is a duplicate registration, which must be
 * refused and stores nothing. Email delivery and a rejection reaching the closer cannot be seen from here (no decision may be made), so they are not covered.
 */
test.describe.configure({ mode: "serial" });
test.fixme(process.env.E2E_APPROVAL !== "1", "plan 0039 (closer submission and admin approval) is built but not deployed yet; set E2E_APPROVAL=1 once it is deployed with migration 0014");

const fullName = `${testPlayer.firstName} ${testPlayer.lastName}`;
const search = (page: Page): Locator => page.getByPlaceholder("Search name, email or program");
/** A card of the review page by its heading. */
const card = (page: Page, heading: string): Locator => page.locator("section.form-card").filter({ has: page.getByRole("heading", { name: heading, exact: true }) });

/** Fills the whole registration form for the given player email (the same details as 40-submit.spec.ts). */
async function fillRegistration(page: Page, email: string) {
  await field(page, "firstName").fill(testPlayer.firstName);
  await field(page, "lastName").fill(testPlayer.lastName);
  await choose(page, "program", testPlayer.program);
  await choose(page, "respondentRole", "Player");
  await field(page, "playerEmail").fill(email);
  await verifyPlayerEmail(page);
  await page.locator("#whatsapp").fill(testPlayer.whatsapp);
  await choose(page, "paymentPlan", "Full");
  await choose(page, "currency", /USD/);
  await field(page, "totalPrice").fill(testPlayer.totalPrice);
  await field(page, "amountPaid").fill(testPlayer.amountPaid);
  await page.getByRole("checkbox").check();
}

test.describe("closer side (the registering account)", () => {
  test.use({ storageState: statePath("actor") });

  test("the form button says Save registration", async ({ page }) => {
    await openOnboarding(page);
    await expect(form(page).getByRole("button", { name: "Save registration" })).toBeVisible();
    await expect(form(page).getByRole("button", { name: /Submit/ })).toHaveCount(0);
  });

  test("the saved registration is shown as Awaiting payment in My Players and on the player page, with Send payment link for the closer who saved it", async ({ page }) => {
    await page.goto("/closers/players");
    await search(page).fill(testPlayer.lastName);
    const row = page.getByRole("row").filter({ hasText: fullName });
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await expect(row).toContainText("Awaiting payment");
    await page.getByRole("link", { name: fullName, exact: true }).click();
    await expect(page.getByText("Awaiting payment").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Send|Resend) payment link$/ })).toBeVisible(); // not clicked: it would email the player
  });

  test("the same player email cannot be registered again while the first is awaiting payment or pending", async ({ page }) => {
    await openOnboarding(page);
    await fillRegistration(page, testPlayer.email);
    await form(page).getByRole("button", { name: "Save registration" }).click();
    const refusal = page.getByRole("alert").filter({ hasText: /already registered/i }).first();
    await expect(refusal).toBeVisible({ timeout: 20_000 });
    await expect(refusal).toContainText(/Awaiting payment|Pending Approval/); // names the status ...
    await expect(refusal).toContainText(/submitted by \S+/); // ... and the closer who sent it
    // An admin also gets the link to the existing submission; the link is for admins only (a closer's own queue is at the sidebar), so a closer is not offered it.
    await expect(page.getByRole("link", { name: "Open it in Approvals" })).toHaveCount(actorRole() === "admin" ? 1 : 0);
    await expect(page).toHaveURL(/\/onboarding$/); // refused: stays on the form, not sent to a detail page
    await expect(field(page, "playerEmail")).toHaveValue(testPlayer.email);
    await expect(form(page).getByRole("button", { name: "Save registration" })).toBeEnabled();
  });

  test("the duplicate check ignores the case of the email", async ({ page }) => {
    await openOnboarding(page);
    await fillRegistration(page, testPlayer.email.toUpperCase());
    await form(page).getByRole("button", { name: "Save registration" }).click();
    await expect(page.getByRole("alert").filter({ hasText: /already registered/i }).first()).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(field(page, "playerEmail")).toHaveValue(testPlayer.email.toUpperCase());
  });

  test("the refused duplicate stored nothing: the player is still listed once", async ({ page }) => {
    await page.goto("/closers/players");
    await search(page).fill(testPlayer.lastName);
    await expect(page.getByRole("row").filter({ hasText: fullName })).toHaveCount(1, { timeout: 20_000 });
  });

  // Plan 0053: a closer opens the queue read only (their own rows, no decision); 75-closer-approval.spec.ts covers it in full.
  test("the closer opens the approvals queue but not a decision", async ({ page }, testInfo) => {
    needs("closer", testInfo);
    await page.goto("/approvals");
    await expect(page).toHaveURL(/\/approvals$/);
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Approve|Reject|Request changes)$/ })).toHaveCount(0);
  });
});

test.describe("admin side (read only)", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  /** The PWTest row on a tab of the queue: Awaiting payment (where a new registration is) or Pending (only after the player's upload). */
  async function openQueueRow(page: Page, tab: "Awaiting payment" | "Pending" = "Awaiting payment"): Promise<Locator> {
    await page.goto("/approvals");
    await expect(page.getByRole("heading", { name: "Approvals", exact: true })).toBeVisible();
    await page.getByRole("tab", { name: new RegExp(`^${tab} \\(\\d+\\)$`) }).click();
    await search(page).fill(testPlayer.lastName);
    return page.getByRole("row").filter({ hasText: fullName });
  }
  /** The PWTest row on the Pending tab, or a skip: this spec never sends the payment link, so the row is Pending only if someone uploaded a receipt for it. */
  async function openPendingRow(page: Page, testInfo: { skip: (condition: boolean, reason: string) => void }): Promise<Locator> {
    const row = await openQueueRow(page, "Pending");
    await page.waitForTimeout(1500);
    testInfo.skip(await row.count() === 0, "the PWTest row is Awaiting payment: it becomes Pending only when the player uploads a receipt from the payment link (never sent here)");
    return row;
  }

  test("plan 0067: the Awaiting payment tab lists the new registration with no decision button, the Pending badge ignores it, and its review page says No receipt yet and offers Send payment link (not clicked)", async ({ page }) => {
    const row = await openQueueRow(page);
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await expect(row).toContainText("Awaiting payment");
    await openRowMenu(row, "View details");
    await expect(page).toHaveURL(/\/approvals\/[A-Za-z0-9-]+$/);
    await expect(page.getByText("No receipt yet")).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Send|Resend) payment link$/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /^(Approve|Reject|Request changes)$/ })).toHaveCount(0);
    await expect(page.getByText(/Payment method/)).toHaveCount(0);
  });

  test("the Approvals dashboard has the approval columns and the new row's figures", async ({ page }) => {
    const row = await openQueueRow(page);
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    const headers = await page.getByRole("columnheader").allInnerTexts();
    for (const header of ["Player name", "Program", "Program price", "Amount reported", "Payment agreement", "Submission date", "Status", "Action"]) expect(headers, header).toContain(header);
    expect(headers).not.toContain("Proof of payment"); // plan 0042: it moved into the Action menu
    await expect(row).toContainText(testPlayer.program);
    await expect(row).toContainText("USD 1,200");
    await expect(row).toContainText("USD 500");
    await expect(row).toContainText("Full");
    await expect(row).toContainText("Awaiting payment");
  });

  test("the Action menu lists View details and View proof of payment, disables the proof while there is no receipt, and Escape closes it", async ({ page }) => {
    const row = await openQueueRow(page);
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    const trigger = rowMenuTrigger(row);
    await expect(trigger).toHaveAttribute("aria-haspopup", "menu");
    await expect(row.getByRole("menu")).toHaveCount(0);
    await trigger.click();
    await expect(row.getByRole("menu")).toBeVisible();
    await expect(row.getByRole("menuitem")).toHaveText(["View details", "View proof of payment"]);
    await expect(row.getByRole("menuitem", { name: "View details" })).toBeEnabled();
    await expect(row.getByRole("menuitem", { name: "View proof of payment" })).toBeDisabled(); // plan 0067: no receipt until the player uploads it
    await page.keyboard.press("Escape");
    await expect(row.getByRole("menu")).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });

  test("View proof of payment opens the receipt for an admin and closes again (a Pending row only)", async ({ page }, testInfo) => {
    const row = await openPendingRow(page, testInfo);
    await openRowMenu(row, "View proof of payment");
    const viewer = page.getByRole("dialog");
    await expect(viewer).toBeVisible();
    await expect(viewer.locator("img, iframe").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  });

  test("the review page shows the payment agreement and a Payments summary with reported and verified amounts", async ({ page }) => {
    const row = await openQueueRow(page);
    await expect(row).toHaveCount(1, { timeout: 20_000 });
    await openRowMenu(row, "View details");
    await expect(page).toHaveURL(/\/approvals\/[A-Za-z0-9-]+$/);
    await expect(page.getByText("Payment plan").first()).toBeVisible();
    const payments = card(page, "Payments");
    await expect(payments).toContainText("USD 500", { timeout: 20_000 });
    await expect(payments).toContainText(/Verified/);
    await expect(payments).toContainText(/Provisional/);
    await expect(payments.getByRole("button", { name: "Add payment" })).toHaveCount(0); // a review page does not change what the closer reported
  });

  test("the approval dialog asks for the payment tick and is left without deciding (a Pending row only)", async ({ page }, testInfo) => {
    const row = await openPendingRow(page, testInfo);
    await openRowMenu(row, "View details");
    const approve = page.getByRole("button", { name: "Approve", exact: true });
    test.skip(await approve.count() === 0, "the admin is not flagged as Player Approver: only a flagged approver sees Approve");
    await approve.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(/payment information were reviewed/i);
    await expect(dialog).toContainText(/Reported USD [\d,]+, verified USD 500/); // plan 0079: the form's amount counts as verified, and an upload reports the balance
    const tick = dialog.getByRole("checkbox", { name: /verified the actual payment/i });
    const confirm = dialog.getByRole("button", { name: "Approve", exact: true });
    await expect(tick).toBeVisible();
    await expect(confirm).toBeDisabled(); // not enabled until the tick
    await tick.check();
    await expect(confirm).toBeEnabled();
    await tick.uncheck();
    await expect(confirm).toBeDisabled();
    await dialog.getByRole("button", { name: "Cancel" }).click(); // never confirm in production
    await expect(dialog).toBeHidden();
  });

  test("Reject and Request Changes need a reason before they can be confirmed (cancelled, never confirmed; a Pending row only)", async ({ page }, testInfo) => {
    const row = await openPendingRow(page, testInfo);
    await openRowMenu(row, "View details");
    const reject = page.getByRole("button", { name: "Reject", exact: true });
    test.skip(await reject.count() === 0, "the admin is not flagged as Player Approver");
    await reject.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("button", { name: "Reject", exact: true })).toBeDisabled(); // no reason typed
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("Edit price is on the review page of a pending row; its dialog asks for a price and a reason and is cancelled (plan 0049, never saved; a Pending row only)", async ({ page }, testInfo) => {
    const row = await openPendingRow(page, testInfo);
    await openRowMenu(row, "View details");
    const payments = card(page, "Payments");
    await expect(payments).toContainText("USD 500", { timeout: 20_000 });
    const edit = payments.getByRole("button", { name: "Edit price" });
    test.skip(await edit.count() === 0, "the PWTest row has been decided: the price is fixed");
    await edit.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("USD 1,200");
    // Answered by the dialog itself: no request is sent, so nothing is changed in production.
    await dialog.getByLabel("New price").fill("1500");
    await dialog.getByRole("button", { name: "Save price" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/Give a reason/);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(payments).toContainText("USD 1,200");
  });

  test("the activity history shows who decided and when once a decision exists", async ({ page }) => {
    await page.goto("/approvals");
    await page.getByRole("tab", { name: /^Approved/ }).click();
    const first = page.getByRole("row").filter({ has: page.getByRole("button", { name: /^Actions for / }) }).first();
    test.skip(await first.count() === 0, "no approved registration to look at yet");
    await openRowMenu(first, "View details");
    await expect(page.getByRole("heading", { name: "Activity history" })).toBeVisible();
    // Who decided and when; "Payment verified by approver" follows it on approvals made after plan 0039 (older ones carry no tick).
    await expect(page.locator(".decision-item .decision-meta").first()).toContainText(" · ", { timeout: 20_000 });
  });
});
