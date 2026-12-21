import { test, expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";
import { loopback, ready, statePath } from "./support/accounts";
import { needs } from "./support/page";

/**
 * Video Highlights boards and the player's routes (plan 0076, PR A and PR B). Written ahead of the deploy: skipped (reported as fixme) until it is deployed, then run with E2E_VIDEO_BOARDS=1.
 * Read only, as in the production rules of plan 0035: it opens pages and calls GET routes, opens a card's modal (a GET for its history), and never presses a button that writes.
 */
test.fixme(process.env.E2E_VIDEO_BOARDS !== "1", "plan 0076 is built but not deployed yet; set E2E_VIDEO_BOARDS=1 once it is deployed");

test.describe("signed out", () => {
  test.use({ storageState: { cookies: [], origins: [] } });
  test("the video routes refuse without a session", async ({ request }) => {
    for (const path of ["/api/videos", "/api/videos/editing", "/api/player/video"]) expect((await request.get(path)).status(), path).toBe(401);
  });
});

test.describe("a closer", () => {
  test.use({ storageState: statePath("closer") });
  test.beforeEach(async ({}, testInfo) => needs("closer", testInfo));
  test("is refused both boards, by address and by API", async ({ page, request }) => {
    for (const path of ["/video", "/video/editing"]) {
      await page.goto(path);
      await expect(page, path).toHaveURL(/\/forbidden$/);
    }
    for (const path of ["/api/videos", "/api/videos/editing", "/api/player/video"]) expect((await request.get(path)).status(), path).toBe(403);
  });
});

test.describe("an admin", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));
  test("sees the board's columns, and no 'Move a task in'", async ({ page }) => {
    await page.goto("/video");
    const board = page.getByRole("region", { name: "Videos" });
    for (const title of ["Missing Files", "Review", "Final Check", "Records"]) await expect(board.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await expect(page.getByText("Move a task in")).toHaveCount(0);
  });
  test("review uses Next without a picker; active assigned cards offer Change editor (plan 0092, read only)", async ({ page, request }) => {
    const response = await request.get("/api/videos");
    expect(response.ok()).toBeTruthy();
    const { videos, editors } = await response.json() as { videos: { id: string; status: string; assignedEditorId: string | null }[]; editors: { id: string }[] };
    await page.goto("/video");
    const review = videos.find(video => video.status === "admin_review");
    const active = videos.find(video => video.assignedEditorId && ["ready_for_editing", "editing", "revision"].includes(video.status));
    test.skip(!review && !active, "no review or active assigned video to inspect");
    if (review) {
      await page.locator(`[data-card-id="${review.id}"] [data-kanban-open]`).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeVisible();
      await expect(dialog.getByRole("combobox")).toHaveCount(0);
      await expect(dialog.getByRole("button", { name: "Mark files missing" })).toBeVisible();
      if (!editors.length) {
        await expect(dialog.getByRole("button", { name: "Next", exact: true })).toBeDisabled();
        await expect(dialog.getByText("No eligible editors. Add Highlight Editors access to an active staff member in Users.")).toBeVisible();
      }
      await page.keyboard.press("Escape");
    }
    if (active) {
      await page.locator(`[data-card-id="${active.id}"] [data-kanban-open]`).click();
      const dialog = page.getByRole("dialog");
      // Plan 0106: the Editor row's ghost picker carries the name; the Change editor button shows only once another editor is chosen.
      const picker = dialog.getByRole("combobox", { name: "Change editor" });
      await expect(picker).toBeVisible();
      await expect(dialog.getByText(/The current stage and original deadline stay the same\.|No other eligible editors\./)).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Change editor", exact: true })).toHaveCount(0);
      await page.keyboard.press("Escape");
    }
  });
  test("opens a card: the modal has the Activity feed (plan 0106), and Esc gives focus back to the card's name (plan 0089)", async ({ page }) => {
    await page.goto("/video");
    const name = page.getByRole("region", { name: "Videos" }).locator("[data-kanban-open]").first();
    test.skip(await name.count() === 0, "no video on the board to open");
    // A drag first (picked up with the handle and cancelled, so nothing is written): the first Enter on the name must still open the card (plan 0089 fix round 1).
    const handle = name.locator("xpath=ancestor::article[1]").locator("[data-kanban-handle]");
    if (await handle.count()) {
      await handle.focus();
      await page.keyboard.press("Enter");
      await expect(handle).toHaveAttribute("aria-pressed", "true");
      await page.keyboard.press("Escape");
      await expect(handle).toHaveAttribute("aria-pressed", "false");
    }
    await name.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByRole("heading", { name: "Activity", exact: true })).toBeVisible();
    await expect(dialog.getByRole("columnheader")).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(name).toBeFocused();
  });
});

/*
 * Issue #139: live notifications and `?video=` on the boards. Local only (a loopback FUTXPERFORM_PORTAL_URL) and read only: every notification, board and activity request is
 * answered in the browser with fixed payloads (`page.route`), so nothing reaches a server that writes. The mark-read POST is answered here too, and its body is checked.
 */
const NOW = "2026-11-20T10:00:00.000Z";
const adminVideo = (id: string, status = "admin_review") => ({
  id, assignedEditorId: null, contactId: `c-${id}`, playerName: `Pia ${id}`, status, editorName: null, assignedAt: null, cvUrl: "", onScreenLabel: "Header goal", clipNote: "", missingFilesNote: null,
  revisionCount: 0, latestNote: null, photos: [], photoNames: [], clips: [], clipNames: [], deliverables: [], finalUrl: "", capcutUrl: "",
});
const notice = (id: string, href: string, title = `Notice ${id}`, readAt: string | null = null, createdAt = NOW) => ({ id, kind: "video_submitted", title, body: null, href, createdAt, readAt });
type Feed = { unread: number; items: ReturnType<typeof notice>[]; sound: boolean };
const feedOf = (items: ReturnType<typeof notice>[], sound = true): Feed => ({ unread: items.filter(item => !item.readAt).length, items, sound });

/** Answers the notification routes from `state.feed` (changeable during the test), records GETs and mark-read bodies. */
async function stubNotices(page: Page, state: { feed: Feed; gets: number; reads: unknown[]; holdNext?: boolean; held?: Route[] }) {
  await page.route("**/api/notifications?**", async route => {
    state.gets++;
    if (state.holdNext) { state.holdNext = false; (state.held ??= []).push(route); return; }
    await route.fulfill({ json: state.feed });
  });
  await page.route("**/api/notifications", route => route.fulfill({ json: state.feed }));
  await page.route("**/api/notifications/read", async route => { state.reads.push(route.request().postDataJSON()); await route.fulfill({ json: { ok: true, marked: 1 } }); });
}
/** Answers the admin board GET with each list in turn (the last one repeats), and the modal's activity GET with nothing. */
async function stubBoard(page: Page, path: "/api/videos" | "/api/videos/editing", lists: ReturnType<typeof adminVideo>[][]) {
  const calls = { n: 0 };
  await page.route(`**${path}`, route => { const videos = lists[Math.min(calls.n++, lists.length - 1)]; return route.fulfill({ json: path === "/api/videos" ? { videos, editors: [] } : { videos } }); });
  await page.route("**/api/videos/*/activity", route => route.fulfill({ json: { activity: [] } }));
  return calls;
}
/** Counts `Audio.play` calls instead of playing, and lets the test hide or show the tab. */
const audioAndVisibility = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { __plays: number; __hidden: boolean; __setHidden: (hidden: boolean) => void };
  w.__plays = 0; w.__hidden = false;
  HTMLMediaElement.prototype.play = function () { w.__plays++; return Promise.resolve(); };
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (w.__hidden ? "hidden" : "visible") });
  w.__setHidden = hidden => { w.__hidden = hidden; document.dispatchEvent(new Event("visibilitychange")); };
});
const plays = (page: Page) => page.evaluate(() => (window as unknown as { __plays: number }).__plays);
const setHidden = (page: Page, hidden: boolean) => page.evaluate(value => (window as unknown as { __setHidden: (hidden: boolean) => void }).__setHidden(value), hidden);
const bell = (page: Page) => page.getByRole("button", { name: /^Notifications/ }).first();

test.describe("issue #139, an admin (local, stubbed)", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => { testInfo.skip(!loopback(), "local only: set FUTXPERFORM_PORTAL_URL to a loopback portal"); needs("admin", testInfo); });

  test("same page: a bell click opens that video's modal, marks it read, Escape removes `video` without a new history entry; Back closes, Forward reopens", async ({ page }) => {
    const state = { feed: feedOf([notice("n1", "/video?video=vA", "New footage from Pia vA")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA"), adminVideo("vB")]]);
    await page.goto("/video");
    await expect(page.locator('[data-card-id="vA"]')).toBeVisible();
    await bell(page).click();
    await page.getByRole("link", { name: /New footage from Pia vA/ }).click();
    await expect(page).toHaveURL(/\/video\?video=vA$/);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText("Pia vA").first()).toBeVisible();
    await expect.poll(() => state.reads).toEqual([{ ids: ["n1"] }]);
    await page.goBack();
    await expect(page).toHaveURL(/\/video$/);
    await expect(dialog).toHaveCount(0);
    await page.goForward();
    await expect(page).toHaveURL(/\/video\?video=vA$/);
    await expect(dialog).toBeVisible();
    const before = await page.evaluate(() => history.length);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/video$/);
    expect(await page.evaluate(() => history.length)).toBe(before);
  });

  test("a card that arrived after the board loaded: one refresh, then its modal opens", async ({ page }) => {
    const state = { feed: feedOf([notice("n2", "/video?video=vNew", "New footage from Pia vNew")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state);
    const board = { lists: [adminVideo("vA")], calls: 0 };
    await page.route("**/api/videos", route => { board.calls++; return route.fulfill({ json: { videos: board.lists, editors: [] } }); });
    await page.route("**/api/videos/*/activity", route => route.fulfill({ json: { activity: [] } }));
    await page.goto("/video");
    await expect(page.locator('[data-card-id="vA"]')).toBeVisible();
    await page.waitForTimeout(500);
    const before = board.calls;
    board.lists = [adminVideo("vA"), adminVideo("vNew")];
    await bell(page).click();
    await page.getByRole("link", { name: /New footage from Pia vNew/ }).click();
    await expect(page.getByRole("dialog").getByText("Pia vNew").first()).toBeVisible();
    await expect(page).toHaveURL(/\/video\?video=vNew$/);
    expect(board.calls - before).toBe(1);
  });

  test("a link for a video not on the board: one refresh, no modal, no error, and `video` leaves the URL", async ({ page }) => {
    const state = { feed: feedOf([notice("n3", "/video?video=gone", "New footage from Pia gone")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state);
    const board = { calls: 0 };
    await page.route("**/api/videos", route => { board.calls++; return route.fulfill({ json: { videos: [adminVideo("vA")], editors: [] } }); });
    await page.goto("/video");
    await expect(page.locator('[data-card-id="vA"]')).toBeVisible();
    await page.waitForTimeout(500);
    const before = board.calls;
    await bell(page).click();
    await page.getByRole("link", { name: /New footage from Pia gone/ }).click();
    await expect.poll(() => board.calls - before).toBe(1);
    await expect(page).toHaveURL(/\/video$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.locator(".ds-alert, [role=alert]:not(next-route-announcer *)").filter({ hasNotText: /^Videos$/ })).toHaveCount(0);
    expect(board.calls - before).toBe(1);
    await expect.poll(() => state.reads).toEqual([{ ids: ["n3"] }]);
  });

  test("a direct visit to a missing video's link: no modal and `video` leaves the URL", async ({ page }) => {
    const state = { feed: feedOf([]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA")]]);
    await page.goto("/video?video=gone");
    await expect(page).toHaveURL(/\/video$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("live: the next poll alerts once (info toast and one sound); 3 new items give one toast 'and 2 more'; existing unread items never alert", async ({ page }) => {
    await page.clock.install();
    await audioAndVisibility(page);
    const old = notice("old", "/video?video=vA", "Old unread", null, "2026-11-19T10:00:00.000Z");
    const state = { feed: feedOf([old]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA")]]);
    await page.goto("/video");
    await expect(bell(page)).toBeVisible();
    await expect.poll(() => state.gets).toBeGreaterThan(0);
    await page.clock.runFor(1_000);
    await expect(page.locator(".ds-toast")).toHaveCount(0);
    expect(await plays(page)).toBe(0);
    state.feed = feedOf([notice("n1", "/video?video=vA", "Your video is ready for review", null, "2026-11-20T10:01:00.000Z"), old]);
    await page.clock.runFor(30_000);
    await expect(page.locator(".ds-toast--info")).toHaveText("Your video is ready for review");
    expect(await plays(page)).toBe(1);
    state.feed = feedOf([notice("a", "/video", "First", null, "2026-11-20T10:02:00.000Z"), notice("b", "/video", "Second", null, "2026-11-20T10:03:00.000Z"), notice("c", "/video", "Newest", null, "2026-11-20T10:04:00.000Z"), ...state.feed.items]);
    await page.clock.runFor(30_000);
    await expect(page.locator(".ds-toast--info")).toHaveText("Newest and 2 more");
    expect(await plays(page)).toBe(2);
  });

  test("sound off: the toast shows and nothing plays", async ({ page }) => {
    await page.clock.install();
    await audioAndVisibility(page);
    const state = { feed: feedOf([], false), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA")]]);
    await page.goto("/video");
    await expect.poll(() => state.gets).toBeGreaterThan(0);
    state.feed = feedOf([notice("n1", "/video", "New footage")], false);
    await page.clock.runFor(30_000);
    await expect(page.locator(".ds-toast--info")).toHaveText("New footage");
    expect(await plays(page)).toBe(0);
  });

  test("Settings: switching 'Play a sound' off silences the mounted bell's next alert, with no page reload", async ({ page }) => {
    await page.clock.install();
    await audioAndVisibility(page);
    const state = { feed: feedOf([]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state);
    const saved: unknown[] = [];
    await page.route("**/api/notifications/settings", async route => { saved.push(route.request().postDataJSON()); await route.fulfill({ json: { sound: false } }); });
    await page.goto("/settings");
    const card = page.locator(".settings-notifications-card");
    await expect(card.getByRole("heading", { name: "Notification sounds" })).toBeVisible();
    const toggle = card.getByRole("switch", { name: "Play a sound" });
    await expect(toggle).toBeChecked();
    await expect.poll(() => state.gets).toBeGreaterThan(0);
    await page.evaluate(() => { (window as unknown as { __kept: boolean }).__kept = true; });
    await toggle.click();
    await expect(toggle).not.toBeChecked();
    expect(saved).toEqual([{ sound: false }]);
    state.feed = feedOf([notice("s1", "/video", "New footage")], false); // the stored value after the save
    await page.clock.runFor(30_000);
    await expect(page.locator(".ds-toast--info")).toHaveText("New footage");
    expect(await plays(page)).toBe(0);
    expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
  });

  test("hidden tab: a held response is not applied, no GET runs (even on a mark-read event), and one GET runs on return", async ({ page }) => {
    await page.clock.install();
    await audioAndVisibility(page);
    const state = { feed: feedOf([]), gets: 0, reads: [] as unknown[], holdNext: false, held: [] as Route[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA")]]);
    await page.goto("/video");
    await expect.poll(() => state.gets).toBeGreaterThan(0);
    state.feed = feedOf([notice("n1", "/video", "Held arrival")]);
    state.holdNext = true;
    await page.clock.runFor(30_000);
    await expect.poll(() => state.held.length).toBe(1);
    await setHidden(page, true);
    await state.held[0].fulfill({ json: state.feed });
    const gets = state.gets;
    await page.evaluate(() => window.dispatchEvent(new Event("fxp:notifications-changed")));
    await page.clock.runFor(60_000);
    expect(state.gets).toBe(gets);
    await expect(page.locator(".ds-toast")).toHaveCount(0);
    expect(await plays(page)).toBe(0);
    await setHidden(page, false);
    await expect.poll(() => state.gets).toBe(gets + 1);
    await expect(page.locator(".ds-toast")).toHaveCount(0, { timeout: 2_000 });
  });

  test("/notifications: a row is a Next.js link (client navigation keeps the mark-read POST) and opens the modal", async ({ page }) => {
    const state = { feed: feedOf([notice("n9", "/video?video=vA", "New footage from Pia vA")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos", [[adminVideo("vA")]]);
    await page.goto("/notifications");
    await page.evaluate(() => { (window as unknown as { __kept: boolean }).__kept = true; });
    await page.locator(".fxp-notices-page").getByRole("link", { name: /New footage from Pia vA/ }).click();
    await expect(page).toHaveURL(/\/video\?video=vA$/);
    await expect(page.getByRole("dialog")).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { __kept?: boolean }).__kept)).toBe(true);
    await expect.poll(() => state.reads).toEqual([{ ids: ["n9"] }]);
  });
});

test.describe("issue #139, the local editor (stubbed)", () => {
  test.use({ storageState: statePath("editor") });
  test.beforeEach(async ({}, testInfo) => { testInfo.skip(!loopback(), "local only"); });
  test("'<player> asked for changes' opens /video/editing?video=<id> with that modal, and the item is marked read", async ({ page }) => {
    expect(ready("editor"), "the seeded local editor session is missing (see auth.setup.ts)").toBe(true);
    const state = { feed: feedOf([notice("e1", "/video/editing?video=vE", "Pia vE asked for changes")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state); await stubBoard(page, "/api/videos/editing", [[adminVideo("vE", "revision")]]);
    await page.goto("/video/editing");
    await bell(page).click();
    await page.getByRole("link", { name: /Pia vE asked for changes/ }).click();
    await expect(page).toHaveURL(/\/video\/editing\?video=vE$/);
    await expect(page.getByRole("dialog").getByText("Pia vE").first()).toBeVisible();
    await expect.poll(() => state.reads).toEqual([{ ids: ["e1"] }]);
  });
});

test.describe("issue #139, the local player", () => {
  test.use({ storageState: statePath("player") });
  test.beforeEach(async ({}, testInfo) => { testInfo.skip(!loopback() || !ready("player"), "local only, with the local player session"); });
  test("'Your video is ready for review' opens the Home wizard's Video step (no change)", async ({ page }) => {
    const state = { feed: feedOf([notice("p1", "/player/home?step=video", "Your video is ready for review")]), gets: 0, reads: [] as unknown[] };
    await stubNotices(page, state);
    await page.goto("/player/home");
    await bell(page).click();
    await page.getByRole("link", { name: /Your video is ready for review/ }).click();
    await expect(page).toHaveURL(/\/player\/home\?step=video$/);
    await expect(page.locator(".video-player-card, .video-section").first()).toBeVisible();
    await expect.poll(() => state.reads).toEqual([{ ids: ["p1"] }]);
  });
});
