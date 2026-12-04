import { expect, test, type Browser, type Page } from "@playwright/test";
import { has, loopback, statePath } from "./support/accounts";

/*
 * Issue #375: live messages and group chats, with a staff and a player browser at once. Local only (a loopback portal with the admin and the seeded player sign-ins).
 * The live cases need the switch on (portal_settings messages_v2 = 'on', or MESSAGES_V2=on) and E2E_MESSAGES_V2=1, and a portal that serves the Worker entry
 * (`pnpm preview:portal` with `pnpm dev:chat` running); under `next dev` there is no socket, so they check the 30-second fallback instead (E2E_CHAT_FALLBACK=1).
 * With E2E_MESSAGES_V2 unset, the #266 flow is checked unchanged (no groups, no socket).
 * They write test messages and one "PW group" per run; nothing else.
 */
const LIVE = process.env.E2E_MESSAGES_V2 === "1", FALLBACK = process.env.E2E_CHAT_FALLBACK === "1";
const within = FALLBACK ? 35_000 : 2_000;

async function pages(browser: Browser): Promise<{ staff: Page; player: Page; close: () => Promise<void> }> {
  const staffContext = await browser.newContext({ storageState: statePath("admin") }), playerContext = await browser.newContext({ storageState: statePath("player") });
  return { staff: await staffContext.newPage(), player: await playerContext.newPage(), close: async () => { await staffContext.close(); await playerContext.close(); } };
}
/** The signed-in player's account id, from their own list (the FXP team row carries it). */
async function playerId(player: Page) {
  const response = await player.request.get("/api/player/messages/conversations");
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { conversations: { key: string; id: string }[] }).conversations.find(row => row.key === "team")!.id;
}
const ORIGIN = () => new URL(process.env.FUTXPERFORM_PORTAL_URL ?? "http://localhost:3000").origin;
const stamp = () => new Date().toISOString().slice(11, 19);

test.describe("live messages and group chats", () => {
  test.skip(!loopback() || !has("admin") || !has("player") || !LIVE, "local only, with the admin and player sign-ins and E2E_MESSAGES_V2=1");

  test("a staff reply appears in the player's open thread without a reload", async ({ browser }) => {
    const { staff, player, close } = await pages(browser);
    try {
      const id = await playerId(player);
      await player.goto("/player/messages/team");
      await staff.goto(`/messages/${encodeURIComponent(id)}`);
      const text = `PW live reply ${stamp()}`;
      await staff.getByRole("textbox", { name: /^Reply to / }).fill(text);
      await staff.getByRole("button", { name: "Send" }).click();
      await expect(player.getByText(text)).toBeVisible({ timeout: within });
      await expect(player.getByRole("list", { name: "Your messages with the FXP team" }).getByText("FXP team").last()).toBeVisible();
    } finally { await close(); }
  });

  test("an admin makes a group and adds the player; both see messages live; a phone number is refused; a deleted message shows as deleted for both", async ({ browser }) => {
    const { staff, player, close } = await pages(browser);
    try {
      const id = await playerId(player), name = `PW group ${stamp()}`;
      const created = await staff.request.post("/api/messages/groups", { data: { name, accountIds: [id] }, headers: { origin: ORIGIN() } });
      expect(created.ok()).toBeTruthy();
      const groupId = ((await created.json()) as { id: string }).id;
      await staff.goto(`/messages/groups/${groupId}`);
      await player.goto("/player/messages");
      await player.getByRole("link", { name: new RegExp(name) }).click();
      await expect(player.getByRole("heading", { name })).toBeVisible();

      const hello = `Welcome ${stamp()}`;
      await staff.getByRole("textbox", { name: `Message to ${name}` }).fill(hello);
      await staff.getByRole("button", { name: "Send" }).click();
      await expect(player.getByText(hello)).toBeVisible({ timeout: within });

      const reply = `Thanks ${stamp()}`;
      await player.getByRole("textbox", { name: `Message to ${name}` }).fill(reply);
      await player.getByRole("button", { name: "Send" }).click();
      await expect(staff.getByText(reply)).toBeVisible({ timeout: within });

      await player.getByRole("textbox", { name: `Message to ${name}` }).fill("call me on 07700 900123");
      await player.getByRole("button", { name: "Send" }).click();
      // Next.js keeps its own role="alert" route announcer on the page, so pick the composer error by its text.
      await expect(player.getByRole("alert").filter({ hasText: "Phone numbers cannot be shared in group chats" })).toBeVisible();

      await staff.getByRole("listitem").filter({ hasText: reply }).getByRole("button", { name: /^Delete message/ }).click();
      await staff.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
      await expect(staff.getByRole("list", { name: `Messages in ${name}` }).getByText("Message deleted")).toBeVisible();
      await expect(player.getByText("Message deleted")).toBeVisible({ timeout: within });
      await expect(player.getByText(reply)).toHaveCount(0);

      // Issue #420: the group's actions are in the chat header's menu (an admin: Members, Rename, Archive).
      await staff.getByRole("button", { name: "Conversation options" }).click();
      await expect(staff.getByRole("menu", { name: "Conversation options" }).getByRole("menuitem")).toHaveText(["Members", "Rename", "Archive"]);
      await staff.keyboard.press("Escape");
      await expect(staff.getByText(`1 player + FXP team`)).toBeVisible();

      // Tidy up: archive the test group.
      await staff.request.patch(`/api/messages/groups/${groupId}`, { data: { archived: true }, headers: { origin: ORIGIN() } });
    } finally { await close(); }
  });
});

test.describe("messages with the switch off (#266 unchanged)", () => {
  test.skip(!loopback() || !has("player") || LIVE, "local only, with the player sign-in and E2E_MESSAGES_V2 unset");
  test.use({ storageState: statePath("player") });

  test("the player's Messages tab is the one thread with the FXP team; there are no groups and no socket", async ({ page }) => {
    const sockets: string[] = [];
    page.on("websocket", socket => sockets.push(socket.url()));
    await page.goto("/player/messages");
    await expect(page.getByRole("heading", { name: "FXP team" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Message to the FXP team" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Your conversations" })).toHaveCount(0);
    expect((await page.request.get("/api/player/messages/conversations")).status()).toBe(404);
    expect(sockets.filter(url => url.includes("/api/chat/socket"))).toEqual([]);
  });
});

/*
 * Issue #419: the staff Messages page is two panes in the portal shell (the list one third, the open conversation two thirds from 1024 px; one pane at a time below).
 * Reads only: it opens the New message dialog and a thread, and sends nothing. Runs with the switch on or off.
 */
test.describe("the two-pane staff inbox (#419)", () => {
  test.skip(!loopback() || !has("admin") || !has("player"), "local only, with the admin and player sign-ins");

  test("the list sits beside the open conversation; search filters it; New message finds a player; below 1024 px one pane shows at a time with a back link", async ({ browser }) => {
    const { staff, player, close } = await pages(browser);
    try {
      const id = LIVE ? await playerId(player) : null;
      await staff.setViewportSize({ width: 1440, height: 900 });
      await staff.goto("/messages");
      await expect(staff.getByRole("heading", { level: 1, name: "Messages" })).toBeVisible();
      const list = staff.getByRole("complementary", { name: "Conversations" });
      await expect(list).toBeVisible();
      await expect(staff.getByText("No conversation open")).toBeVisible();
      await expect(list.getByRole("link", { name: /Announcements/ })).toBeVisible();

      await list.getByRole("searchbox", { name: "Search conversations" }).fill("zz-no-such-conversation");
      await expect(list.getByText(/No conversation matches/)).toBeVisible();
      await list.getByRole("searchbox", { name: "Search conversations" }).fill("");

      await list.getByRole("button", { name: "New message" }).click();
      const dialog = staff.getByRole("dialog", { name: "New message" });
      await expect(dialog.getByRole("searchbox", { name: "Search players" })).toBeVisible();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);

      await list.getByRole("link", { name: /Announcements/ }).click();
      await expect(staff.getByRole("heading", { name: "Announcements" })).toBeVisible();
      await expect(list.getByRole("link", { name: /Announcements/ })).toHaveAttribute("aria-current", "page");

      if (id) {
        await staff.goto(`/messages/${encodeURIComponent(id)}`);
        await expect(staff.getByRole("textbox", { name: /^Reply to / })).toBeVisible();
        await expect(list).toBeVisible();
        await staff.setViewportSize({ width: 375, height: 800 });
        await expect(list).toBeHidden();
        await staff.getByRole("link", { name: "All conversations" }).click();
        await expect(list).toBeVisible();
        expect(await staff.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    } finally { await close(); }
  });
});

/*
 * Issue #420: the staff chat pane. Reads only (sends nothing): the header with the player's name, the menu (View profile for an admin when the player has a record), the day
 * lines and the read receipt when the thread has messages, and the composer pinned in view at the bottom of the pane on desktop and on a phone, with one back link.
 */
test.describe("the staff chat pane (#420)", () => {
  test.skip(!loopback() || !has("admin") || !has("player") || !LIVE, "local only, with the admin and player sign-ins and E2E_MESSAGES_V2=1");

  test("header, menu, day lines, receipt and the composer pinned at the bottom", async ({ browser }) => {
    const { staff, player, close } = await pages(browser);
    try {
      const id = await playerId(player), path = `/messages/${encodeURIComponent(id)}`;
      const thread = (await (await staff.request.get(`/api/messages/${encodeURIComponent(id)}`)).json()) as { player: { name: string; contactId: string | null }; messages: { side: string }[] };
      await staff.setViewportSize({ width: 1440, height: 900 });
      await staff.goto(path);
      await expect(staff.getByRole("heading", { level: 1, name: thread.player.name })).toBeVisible();
      if (thread.player.contactId) {
        await staff.getByRole("button", { name: "Conversation options" }).click();
        await expect(staff.getByRole("menu", { name: "Conversation options" }).getByRole("menuitem")).toHaveText(["View profile"]);
        await staff.keyboard.press("Escape");
      } else await expect(staff.getByRole("button", { name: "Conversation options" })).toHaveCount(0);
      const list = staff.getByRole("list", { name: `Messages with ${thread.player.name}` });
      if (thread.messages.length) await expect(list.getByText(/^(Today|Yesterday|[A-Z][a-z]{2} \d{1,2}, \d{4})$/).first()).toBeVisible();
      if (thread.messages.some(message => message.side === "staff")) await expect(list.getByText(/^(Sent|Seen\b)/)).toHaveCount(1);
      const composer = staff.getByRole("textbox", { name: /^Reply to / });
      await expect(composer).toBeInViewport();
      for (const [width, height] of [[800, 900], [375, 800]]) {
        await staff.setViewportSize({ width, height });
        await expect(composer).toBeInViewport();
      }
      await expect(staff.getByRole("link", { name: "All conversations" })).toHaveCount(1);
      await expect(staff.getByRole("link", { name: "All messages" })).toHaveCount(0);
    } finally { await close(); }
  });
});
