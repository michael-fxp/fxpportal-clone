import { test, expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { actorRole, statePath } from "./support/accounts";
import { needs } from "./support/page";
import { testPlayer } from "./support/identity";

/**
 * Payments on the Closer > Player Detail page (plan 0037): the Payments card, the payment history table, the Add payment button and dialog, and who may do what.
 * Built with the feature, not yet run in production: every test is skipped (reported as fixme) until migration 0013 and the page are deployed, then run with
 * E2E_PAYMENTS=1. The selectors follow the built page (card "Payments", button "Add payment", the summary labels, the table headers, the dialog labels Amount,
 * Date paid, Method and "Receipt or reference note", the button "Save payment") and may still need a small adjustment on the first run.
 *
 * It looks at the PWTest submission written by 40-submit.spec.ts in the same run, or at an existing one when E2E_RUN_ID names its run id. Production rules of plan 0035
 * apply: it never clicks Verify, Approve, Reverse or Save price (plan 0049: Edit price only opens its dialog and cancels it); the only write is one reported (unverified) payment of USD 100 from the closer; the cleanup script removes it
 * (once it also deletes the PWTest rows of `payments` and `payment_installments`, see the plan).
 */
test.describe.configure({ mode: "serial" });
test.fixme(process.env.E2E_PAYMENTS !== "1", "plan 0037 (payments) is not deployed yet; set E2E_PAYMENTS=1 once migration 0013 and the page are live");

const fullName = `${testPlayer.firstName} ${testPlayer.lastName}`;
const card = (page: Page): Locator => page.locator("section, article, div").filter({ has: page.getByRole("heading", { name: "Payments", exact: true }) }).last();
const summary = (page: Page, label: string): Locator => card(page).locator(`dt:has-text("${label}") + dd, [data-summary="${label}"]`).first();

async function openPlayer(page: Page) {
  await page.goto("/closers/players");
  await page.getByPlaceholder("Search name, email or program").fill(testPlayer.lastName);
  await page.getByRole("link", { name: fullName, exact: true }).click();
  await expect(page).toHaveURL(/\/closers\/[A-Za-z0-9-]+$/);
  await expect(page.getByRole("heading", { name: "Payments", exact: true })).toBeVisible({ timeout: 20_000 });
}
/** A field in the dialog that is a plain input or a select. */
async function setField(field: Locator, value: string) {
  if ((await field.evaluate(element => element.tagName)) === "SELECT") await field.selectOption({ label: value });
  else await field.fill(value);
}

test.describe("as the registering account (closer, or the admin when the closer login is not usable)", () => {
  test.use({ storageState: statePath("actor") });

  test("the Payments card shows the summary, and the form's amount counts as verified (plan 0079)", async ({ page }) => {
    await openPlayer(page);
    for (const label of ["Total price", "Verified", "Provisional", "Remaining balance", "Payment status", "Next payment due"]) await expect(card(page).getByText(label, { exact: true }).first(), label).toBeVisible();
    await expect(summary(page, "Total price")).toContainText("USD 1,200");
    await expect(summary(page, "Verified")).toContainText("USD 500");
    await expect(summary(page, "Provisional")).toContainText("USD 0");
    await expect(summary(page, "Remaining balance")).toContainText("USD 700"); // verified payments only
    await expect(summary(page, "Payment status")).toContainText("Partially Paid");
  });

  test("the payment history table has its columns, the form's amount as a Verified row and a totals row", async ({ page }) => {
    await openPlayer(page);
    // The table styles its headers in capitals, which innerText reports, so compare without case.
    const headers = (await card(page).getByRole("columnheader").allInnerTexts()).map(text => text.trim().toLowerCase());
    for (const header of ["Date paid", "Entry", "Amount", "Method", "Note", "Status", "Entered by", "Actions"]) expect(headers, header).toContain(header.toLowerCase());
    const row = card(page).getByRole("row").filter({ hasText: "USD 500" }).first();
    await expect(row).toContainText("Payment");
    await expect(row).toContainText("Verified");
    await expect(row.getByRole("button", { name: "Verify" })).toHaveCount(0);
    // The totals sit in the table footer: one row each for Reported, Verified and Remaining.
    for (const total of ["Reported", "Verified", "Remaining"]) await expect(card(page).getByRole("row").filter({ has: page.getByRole("rowheader", { name: total, exact: true }) })).toHaveCount(1);
  });

  test("Add payment is offered while the verified amount is not the price; its dialog opens, validates and closes", async ({ page }) => {
    await openPlayer(page);
    const add = page.getByRole("button", { name: "Add payment" });
    await expect(add).toBeVisible();
    await add.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    for (const label of ["Amount", "Date paid", "Method"]) await expect(dialog.getByLabel(label).first(), label).toBeVisible();
    const note = dialog.getByLabel("Receipt or reference note"); // plan 0047: one bordered textarea with a counter below it, not a box in a box
    await expect(note.locator("xpath=..")).not.toHaveClass(/(^|\s)field(\s|$)/);
    await expect(note.locator("xpath=following-sibling::*[1]")).toHaveText(/^0\/\d+$/);
    await dialog.getByLabel("Amount").fill("9999");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(dialog.getByText(/exceed|more than|too much|at most|maximum/i).first()).toBeVisible(); // above price minus reported: refused, nothing written
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
  });

  test("the account adds a USD 100 payment and it stays unverified", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "mobile", "writes: desktop only");
    await openPlayer(page);
    await page.getByRole("button", { name: "Add payment" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Amount").fill("100.00");
    await setField(dialog.getByLabel("Method"), "Wise");
    await dialog.getByLabel("Receipt or reference note").fill("PWTest payment");
    await dialog.getByRole("button", { name: "Save payment" }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(card(page).getByRole("row").filter({ hasText: "USD 100" }).first()).toContainText("Provisional");
    await expect(summary(page, "Provisional")).toContainText("USD 100");
    await expect(summary(page, "Verified")).toContainText("USD 500");
    await expect(summary(page, "Payment status")).toContainText("Partially Paid");
  });

  test("a closer cannot verify, approve or reverse a verified payment", async ({ page }) => {
    test.skip(actorRole() !== "closer", "the registering account is the admin: verification is theirs");
    await openPlayer(page);
    await expect(card(page).getByRole("button", { name: /^(Verify|Approve)/ })).toHaveCount(0);
    // The server refuses it too, not only the page: a verify call from the page is answered 403 (a bogus entry id, so nothing could be verified anyway).
    const status = await page.evaluate(async () => (await fetch(`${location.pathname.replace("/closers/", "/api/closers/players/")}/payments/00000000-0000-0000-0000-000000000000/verify`, { method: "POST" })).status);
    expect(status, "a closer is refused before the entry is looked up").toBe(403);
  });
});

test.describe("Edit price (plan 0049), as the registering account", () => {
  test.use({ storageState: statePath("actor") });

  test("a closer is not offered Edit price, and the server refuses the call before looking at it", async ({ page }) => {
    test.skip(actorRole() !== "closer", "the registering account is the admin: Edit price is theirs");
    await openPlayer(page);
    await expect(card(page).getByRole("button", { name: "Edit price" })).toHaveCount(0);
    // A closer is refused before the id or the body is looked up, so this call can change nothing even in production.
    const status = await page.evaluate(async () => (await fetch(`${location.pathname.replace("/closers/", "/api/closers/players/")}/payments/price`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ amount: "1", reason: "closer attempt" }) })).status);
    expect(status).toBe(403);
  });
});

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the payment routes refuse without a session", async ({ request }) => {
    expect((await request.get("/api/closers/players/x/payments")).status()).toBe(401);
  });
});

test.describe("as the admin (read only)", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  test("the admin sees the same history with Reverse and no Verify on the form's amount, and does not use them", async ({ page }) => {
    await openPlayer(page);
    const row = card(page).getByRole("row").filter({ hasText: "USD 500" }).first();
    await expect(row.getByRole("button", { name: "Verify" })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Reverse" })).toBeVisible();
    // Plan 0035: nothing here ever clicks Verify, Approve or Reverse in production.
  });

  test("Edit price opens for the admin on a pending row, asks for a price and a reason, and is cancelled (never saved)", async ({ page }) => {
    await openPlayer(page);
    await expect(summary(page, "Total price")).toContainText("USD", { timeout: 20_000 });
    const edit = card(page).getByRole("button", { name: "Edit price" });
    test.skip(await edit.count() === 0, "the PWTest row has been decided: the price is fixed");
    await edit.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("USD 1,200");
    const reason = dialog.getByLabel("Reason");
    await expect(reason.locator("xpath=following-sibling::*[1]")).toHaveText(/^0\/\d+$/); // plan 0047: the bare textarea with its counter
    // Every check below is answered by the dialog itself: no request is sent, so nothing is changed in production.
    await dialog.getByRole("button", { name: "Save price" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/number above zero/);
    await dialog.getByLabel("New price").fill("1200");
    await dialog.getByRole("button", { name: "Save price" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/already/);
    await dialog.getByLabel("New price").fill("1500");
    await dialog.getByRole("button", { name: "Save price" }).click();
    await expect(dialog.getByRole("alert")).toContainText(/Give a reason/);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();
    await expect(summary(page, "Total price")).toContainText("USD 1,200");
  });

  test("the payments API answers the admin with the summary and the entries", async ({ page }) => {
    await openPlayer(page);
    const body = await page.evaluate(async () => { const response = await fetch(`${location.pathname.replace("/closers/", "/api/closers/players/")}/payments`); return { status: response.status, json: await response.json() as Record<string, unknown> }; });
    expect(body.status).toBe(200);
    expect(Object.keys(body.json).join(",")).toMatch(/summary|entries|history/);
  });
});
