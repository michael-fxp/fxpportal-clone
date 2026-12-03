import { copyFileSync, mkdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { test as setup, expect } from "@playwright/test";
import { AUTH_DIR, credentials, has, loopback, ready, statePath } from "./support/accounts";
import type { Role } from "./support/accounts";

/**
 * Signs in once per role and keeps the session in e2e/.auth (git-ignored). A role is only kept when the account really has it: the header's account menu
 * names the role, so a "closer" login that turns out to be an admin is reported and not used. The form specs run as the closer when it is usable and as
 * the admin otherwise (the admin can use the form too); the closer-only specs skip.
 */
mkdirSync(AUTH_DIR, { recursive: true });
for (const file of ["actor.json", "actor.role"]) rmSync(resolve(AUTH_DIR, file), { force: true });

// The portal allows 10 sign-in attempts per email in 15 minutes, so a session younger than 20 minutes is reused (E2E_FRESH_LOGIN=1 forces a new sign-in).
const fresh = (role: Role) => !process.env.E2E_FRESH_LOGIN && ready(role) && Date.now() - statSync(statePath(role)).mtimeMs < 20 * 60_000;

for (const role of ["admin", "closer"] as Role[]) {
  setup(`sign in as ${role}`, async ({ page }, testInfo) => {
    setup.skip(!has(role), `no ${role} credentials in the root .env`);
    const { email, password } = credentials[role];
    if (role === "closer" && email!.toLowerCase() === credentials.admin.email?.toLowerCase()) {
      rmSync(statePath("closer"), { force: true });
      testInfo.annotations.push({ type: "warning", description: "The closer details in the root .env are the admin's: no closer session, so the closer-only specs skip." });
      return;
    }
    if (fresh(role)) return;
    await page.goto("/login");
    await page.getByLabel("Email address").fill(email!);
    await page.locator('input[name="password"]').fill(password!);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
    // A closer on the default password is sent to the password change instead of the dashboard: stop there with a clear message.
    expect(new URL(page.url()).pathname, `${role} must change the default password first`).not.toMatch(/password/);
    const menu = (await page.getByRole("button", { name: /account menu$/ }).first().getAttribute("aria-label")) ?? "";
    if (!new RegExp(`\\s${role}, account menu$`, "i").test(menu)) {
      testInfo.annotations.push({ type: "warning", description: `The ${role} details in the root .env sign in as a different role, so the ${role} session is not used and the ${role}-only specs skip.` });
      return;
    }
    await page.context().storageState({ path: statePath(role) });
  });
}

/**
 * Issue #139, loopback only: the seeded local editor (staff with the Highlight Editors hub) and the local player past the payment gate. Each sign-in checks the page it needs
 * opens (the editing board; the Home wizard's rendered Video step) before it saves the session. Never run against a deployed portal.
 */
const localSignIn = async (page: import("@playwright/test").Page, role: "editor" | "player" | "partner") => {
  const { email, password } = credentials[role];
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email!);
  await page.locator('input[name="password"]').fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
};
setup("sign in as the local editor (issue #139)", async ({ page }) => {
  setup.skip(!loopback(), "local only");
  expect(has("editor"), "FUTXPERFORM_EDITOR_EMAIL and FUTXPERFORM_EDITOR_PASSWORD (a seeded local editor) are needed for the editor cases").toBe(true);
  if (fresh("editor")) return;
  await localSignIn(page, "editor");
  await page.goto("/video/editing");
  await expect(page.getByRole("region", { name: "Editing", exact: true }).and(page.locator(".ds-kanban__board"))).toBeVisible();
  await page.context().storageState({ path: statePath("editor") });
});
setup("sign in as the local player (issue #139)", async ({ page }) => {
  setup.skip(!loopback() || !has("player"), "local only, with FUTXPERFORM_PLAYER_EMAIL and FUTXPERFORM_PLAYER_PASSWORD (`pnpm video:player`)");
  if (fresh("player")) return;
  await localSignIn(page, "player");
  await page.goto("/player/home?step=video");
  await expect(page).toHaveURL(/step=video/);
  await expect(page.locator(".video-player-card, .video-section").first()).toBeVisible();
  await page.context().storageState({ path: statePath("player") });
});

setup("sign in as the local partner (issue #398)", async ({ page }) => {
  setup.skip(!loopback() || !has("partner"), "local only, with FUTXPERFORM_PARTNER_EMAIL and FUTXPERFORM_PARTNER_PASSWORD (a seeded active partner login)");
  if (fresh("partner")) return;
  await localSignIn(page, "partner");
  await expect(page).toHaveURL(/\/partner$/);
  await page.context().storageState({ path: statePath("partner") });
});

setup("choose who fills in the form", async () => {
  const actor: Role = ready("closer") ? "closer" : "admin";
  expect(ready(actor), `no usable ${actor} session`).toBe(true);
  copyFileSync(statePath(actor), statePath("actor"));
  writeFileSync(resolve(AUTH_DIR, "actor.role"), actor);
});
