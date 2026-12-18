import { test, expect } from "@playwright/test";

// Plan 0109 (issue #152), Gap 3: "Send me a new link" on /login (the Email field of the sign-in form) and on an expired /accept-invite link. Signed out; the address is a made-up @example.test one, so nothing is emailed.
test.describe("send me a new link", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  const answer = "If that login exists, a new link is on its way.";

  test("/login: Send me a new link posts the Email field and answers directly below the button; an empty field is an error on Email", async ({ page }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Send me a new link" }).click();
    await expect(page.getByText("Enter your email first.")).toBeVisible();
    await page.getByLabel("Email address").fill("pwtest-nobody@example.test");
    await page.getByRole("button", { name: "Send me a new link" }).click();
    const notice = page.getByRole("status").filter({ hasText: answer });
    await expect(notice).toBeVisible();
    const button = await page.getByRole("button", { name: "Send me a new link" }).boundingBox(), box = await notice.boundingBox();
    expect(box!.y).toBeGreaterThan(button!.y);
  });

  test("an expired /accept-invite link answers Invalid or expired link on load, with no password form, and offers a new link", async ({ page }) => {
    await page.goto(`/accept-invite?token=${"0".repeat(64)}`);
    await expect(page.getByLabel("New password")).toHaveCount(0);
    await expect(page.getByText("Invalid or expired link", { exact: true })).toBeVisible();
    const form = page.getByRole("form", { name: "Send me a new link" });
    await form.getByLabel("Email for a new link").fill("pwtest-nobody@example.test");
    await form.getByRole("button", { name: "Send me a new link" }).click();
    await expect(form.getByText(answer)).toBeVisible();
  });
});
