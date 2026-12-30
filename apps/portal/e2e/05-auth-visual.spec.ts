import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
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

  /** The font families the browser drew the text of `selector` in. A face that is "loaded" may not be drawn: `font-display: optional` keeps the fallback for the visit. */
  async function drawnFonts(page: Page, selector: string) {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send("DOM.enable");
      await cdp.send("CSS.enable");
      const { root } = await cdp.send("DOM.getDocument");
      const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
      return fonts.map(font => font.familyName);
    } finally { await cdp.detach(); }
  }

  /** Opens `path` twice, so the second load has Geist in the browser cache and draws it (#735: the auth shell's Geist is `font-display: optional`), and proves it did. */
  async function gotoInGeist(page: Page, path: string, waitUntil: "load" | "networkidle") {
    await page.goto(path, { waitUntil });
    await page.reload({ waitUntil });
    expect(await drawnFonts(page, ".auth-card__title"), `${path}: the title's font`).toEqual(["Geist"]);
  }

  /** Opens `path` at `width` in Geist, waits for the page to be hydrated (a submit before that would post the form) and for the fonts. */
  async function open(page: Page, path: string, width: (typeof WIDTHS)[number], { photo = false }: { photo?: boolean } = {}) {
    await page.setViewportSize({ width, height: HEIGHT[width] });
    await gotoInGeist(page, path, "networkidle");
    await page.waitForFunction(() => { const form = document.querySelector("form"); return !!form && Object.keys(form).some(key => key.startsWith("__reactProps")); });
    if (!photo) await page.addStyleTag({ content: ".auth-shell__media img{visibility:hidden}" });
    await page.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].filter(image => image.currentSrc).map(image => image.decode().catch(() => undefined))); });
  }
  const shot = (page: Page, name: string) => expect(page).toHaveScreenshot(`${name}.png`, { fullPage: true, mask: [page.locator(".auth-shell__footer span")], maskColor: "#0a0908", maxDiffPixels: 0 });
  const answer = (page: Page, pattern: string, status: number, body: unknown, headers?: Record<string, string>) => page.route(`**${pattern}`, route => route.fulfill(json(status, body, headers)));
  const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
  const noticeSeen = (page: Page, text: string | RegExp) => expect(page.locator("[role=alert], [role=status]").filter({ hasText: text })).toBeVisible();

  async function signInToChangePassword(page: Page, origin: string) {
    const signedIn = await page.request.post("/api/auth/sign-in/email", { data: { email: AUTH_VISUAL.changeEmail, password: AUTH_VISUAL.password }, headers: { origin } });
    expect(signedIn.ok()).toBe(true);
  }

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
      // A token no row holds: a reset link asks for no Privacy Policy tick (issue #791), an invite link opened here does.
      await open(page, `/reset-password?token=${"0".repeat(64)}`, width);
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
      await page.getByRole("checkbox", { name: /^I am the player\u2019s parent or guardian/ }).check();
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
      await signInToChangePassword(page, baseURL!);
      await open(page, "/change-password", width);
      await expect(page.getByRole("heading", { name: "Set your password" })).toBeVisible();
      await shot(page, `change-${width}-idle`);
      await page.getByLabel("New password", { exact: true }).fill("long-enough-1");
      await page.getByLabel("Confirm new password").fill("long-enough-1");
      await answer(page, "/api/auth/change-password", 400, { error: "Choose a password different from the current one." });
      await press(page, "Save password");
      await noticeSeen(page, "Choose a password different from the current one.");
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

  // #660: was 381-391px, where the footer lost a line when Geist arrived and the card above it moved 12px (CLS 0.05 on a 390px phone). A first visit may keep the
  // fallback face and the next one has Geist (#735), so the footer has one height in both: with the fonts blocked, and with Geist drawn.
  test("the footer keeps its place and height when Geist arrives", async ({ browser, baseURL }) => {
    const layout = async (blockFonts: boolean) => {
      const context = await browser.newContext({ baseURL, storageState: { cookies: [], origins: [] } });
      if (blockFonts) await context.route(/\.woff2(\?|$)/, route => route.abort());
      const page = await context.newPage();
      const boxes: Record<string, string> = {};
      for (const path of ["/login", "/reset-password", "/accept-invite?token=x", "/launch"]) {
        if (blockFonts) await page.goto(path, { waitUntil: "load" });
        else await gotoInGeist(page, path, "load");
        const drawn = await drawnFonts(page, ".auth-shell__footer span");
        if (blockFonts) expect(drawn, `${path}: fonts blocked`).not.toContain("Geist");
        else expect(drawn, `${path}: Geist loaded`).toEqual(["Geist"]);
        for (const width of [320, 360, 375, 381, 385, 390, 391, 393, 412, 430, 479, 480, 768, 1000, 1280]) {
          await page.setViewportSize({ width, height: 844 });
          boxes[`${path} @${width}`] = await page.evaluate(() => {
            const box = document.querySelector(".auth-shell__footer")!.getBoundingClientRect();
            return `top ${Math.round(box.top)} height ${Math.round(box.height)}`;
          });
        }
      }
      await context.close();
      return boxes;
    };
    expect(await layout(true)).toEqual(await layout(false));
  });

  // The portal's own file: `next dev` also serves a geist-latin.woff2 for its overlay, from another path.
  const GEIST_LATIN = /\/_next\/static\/.*geist-latin[^/]*\.woff2(\?|$)/;

  /** Loads `path` with Geist held back until the card has been on screen for 500 ms: the card's box and whether its title is drawn in Geist, before and after Geist arrives. */
  async function lateGeist(page: Page, path: string) {
    const card = async () => ({
      ...await page.evaluate(() => { const { top, height } = document.querySelector(".auth-card")!.getBoundingClientRect(); return { top, height }; }),
      geist: (await drawnFonts(page, ".auth-card__title")).includes("Geist"),
    });
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    await page.route(GEIST_LATIN, async route => { await held; await route.continue(); });
    const arrived = page.waitForResponse(GEIST_LATIN);
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0 && document.querySelector(".auth-card__title"));
    await page.waitForTimeout(500);
    const before = await card();
    release();
    await (await arrived).finished();
    await page.evaluate(async () => { await document.fonts.ready; await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
    const after = await card();
    // Playwright turns the browser cache off while a route is set.
    await page.unroute(GEIST_LATIN);
    return { before, after };
  }

  // #735: some card titles take one more line in the fallback face than in Geist, so a late Geist re-wrapped them and the centred card moved. Each visit starts
  // with an empty cache, and Geist is held back until the card has been on screen for 500 ms. The reload then has Geist in the cache.
  test("the card stays put when Geist arrives", async ({ browser, baseURL }) => {
    test.setTimeout(180_000);
    const paths = ["/login", "/reset-password", `/reset-password?token=${AUTH_VISUAL.inviteToken}`, `/accept-invite?token=${"0".repeat(64)}`, "/launch"];
    const before: Record<string, unknown> = {}, after: Record<string, unknown> = {}, reloaded: Record<string, unknown> = {};
    for (const path of paths) for (const width of [320, 360, 375, 1002]) {
      const at = `${path} @${width}`;
      const context = await browser.newContext({ baseURL, viewport: { width, height: 844 }, storageState: { cookies: [], origins: [] } });
      const page = await context.newPage();
      ({ before: before[at], after: after[at] } = await lateGeist(page, path));
      expect(before[at], `${at}: before Geist arrives`).toMatchObject({ geist: false });
      await page.reload({ waitUntil: "load" });
      reloaded[at] = await drawnFonts(page, ".auth-card__title");
      await context.close();
    }
    expect(after).toEqual(before);
    expect(reloaded).toEqual(Object.fromEntries(Object.keys(before).map(at => [at, ["Geist"]])));
  });

  // The one screen of the shell behind a session: it keeps the portal's own Geist (`font-display: swap`).
  test("/change-password is signed in, so its title changes to Geist when Geist arrives", async ({ page, baseURL }) => {
    await signInToChangePassword(page, baseURL!);
    const { before, after } = await lateGeist(page, "/change-password");
    expect([before.geist, after.geist]).toEqual([false, true]);
  });

  test("a first visit asks for the Geist latin file once, and it is the file the preload names", async ({ page }) => {
    const asked: string[] = [];
    page.on("request", request => { if (GEIST_LATIN.test(request.url())) asked.push(request.url()); });
    await page.goto("/login", { waitUntil: "networkidle" });
    // React adds the same preload tag a second time when it hydrates.
    const preloads = await page.locator('link[rel="preload"][as="font"]').evaluateAll(links => links.map(link => (link as HTMLLinkElement).href));
    expect(asked).toHaveLength(1);
    expect([...new Set(preloads)]).toEqual(asked);
  });
});
