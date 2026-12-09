import { expect, test } from "@playwright/test";

/*
 * Issue #478: /launch end to end, against a LOCAL portal only (it is skipped anywhere else). The local-only test hook LAUNCH_TEST_CODE fixes the emailed code; the server ignores
 * it outside a local run. Setup: `VERIFY_PASSWORD=... pnpm --filter @fxp/portal verify:launch-seed`, then start the portal with LAUNCH_TEST_CODE and MAIL_CAPTURE=text, then
 *   FUTXPERFORM_PORTAL_URL=http://127.0.0.1:3101 LAUNCH_TEST_CODE=... VERIFY_PASSWORD=... pnpm --filter @fxp/portal exec playwright test e2e/106-launch.spec.ts --project desktop --no-deps
 * Every address is a Resend test inbox label; nothing reaches a person.
 */
const base = process.env.FUTXPERFORM_PORTAL_URL ?? "";
const code = process.env.LAUNCH_TEST_CODE ?? "", adminPassword = process.env.VERIFY_PASSWORD ?? "";
const local = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(base.replace(/\/$/, ""));
const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");

test.describe("/launch (local only)", () => {
  test.skip(!local || !/^\d{6}$/.test(code) || adminPassword.length < 8, "local portal with LAUNCH_TEST_CODE and VERIFY_PASSWORD only");
  test.use({ storageState: { cookies: [], origins: [] } });

  test.beforeAll(async ({ playwright }) => {
    // The admin sets the launch mode to Everyone (Players › Import from GHL, #503), through the same API as the page.
    const api = await playwright.request.newContext({ baseURL: base, extraHTTPHeaders: { origin: base.replace(/\/$/, "") } });
    expect((await api.post("/api/auth/sign-in/email", { data: { email: "qa-launch-admin@example.test", password: adminPassword } })).status()).toBe(200);
    expect((await api.post("/api/players/import/launch", { data: { mode: "everyone" } })).status()).toBe(200);
    await api.dispose();
  });

  test("send code, a wrong code with tries left, the resend cooldown, the right code, set password, the live Home", async ({ page }) => {
    await page.goto("/launch");
    await page.getByLabel("Email address").fill("delivered+launch-active@resend.dev");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
    await expect(page.getByText("If your email is on our list, we sent a 6-digit code.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Send me a new code \(\d+s\)/ })).toBeDisabled();

    await page.getByLabel("Digit 1 of 6").fill(wrong);
    await expect(page.getByText("That code is not right. 4 tries left.")).toBeVisible();

    await page.getByLabel("Digit 1 of 6").fill(code);
    await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
    await page.getByLabel("New password").fill("launch-E2E-password-1");
    await page.getByLabel("Confirm password").fill("launch-E2E-password-1");
    await page.getByRole("button", { name: "Set password & enter portal" }).click();
    await page.waitForURL("**/player/home");
    await expect(page.getByText("Secure my spot")).toHaveCount(0);
  });

  test("an unknown email sees the same answer", async ({ page }) => {
    await page.goto("/launch");
    await page.getByLabel("Email address").fill("delivered+launch-nobody@resend.dev");
    await page.getByRole("button", { name: "Send code" }).click();
    await expect(page.getByText("If your email is on our list, we sent a 6-digit code.").first()).toBeVisible();
  });
});
