import { expect, test } from "@playwright/test";
import type { Route } from "@playwright/test";

/*
 * Issue #138: the "Revision requests" list on the player's Home video step, in a real browser (DOM). Read only: the answer of GET /api/player/video is replaced
 * in the browser with a fixed video (two requests, clips on the second), so nothing is written and any player account works. Any other request goes through untouched.
 * Needs a player sign-in (FUTXPERFORM_PLAYER_EMAIL and FUTXPERFORM_PLAYER_PASSWORD); skipped otherwise. Run against a local portal with FUTXPERFORM_PORTAL_URL=http://localhost:3000.
 */
const email = process.env.FUTXPERFORM_PLAYER_EMAIL, password = process.env.FUTXPERFORM_PLAYER_PASSWORD;
const LONG_WORD = "Supercalifragilistic".repeat(8), LONG_TITLE = `A very long clip title that keeps going ${"and going ".repeat(10)}until it wraps`;
const CARD = {
  state: "video", cvUrl: "",
  video: {
    status: "player_review", onScreenLabel: "Header goal", clipNote: "Jersey 9", missingFilesNote: null, revisionsLeft: 1, photos: [], clips: [], finalUrl: "https://example.com/final.mp4",
    revisions: [
      { number: 1, requestedAt: "2026-11-17T23:30:00.000Z", note: `Trim the intro.\n<b>Not bold</b> ${LONG_WORD}`, clips: [], state: "returned" },
      { number: 2, requestedAt: "2026-11-18T08:00:00.000Z", note: "Add my late goal", clips: [{ title: "", url: "https://example.com/clip-a.mp4" }, { title: LONG_TITLE, url: "https://example.com/clip-b.mp4" }], state: "with_editor" },
    ],
  },
};

test.use({ storageState: { cookies: [], origins: [] } });
test.beforeEach(async ({ page }) => {
  test.skip(!email || !password, "no player sign-in in the environment");
  // A local dev server hydrates slowly: typing before React is ready loses the values.
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.getByLabel("Email address").fill(email!);
  await page.locator('input[name="password"]').fill(password!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await page.route(url => url.pathname === "/api/player/video", (route: Route) => (route.request().method() === "GET" ? route.fulfill({ json: CARD }) : route.fallback()));
  await page.goto("/player/home?step=video");
});

test("a plain list: every item shows its title, date, note and status; each item's body has Show more / Show less", async ({ page }) => {
  const section = page.getByRole("region", { name: "Revision requests" });
  await expect(section).toBeVisible();
  await expect(section.locator("[aria-expanded]").filter({ hasText: /Revision \d of 3/ })).toHaveCount(0);
  const items = section.locator(".video-revisions__item");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).getByRole("heading", { name: "Revision 1 of 3" })).toBeVisible();
  await expect(items.nth(0)).toContainText("November 17, 2026");
  await expect(items.nth(1)).toContainText("November 18, 2026");
  const first = items.nth(0);
  await expect(first).toContainText("Sent back to you");
  await expect(first.getByText("<b>Not bold</b>", { exact: false })).toBeVisible();
  await expect(first.locator("b")).toHaveCount(0);
  expect(await first.locator(".video-revisions__note").evaluate(node => [getComputedStyle(node).whiteSpace, (node as HTMLElement).innerText.includes("\n")])).toEqual(["pre-wrap", true]);
  await expect(items.nth(1).getByText("Add my late goal")).toBeVisible();
  // Every item's body (note, clips, status) is cut to 3 lines: the second (a note, two clips and the status) has Show more too.
  await expect(items.nth(1).getByRole("button", { name: "Show more" })).toBeVisible();
  // The first note (a long unbroken word) is longer than 4 lines at 390 px: Show more opens it, Show less closes it.
  await page.setViewportSize({ width: 390, height: 844 });
  const more = first.getByRole("button", { name: "Show more" });
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.click();
  const less = first.getByRole("button", { name: "Show less" });
  await expect(less).toHaveAttribute("aria-expanded", "true");
  await less.click();
  await expect(first.getByRole("button", { name: "Show more" })).toBeVisible();
});

test("clip links open in a new tab, a clip without a title reads Clip 1, and at 390 px nothing overflows", async ({ page, context }) => {
  const section = page.getByRole("region", { name: "Revision requests" });
  const clips = section.getByRole("list", { name: "Clips added with revision 2" });
  await expect(clips.getByRole("listitem")).toHaveCount(2);
  await expect(clips.getByRole("listitem").first()).toContainText("Clip 1");
  await expect(section.getByText("With the editor")).toBeVisible();
  const link = clips.getByRole("link", { name: "Open clip: Clip 1" });
  await expect(link).toHaveAttribute("href", "https://example.com/clip-a.mp4");
  await context.route("https://example.com/**", route => route.fulfill({ body: "clip" }));
  const [opened] = await Promise.all([context.waitForEvent("page"), link.click()]);
  await expect(opened).toHaveURL("https://example.com/clip-a.mp4");
  await opened.close();

  await page.setViewportSize({ width: 390, height: 844 });
  const box = await section.boundingBox();
  expect(box && box.x >= 0 && box.x + box.width <= 390).toBe(true);
  expect(await section.evaluate(node => [...node.querySelectorAll<HTMLElement>("*")].every(child => child.scrollWidth <= child.clientWidth + 1 || getComputedStyle(child).overflowX !== "visible" || child.getBoundingClientRect().right <= 391))).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
