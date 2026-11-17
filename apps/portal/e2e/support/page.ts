import { expect } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import { ready } from "./accounts";
import type { Role } from "./accounts";

/** The design-system Dropdown for a form field: its trigger is the combobox next to the hidden native select with that name. */
export const dropdown = (page: Page, name: string): Locator => page.locator(`.fxp-dropdown:has(select[name="${name}"]) [role="combobox"]`);

/** Opens a Dropdown and picks an option by its visible text. */
export async function choose(page: Page, name: string, option: string | RegExp) {
  await dropdown(page, name).click();
  await page.getByRole("option", { name: option }).first().click();
}

export const field = (page: Page, name: string): Locator => page.locator(`input[name="${name}"]`);
export const form = (page: Page): Locator => page.getByRole("form", { name: "Player Onboarding" });

/** Opens the onboarding form by its address: the test user is an admin, and the admin sidebar has no Closers group (closers reach it from Onboard Player in theirs). */
export async function openOnboarding(page: Page) {
  await page.goto("/onboarding");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(form(page)).toBeVisible();
}

/** Skips a spec that needs a role that is not usable (its details are missing or sign in as another role). Call in beforeEach with no fixtures. */
export function needs(role: Role, testInfo: { skip: (condition: boolean, reason: string) => void }) {
  testInfo.skip(!ready(role), `no usable ${role} session (see the warning of the setup step)`);
}


/** The "···" button of a table row's Action menu (labelled "Actions for <player>"). */
export const rowMenuTrigger = (row: Locator): Locator => row.getByRole("button", { name: /^Actions for / });

/** Opens a table row's Action menu and chooses the item with that name (the menu is rendered inside the row). */
export async function openRowMenu(row: Locator, item: string | RegExp) {
  await rowMenuTrigger(row).click();
  await row.getByRole("menuitem", { name: item }).click();
}

/**
 * Plan 0106: verifies the player email on the form. A local run answers the code in the send response (no mail), so the test reads it there. Against staging or production the code
 * goes by email and cannot be read here: the call fails with a clear message, so run these specs on a local server (FUTXPERFORM_PORTAL_URL=http://localhost:3000).
 */
export async function verifyPlayerEmail(page: Page, options: { wrongFirst?: boolean } = {}) {
  const send = async () => {
    const sent = page.waitForResponse(response => response.url().endsWith("/api/onboarding/email-code") && response.request().method() === "POST");
    await form(page).getByRole("button", { name: /^(Send code|Resend code)$/ }).click({ timeout: 70_000 });
    return sent;
  };
  let response = await send();
  // One code a minute per email: a spec that sends again for the same email waits for the countdown, then sends once more.
  if (response.status() === 429) response = await send();
  const data = await response.json() as { code?: string };
  if (!data.code) throw new Error("No code in the response: email verification needs a local run for e2e (plan 0106).");
  const input = field(page, "emailCode");
  if (options.wrongFirst) {
    await input.fill(data.code === "000000" ? "111111" : "000000");
    await form(page).getByRole("button", { name: "Verify" }).click();
    await expect(form(page).getByText(/That code is not correct\. 4 tries left\./)).toBeVisible();
  }
  await input.fill(data.code);
  await form(page).getByRole("button", { name: "Verify" }).click();
  await expect(form(page).getByText("Email verified", { exact: true })).toBeVisible();
}
