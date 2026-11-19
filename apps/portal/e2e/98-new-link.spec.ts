import { test, expect } from "@playwright/test";

// Plan 0109 (issue #152), Gap 3: "Send me a new link" on /login and on an expired /accept-invite link. Signed out; the address is a made-up @example.test one, so nothing is emailed.
test.describe("send me a new link", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const answer = "If that login exists, a new link is on its way.";

  test("/login: Send me a new link opens an email field and answers below the button", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: "Send me a new link" }).click();
    const form = page.getByRole("form", { name: "Send me a new link" });
    await form.getByLabel("Email for a new link").fill("pwtest-nobody@example.test");
    await form.getByRole("button", { name: "Send me a new link" }).click();
    await expect(form.getByText(answer)).toBeVisible();
    const button = await form.getByRole("button", { name: "Send me a new link" }).boundingBox(), alert = await form.getByText(answer).boundingBox();
    expect(alert!.y).toBeGreaterThan(button!.y);
  });

  test("an expired /accept-invite link answers Invalid or expired link and offers a new link", async ({ page }) => {
    await page.goto(`/accept-invite?token=${"0".repeat(64)}`);
    await page.getByLabel("New password").fill("pwtest-password-1");
    await page.getByLabel("Confirm password").fill("pwtest-password-1");
    await page.getByRole("button", { name: "Set password and accept invitation" }).click();
    await expect(page.getByText("Invalid or expired link", { exact: true })).toBeVisible();
    const form = page.getByRole("form", { name: "Send me a new link" });
    await form.getByLabel("Email for a new link").fill("pwtest-nobody@example.test");
    await form.getByRole("button", { name: "Send me a new link" }).click();
    await expect(form.getByText(answer)).toBeVisible();
  });
});
