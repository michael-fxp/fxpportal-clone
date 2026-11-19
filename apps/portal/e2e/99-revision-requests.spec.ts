import { expect, test } from "@playwright/test";
import type { Route } from "@playwright/test";

/*
 * Issue #138: the "Revision requests" accordion on the player's Home video step, in a real browser (DOM). Read only: the answer of GET /api/player/video is replaced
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

test("items start closed, open and close on their own, and Enter and Space toggle them with focus visible", async ({ page }) => {
  const section = page.getByRole("region", { name: "Revision requests" });
  await expect(section).toBeVisible();
  const first = section.getByRole("button", { name: /Revision 1 of 3/ }), second = section.getByRole("button", { name: /Revision 2 of 3/ });
  await expect(first).toContainText("November 17, 2026");
  await expect(second).toContainText("November 18, 2026");
  for (const trigger of [first, second]) await expect(trigger).toHaveAttribute("aria-expanded", "false");
  // The panel is a region labelled by its trigger; while closed it is hidden and holds nothing that can take focus (Radix adds aria-controls while open).
  const firstPanel = section.locator(`[role="region"][aria-labelledby="${await first.getAttribute("id")}"]`);
  await expect(firstPanel).toBeHidden();
  await expect(firstPanel.locator("a, button, [tabindex]")).toHaveCount(0);

  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(first).toHaveAttribute("aria-controls", (await firstPanel.getAttribute("id"))!);
  await expect(firstPanel).toBeVisible();
  await expect(firstPanel).toContainText("Sent back to you");
  await expect(firstPanel.getByText("<b>Not bold</b>", { exact: false })).toBeVisible();
  await expect(firstPanel.locator("b")).toHaveCount(0);
  expect(await firstPanel.locator(".video-revisions__note").evaluate(node => [getComputedStyle(node).whiteSpace, (node as HTMLElement).innerText.includes("\n")])).toEqual(["pre-wrap", true]);
  await expect(firstPanel.getByRole("link")).toHaveCount(0);

  await second.click();
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect(second).toHaveAttribute("aria-expanded", "true");

  await first.focus();
  await page.keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(first).toHaveAttribute("aria-expanded", "false");
  expect(await first.evaluate(node => node.matches(":focus-visible") && getComputedStyle(node).outlineStyle !== "none")).toBe(true);
});

test("clip links open in a new tab, a clip without a title reads Clip 1, and at 390 px nothing overflows", async ({ page, context }) => {
  const section = page.getByRole("region", { name: "Revision requests" });
  await section.getByRole("button", { name: /Revision 1 of 3/ }).click();
  await section.getByRole("button", { name: /Revision 2 of 3/ }).click();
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
