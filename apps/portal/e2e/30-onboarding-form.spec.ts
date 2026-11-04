import { test, expect } from "@playwright/test";
import { statePath } from "./support/accounts";
import { choose, dropdown, field, form, openOnboarding } from "./support/page";

test.use({ storageState: statePath("actor") });

test.describe("registration form (nothing is submitted here)", () => {
  test("empty submit shows an error on every required field and moves focus into the form", async ({ page }) => {
    await openOnboarding(page);
    await form(page).getByRole("button", { name: "Save registration" }).click();
    await expect(page).toHaveURL(/\/onboarding$/);
    const errors = page.locator(".field-error:not([hidden])");
    await expect.poll(() => errors.count()).toBeGreaterThanOrEqual(5);
    const text = (await errors.allInnerTexts()).join(" | ");
    for (const needle of [/first name/i, /last name/i, /program/i, /email/i, /whatsapp|phone/i]) expect(text, `errors: ${text}`).toMatch(needle);
    expect(text, "plan 0067: no payment method and no receipt to ask for").not.toMatch(/payment method|receipt/i);
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("form")))).toBe(true);
  });

  test("Player shows only the player's email; Guardian adds Parent Email and Parent Name", async ({ page }) => {
    await openOnboarding(page);
    await choose(page, "respondentRole", "Player");
    await expect(field(page, "playerEmail")).toBeVisible();
    await expect(field(page, "guardianEmail")).toHaveCount(0);
    await choose(page, "respondentRole", "Guardian");
    await expect(field(page, "guardianEmail")).toBeVisible();
    await expect(field(page, "parentName")).toBeVisible();
    await form(page).getByRole("button", { name: "Save registration" }).click();
    await expect(page.locator(".field-error:not([hidden])").filter({ hasText: /parent/i }).first()).toBeVisible();
    await choose(page, "respondentRole", "Player");
    await expect(field(page, "guardianEmail")).toHaveCount(0);
  });

  test("Program offers Single Window, Double Window and VSL", async ({ page }) => {
    await openOnboarding(page);
    await dropdown(page, "program").click();
    expect(await page.getByRole("option").allInnerTexts()).toEqual(["Single Window", "Double Window", "VSL"]);
    await page.keyboard.press("Escape");
  });

  test("plan 0067: the form has no Payment method (no field, no Open payment provider button) and no receipt upload; the payment plan stays", async ({ page }) => {
    await openOnboarding(page);
    await expect(form(page).getByText("Payment method")).toHaveCount(0);
    await expect(form(page).getByRole("button", { name: /Open payment provider/ })).toHaveCount(0);
    await expect(form(page).locator("#receipt, input[type=file]")).toHaveCount(0);
    await expect(form(page).getByText("Payment receipt")).toHaveCount(0);
    await expect(form(page).locator('[role="combobox"]', { hasText: /Full, Split or Custom/ })).toBeVisible();
  });

  test("Additional notes is one bordered textarea with the counter below it (no outer wrapper)", async ({ page }) => {
    await openOnboarding(page);
    const notes = form(page).locator('textarea[name="paymentNotes"]');
    await notes.scrollIntoViewIfNeeded();
    await expect(notes.locator("xpath=..")).not.toHaveClass(/(^|\s)field(\s|$)/); // not inside the .field box
    await expect(notes).toHaveCSS("border-top-width", "1px");
    await expect(notes.locator("xpath=following-sibling::*[1]")).toHaveText(/^0\/\d+$/);
    const box = await notes.boundingBox(), counter = await notes.locator("xpath=following-sibling::*[1]").boundingBox();
    expect(counter!.y, "the counter is below the box").toBeGreaterThanOrEqual(box!.y + box!.height);
    await form(page).locator("label", { hasText: /^Additional notes/ }).click();
    await expect(notes, "clicking the label focuses the textarea").toBeFocused();
  });
});
