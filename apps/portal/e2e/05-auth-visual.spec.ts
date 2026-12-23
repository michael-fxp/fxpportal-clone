import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";
import { AUTH_VISUAL } from "./support/auth-visual";

/*
 * The signed-out screens as pictures: every screen of the auth shell, idle and in its error states, at a phone (390) and a desk (1280), 2x, dark. The baselines are in
 * 05-auth-visual.spec.ts-snapshots (linux). Run against the local server the verify skill starts (the spec skips itself on any other host, and seeds the local D1 first):
 *
 *   FUTXPERFORM_PORTAL_URL=http://localhost:3100 pnpm e2e:auth-visual            (add --update-snapshots to accept a change)
 *
 * The network is stubbed with page.route for every state, so nothing is sent and no limit is hit. The photo is hidden in every picture but the two sign-in idle ones (it never changes;
 * its box stays, so the layout still shows). The year in the footer is masked.
 */
const WIDTHS = [390, 1280] as const;
const HEIGHT = { 390: 844, 1280: 800 } as const;
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => ({ status, contentType: "application/json", body: JSON.stringify(body), headers });

const local = /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(process.env.FUTXPERFORM_PORTAL_URL ?? "http://localhost:3100");

test.describe("signed-out screens", () => {
  test.skip(!local, "needs the local server: this spec seeds the local D1");
  test.use({ storageState: { cookies: [], origins: [] } });
  test.beforeAll(() => { execFileSync("pnpm", ["verify:auth-seed"], { stdio: ["ignore", "ignore", "inherit"], timeout: 120_000 }); });

  /** Opens `path` at `width`, waits for the page to be hydrated (a submit before that would post the form) and for the fonts. */
  async function open(page: Page, path: string, width: (typeof WIDTHS)[number], { photo = false }: { photo?: boolean } = {}) {
    await page.setViewportSize({ width, height: HEIGHT[width] });
    await page.goto(path, { waitUntil: "networkidle" });
    await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    if (!photo) await page.addStyleTag({ content: ".auth-shell__media img{visibility:hidden}" });
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].filter(image => image.currentSrc).map(image => image.decode().catch(() => undefined))); });
  }
  const shot = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask: [page.locator(".auth-shell__footer span")], maskColor: "#0a0908", maxDiffPixels: 0 });
  const answer = (page: Page, pattern: string, status: number, body: unknown, headers?: Record<string, string>) => page.route(`**${pattern}`, route => route.fulfill(json(status, body, headers)));
  const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
  const noticeSeen = (page: Page, text: string | RegExp) => expect(page.locator("[role=alert], [role=status]").filter({ hasText: text })).toBeVisible();

  for (const width of WIDTHS) {
    test(`sign in at ${width}`, async ({ page, context }) => {
      await open(page, "/login", width, { photo: true });
      await shot(page, `login-${width}-idle`);
      await page.addStyleTag({ content: ".auth-shell__media img{visibility:hidden}" });
      await press(page, "Sign in");
      await expect(page.getByText("Enter your email.")).toBeVisible();
      await shot(page, `login-${width}-field-error`);
      await page.getByLabel("Email address").fill("player@example.test");
      await page.getByLabel("Password", { exact: true }).fill("not-the-password");
      await answer(page, "/api/auth/sign-in/email", 401, { message: "Invalid email or password" });
      await press(page, "Sign in");
      await noticeSeen(page, "Check your email and password and try again.");
      await shot(page, `login-${width}-server-error`);
      await page.unroute("**/api/auth/sign-in/email");
      await answer(page, "/api/auth/sign-in/email", 429, { error: "Too many attempts. Try again later." }, { "retry-after": "900" });
      await press(page, "Sign in");
      await noticeSeen(page, "Try again in 15 minutes.");
      await shot(page, `login-${width}-rate-limited`);
      await context.setOffline(true);
      await press(page, "Sign in");
      await noticeSeen(page, "You are offline.");
      await shot(page, `login-${width}-offline`);
      await context.setOffline(false);
      await answer(page, "/api/auth/new-link", 200, { status: true });
      await press(page, "Send me a new link");
      await noticeSeen(page, "If that login exists, a new link is on its way.");
      await shot(page, `login-${width}-link-sent`);
    });

    test(`forgot password at ${width}`, async ({ page }) => {
      await open(page, "/reset-password", width);
      await shot(page, `forgot-${width}-idle`);
      await page.getByLabel("Email address").fill("player@example.test");
      await answer(page, "/api/auth/request-password-reset", 500, { error: "boom" });
      await press(page, "Send reset link");
      await noticeSeen(page, "We couldn’t send the link. Try again.");
      await shot(page, `forgot-${width}-server-error`);
      await page.unroute("**/api/auth/request-password-reset");
      await answer(page, "/api/auth/request-password-reset", 200, { status: true });
      await press(page, "Send reset link");
      await noticeSeen(page, "If that login exists, a reset link has been sent.");
      await shot(page, `forgot-${width}-link-sent`);
    });

    test(`set new password at ${width}`, async ({ page }) => {
      await open(page, `/reset-password?token=${AUTH_VISUAL.inviteToken}`, width);
      await shot(page, `reset-${width}-idle`);
      await page.getByLabel("New password", { exact: true }).fill("long-enough-1");
      await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-2");
      await press(page, "Set new password");
      await expect(page.getByText("The passwords do not match.")).toBeVisible();
      await shot(page, `reset-${width}-field-error`);
      await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-1");
      await answer(page, "/api/auth/reset-password", 400, { error: "bad token" });
      await press(page, "Set new password");
      await noticeSeen(page, "Use a current link and try again.");
      await shot(page, `reset-${width}-server-error`);
    });

    test(`set your password (invitation) at ${width}`, async ({ page }) => {
      await open(page, `/accept-invite?token=${AUTH_VISUAL.inviteToken}`, width);
      await expect(page.getByRole("heading", { name: "Marcus, welcome to FUTXPERFORM" })).toBeVisible();
      await shot(page, `invite-${width}-idle`);
      await page.getByLabel("New password", { exact: true }).fill("long-enough-1");
      await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-1");
      await answer(page, "/api/auth/reset-password", 400, { error: "used" });
      await press(page, "Set password");
      await noticeSeen(page, "This link is invalid, expired or already used.");
      await shot(page, `invite-${width}-link-expired`);
    });

    test(`expired link at ${width}`, async ({ page }) => {
      await open(page, `/accept-invite?token=${"0".repeat(64)}`, width);
      await expect(page.getByRole("heading", { name: "Link expired" })).toBeVisible();
      await shot(page, `expired-${width}-idle`);
      await press(page, "Send me a new link");
      await expect(page.getByText("Enter your email first.")).toBeVisible();
      await shot(page, `expired-${width}-field-error`);
      await page.getByLabel("Email for a new link").fill("player@example.test");
      await answer(page, "/api/auth/new-link", 200, { status: true });
      await press(page, "Send me a new link");
      await noticeSeen(page, "If that login exists, a new link is on its way.");
      await shot(page, `expired-${width}-link-sent`);
    });

    test(`change password at ${width}`, async ({ page, baseURL }) => {
      const signedIn = await page.request.post("/api/auth/sign-in/email", { data: { email: AUTH_VISUAL.changeEmail, password: AUTH_VISUAL.password }, headers: { origin: baseURL! } });
      expect(signedIn.ok()).toBe(true);
      await open(page, "/change-password", width);
      await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
      await shot(page, `change-${width}-idle`);
      await page.getByLabel("New password", { exact: true }).fill("long-enough-1");
      await page.getByLabel("Confirm new password").fill("long-enough-1");
      await answer(page, "/api/auth/change-password", 400, { error: "Choose a password different from the default." });
      await press(page, "Save password");
      await noticeSeen(page, "Choose a password different from the default.");
      await shot(page, `change-${width}-server-error`);
    });

    test(`activate your account at ${width}`, async ({ page }) => {
      await open(page, "/launch", width);
      await expect(page.getByRole("heading", { name: "Activate your account" })).toBeVisible();
      await shot(page, `launch-email-${width}-idle`);
      await page.getByLabel("Email address").fill("player@example.test");
      await answer(page, "/api/launch/send-code", 500, { error: "We could not send a code. Try again." });
      await press(page, "Send code");
      await noticeSeen(page, "We could not send a code. Try again.");
      await shot(page, `launch-email-${width}-server-error`);
      await page.unroute("**/api/launch/send-code");
      // No cooldown, so the button's label does not count down in the picture.
      await answer(page, "/api/launch/send-code", 200, { message: "If your email is on our list, we sent a 6-digit code.", cooldownSeconds: 0 });
      await press(page, "Send code");
      await expect(page.getByRole("heading", { name: "Enter your code" })).toBeVisible();
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await shot(page, `launch-code-${width}-idle`);
      await answer(page, "/api/launch/verify-code", 400, { error: "That code is not right. 4 tries left." });
      await page.getByLabel("Digit 1 of 6").fill("123456");
      await noticeSeen(page, "That code is not right. 4 tries left.");
      // The form clears the boxes and moves focus back to the first one; the picture has its focus ring.
      await expect(page.getByLabel("Digit 1 of 6")).toBeFocused();
      await shot(page, `launch-code-${width}-wrong-code`);
      await page.unroute("**/api/launch/verify-code");
      await answer(page, "/api/launch/verify-code", 200, { ok: true });
      await page.getByLabel("Digit 1 of 6").fill("123456");
      await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
      await shot(page, `launch-password-${width}-idle`);
      await page.getByLabel("New password", { exact: true }).fill("long-enough-1");
      await page.getByLabel("Confirm password", { exact: true }).fill("long-enough-2");
      await press(page, "Set password & enter portal");
      await expect(page.getByText("The passwords do not match.")).toBeVisible();
      await shot(page, `launch-password-${width}-field-error`);
    });
  }

  /**
   * #660: the boxes of `selectors` on 4 signed-out screens at widths from 320 to 1280, with the fonts blocked (the fallback face) and with Geist loaded. Each context
   * first proves which face it drew, so a renamed font file cannot make the two runs the same.
   */
  async function boxesByFont(browser: Browser, baseURL: string | undefined, selectors: readonly string[]) {
    const layout = async (blockFonts: boolean) => {
      const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
      if (blockFonts) await context.route(/\.woff2(\?|$)/, route => route.abort());
      const page = await context.newPage();
      const boxes: Record<string, string> = {};
      for (const path of ["/login", "/reset-password", "/accept-invite?token=x", "/launch"]) {
        await page.goto(path, { waitUntil: "load" });
        const geist = await page.evaluate(async () => { await document.fonts.ready; return [...document.fonts].filter(face => face.family === "Geist").map(face => face.status); });
        expect(geist, `${path}: Geist ${blockFonts ? "blocked" : "loaded"}`).toContain(blockFonts ? "error" : "loaded");
        if (blockFonts) expect(geist, path).not.toContain("loaded");
        for (const width of [320, 360, 375, 381, 385, 390, 391, 393, 412, 430, 479, 480, 768, 1000, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          boxes[`${path} @${width}`] = await page.evaluate(list => list.map(selector => {
            const box = document.querySelector(selector)!.getBoundingClientRect();
            return `${selector} top ${Math.round(box.top)} height ${Math.round(box.height)}`;
          }).join(", "), selectors);
        }
      }
      await context.close();
      return boxes;
    };
    return { fallback: await layout(true), geist: await layout(false) };
  }

  // #660: was 381-391px, where the footer lost a line when Geist arrived and the card above it moved 12px (CLS 0.05 on a 390px phone).
  test("the footer keeps its place and height when Geist arrives", async ({ browser, baseURL }) => {
    const { fallback, geist } = await boxesByFont(browser, baseURL, [".auth-shell__footer"]);
    expect(fallback).toEqual(geist);
  });

  // #735: a card title takes one more line in the fallback face on some widths, so the centred card moves. The card stays put outside the bands #735 measured (on
  // macOS; linux fonts may move a band edge a pixel, so a width near an edge may or may not move). Once #735 is fixed nothing moves and the test must change with it.
  test("the card moves only inside the bands #735 lists", async ({ browser, baseURL }) => {
    const bands: Record<string, [number, number][]> = { "/launch": [[355, 386], [1000, 1004]], "/accept-invite?token=x": [[357, 368]], "/reset-password": [[320, 333]] };
    const { fallback, geist } = await boxesByFont(browser, baseURL, [".auth-card"]);
    const moved = Object.keys(geist).filter(at => fallback[at] !== geist[at]);
    const outside = moved.filter(at => { const [path, width] = at.split(" @"); return !(bands[path] ?? []).some(([from, to]) => +width >= from && +width <= to); });
    expect(outside).toEqual([]);
    expect(moved).toEqual(expect.arrayContaining(["/launch @360", "/launch @375"]));
  });
});
