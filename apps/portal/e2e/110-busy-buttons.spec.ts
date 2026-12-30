import { test, expect } from "@playwright/test";

// Issue #898: a button that sends turns off and holds the top bar while it works. This spec answers the sign-in request itself (page.route), so nothing reaches the server and it is safe on any host.
// The other buttons need players in set states: the verify skill drives them on the local server (.agent/skills/verify/walks/busy-buttons.mjs).
test.describe("Busy buttons (issue #898)", () => {
  test.use({ storageState: { cookies: [], origins: [] } });

  test("Sign in turns off, sends one request for three presses, holds the bar, and is usable with the focus on it after an error", async ({ page }) => {
    let sent = 0;
    await page.route("**/api/auth/sign-in/email", async route => {
      sent += 1;
      await new Promise(resolve => setTimeout(resolve, 1_200));
      await route.fulfill({ status: 500, contentType: "application/json", body: "{}" });
    });
    await page.goto("/login", { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    await page.getByLabel("Email address").fill("busy-buttons@example.test");
    await page.locator('input[name="password"]').fill("not-a-real-password");
    const button = page.getByRole("button", { name: /^(Sign in|Signing in…)$/ }), bar = page.locator(".ds-top-loader"), status = page.locator(".ds-top-loader-status");
    await expect(status).toHaveText("");
    await button.focus();
    await page.keyboard.press("Enter");
    // `force`: Playwright waits for a button with aria-disabled to turn on before it clicks, and that click would be a second send.
    await button.click({ force: true });
    await button.click({ force: true });
    await expect(button).toHaveAttribute("aria-disabled", "true");
    await expect(button).toHaveAttribute("aria-busy", "true");
    expect(await button.evaluate(node => (node as HTMLButtonElement).disabled)).toBe(false);
    await expect(button).toBeFocused();
    await expect(bar).toBeVisible();
    await expect(bar).toHaveAttribute("aria-hidden", "true");
    await expect(status).toHaveText("Working…");
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    await expect(button).toBeFocused();
    await expect(page.getByRole("alert").filter({ hasText: /\S/ }).first()).toBeVisible();
    await expect(bar).toHaveCount(0);
    await expect(status).toHaveText("");
    expect(sent).toBe(1);
  });
});
