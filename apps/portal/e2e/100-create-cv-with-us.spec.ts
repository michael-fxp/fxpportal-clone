import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { loopback, statePath } from "./support/accounts";
import { needs } from "./support/page";
import { fixturePdf } from "./support/fixture-pdf";

/*
 * Issue #164 (plan 0112): Create CV with us. The Shopify CV Generator is never loaded: its address is answered here by a stub page that does what the theme script does
 * (posts cv-ready to its opener and records the token message). Nothing is published to Shopify, no GHL write, no real mail.
 * - Admin cases (any environment): the token reaches the generator tab in both orders (token first, cv-ready first), never in a URL, and a stale submission id is a 409.
 *   They need a CV in For Review with portal answers; otherwise they skip. The token route is stubbed, so no real token is issued.
 * - The full flow runs only against a local portal (loopback) with the seeded player: form, send, generator, PDF, change request (a note), revised PDF, approve, video unlocked.
 */
const GENERATOR = /^https:\/\/futxperform\.com\/pages\/admin-cv-generator-2026/;
/** The first bytes of a JPEG: the portal reads the type from them. */
const JPEG_STUB = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1];
const FAKE_TOKEN = "e2e-fake-token-0000000000000000000000000000";

/** The stub generator page: posts `cv-ready` to its opener after `readyMs`, stores any `cv-token` message in `window.received`. */
const stubPage = (readyMs: number) => `<!doctype html><html><body><p id="state">waiting</p><script>
  window.received = [];
  window.addEventListener("message", event => { window.received.push({ origin: event.origin, data: event.data }); document.getElementById("state").textContent = "token"; });
  setTimeout(() => { if (window.opener) window.opener.postMessage({ type: "cv-ready" }, "*"); }, ${readyMs});
</script></body></html>`;

/** The first CV in For Review whose page offers Open CV Generator, or null. */
async function forReviewWithAnswers(page: Page) {
  await page.goto("/cv-review");
  const links = await page.locator('a.player-name-link[href^="/cv-review/"]').evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).getAttribute("href")!));
  for (const href of links.slice(0, 15)) {
    await page.goto(href);
    // The page loads its review in the browser: wait for it before looking for the button.
    await page.getByText("Loading the page").waitFor({ state: "detached" }).catch(() => undefined);
    if (await page.getByRole("button", { name: "Open CV Generator" }).isVisible().catch(() => false)) return href;
  }
  return null;
}

/** Clicks Open CV Generator with the token route answering after `tokenMs` and the stub page posting cv-ready after `readyMs`; answers what the tab received and its address. */
async function handoff(page: Page, href: string, tokenMs: number, readyMs: number) {
  await page.context().unroute(GENERATOR);
  await page.context().route(GENERATOR, route => route.fulfill({ status: 200, contentType: "text/html", body: stubPage(readyMs) }));
  await page.route(/\/api\/cv-review\/[^/]+\/generator-token$/, async route => { await new Promise(done => setTimeout(done, tokenMs)); await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ token: FAKE_TOKEN, expiresAt: new Date().toISOString() }) }); });
  await page.goto(href);
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.getByRole("button", { name: "Open CV Generator" }).click()]);
  await expect(tab.locator("#state")).toHaveText("token", { timeout: 15_000 });
  const received = await tab.evaluate(() => (window as unknown as { received: { origin: string; data: { type: string; token: string; env: string } }[] }).received);
  const url = tab.url();
  await tab.close();
  return { received, url };
}

/** Opens a picker, ticks or unticks the named option, and closes the picker again. */
async function pick(player: Page, picker: RegExp, option: string) {
  await player.getByRole("button", { name: picker }).click();
  await player.getByText(option, { exact: true }).click();
  await player.keyboard.press("Escape");
}

/**
 * The player fills the CV form in the browser, the way a player does, and presses Send to team. The first press has no preferred foot: the form says so and sends nothing; the
 * second sends. Answers the name the CV carries.
 */
async function fillAndSendCvForm(player: Page, positionOption: string) {
  const name = await player.getByRole("textbox", { name: "Full name *" }).inputValue();
  await pick(player, /^Position \*/, positionOption);
  await player.locator('input[type="file"]').first().setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: Buffer.from(JPEG_STUB) });
  await expect(player.getByRole("button", { name: "Your CV photo" })).toBeVisible();
  await player.getByRole("button", { name: /^Date of birth \*/ }).click();
  // The calendar's month and year are native menus: found by the option they hold.
  await player.locator("select", { has: player.locator("option", { hasText: "2008" }) }).selectOption("2008");
  await player.locator("select", { has: player.locator("option", { hasText: "March" }) }).selectOption({ label: "March" });
  await player.getByRole("button", { name: /(^|\D)14(\D|$)/ }).click();
  await player.keyboard.press("Escape");
  await player.getByRole("textbox", { name: "Place of birth *" }).fill("Manila");
  await pick(player, /^Passports \*/, "Philippines");
  await player.getByRole("textbox", { name: "Height, centimetres" }).fill("182");
  await player.getByRole("textbox", { name: "Weight, kilograms" }).fill("68");
  await player.getByRole("textbox", { name: "Phone *" }).fill("+63 900 111 2222");
  await player.getByRole("textbox", { name: "Club *" }).fill("FC One");
  await player.getByRole("textbox", { name: "Country or division *" }).fill("Philippines");
  await player.getByRole("textbox", { name: "Years *" }).fill("2022 to 2024");
  await player.getByRole("textbox", { name: "Language *" }).fill("English");
  await player.getByRole("combobox", { name: /^Level \*/ }).click();
  await player.getByRole("option", { name: "Native" }).click();
  // Issue #365: About me is required, 200 to 400 characters.
  await player.getByRole("textbox", { name: /^About me \*/ }).fill("Left-footed centre back who wins the first ball, steps into midfield with the ball and organises the back line. Comfortable in a back three or four. Looking for regular senior minutes at semi pro level in Europe.");
  await player.getByRole("button", { name: "Send to team" }).click();
  await expect(player.getByText("Choose your preferred foot.")).toBeVisible();
  await player.getByRole("combobox", { name: /^Preferred foot \*/ }).click();
  await player.getByRole("option", { name: "Right" }).click();
  await player.getByRole("button", { name: "Send to team" }).click();
  await expect(player.locator("#main").getByText("The team is preparing your CV.")).toBeVisible();
  return name;
}

test.describe("admin: the CV Generator handoff", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  for (const [name, tokenMs, readyMs] of [["token first", 0, 1500], ["cv-ready first", 2500, 0]] as const) {
    test(`the token reaches the generator tab once, ${name}, and never appears in a URL`, async ({ page }) => {
      const href = await forReviewWithAnswers(page);
      test.skip(!href, "no CV in For Review with portal answers here");
      const { received, url } = await handoff(page, href!, tokenMs, readyMs);
      expect(received).toHaveLength(1);
      expect(received[0].data).toMatchObject({ type: "cv-token", token: FAKE_TOKEN });
      expect(url).toMatch(/#portal-launch$/);
      expect(url).not.toContain(FAKE_TOKEN);
    });
  }

  test("a PDF sent for a stale submission is a 409 and nothing is sent", async ({ page }) => {
    const href = await forReviewWithAnswers(page);
    test.skip(!href, "no CV in For Review with portal answers here");
    const response = await page.request.post(`/api${href}/file?submission=stale-e2e`, { multipart: { file: { name: "made.pdf", mimeType: "application/pdf", buffer: Buffer.from(fixturePdf(1)) } }, headers: { origin: new URL(page.url()).origin } });
    expect(response.status()).toBe(409);
  });
});

test.describe("local: the full Create CV with us flow", () => {
  test.skip(!loopback(), "writes CV data: a local portal only");

  test("form, send, generator, PDF, change request note, revised PDF, approve; then Video Highlights opens", async ({ browser }) => {
    test.skip(!loopback(), "local only");
    const playerContext = await browser.newContext({ storageState: statePath("player") }), adminContext = await browser.newContext({ storageState: statePath("admin") });
    const player = await playerContext.newPage(), admin = await adminContext.newPage();
    // Issue #182 (and #366, which removed the old lock): footage never waits for an approved CV.
    await player.goto("/player/home?step=video");
    await expect(player.getByText("Approve your CV first")).toHaveCount(0);
    await player.goto("/player/home?step=cv");
    await expect(player.getByRole("button", { name: /Start blank/ })).toBeVisible();
    await player.getByRole("button", { name: /Start blank/ }).click();
    const name = await fillAndSendCvForm(player, "Centre Back (CB)");

    await admin.goto("/cv-review");
    await admin.getByRole("link", { name }).first().click();
    await admin.waitForURL(/\/cv-review\/[^/]+$/);
    const href = new URL(admin.url()).pathname;
    const { received } = await handoff(admin, href, 0, 500);
    expect(received[0].data.type).toBe("cv-token");
    // Issue #653: a portal CV in For Review shows the two steps first, in order. Regenerate CV is in the ⋯ menu, and the admin cannot approve it before an upload.
    await expect(admin.getByRole("list", { name: "CV Generator steps" }).getByRole("listitem")).toHaveText([/Open CV Generator/, /Upload the generated PDF/]);
    await expect(admin.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "Regenerate CV" })).toHaveCount(0);
    await admin.getByRole("button", { name: "More CV actions" }).click();
    await expect(admin.getByRole("menuitem", { name: "Regenerate CV" })).toBeVisible();
    await admin.keyboard.press("Escape");
    await admin.locator('input[type="file"]').setInputFiles({ name: "made.pdf", mimeType: "application/pdf", buffer: Buffer.from(fixturePdf(1)) });
    const heightTick = admin.getByRole("checkbox", { name: /checked the height flag/ });
    if (await heightTick.count()) await heightTick.check();
    await admin.getByRole("button", { name: "Upload PDF" }).click();
    await expect(admin.getByText(/Saved/)).toBeVisible();

    // Issue #654: the change request is a note. The card says the team is updating the CV: no form, no way to send again.
    await player.reload();
    await player.getByRole("button", { name: "Ask for a change" }).click();
    await player.getByRole("textbox").last().fill("Change my position to LB.");
    await player.getByRole("button", { name: "Send" }).click();
    await expect(player.getByText("The team is updating your CV.")).toBeVisible();
    await expect(player.getByRole("heading", { name: "Edit your answers" })).toHaveCount(0);
    await expect(player.getByRole("button", { name: /Send to team|Ask for a change/ })).toHaveCount(0);

    // The admin sees the note first, then the same two steps; the generator gets its token in For Revision too, and the upload is the only way out.
    await admin.reload();
    await expect(admin.getByRole("status").filter({ hasText: "The player asked for a change" }).getByText("Change my position to LB.")).toBeVisible();
    await expect(admin.getByRole("list", { name: "CV Generator steps" }).getByRole("listitem")).toHaveText([/Open CV Generator/, /Upload the generated PDF/]);
    const { received: again } = await handoff(admin, href, 0, 500);
    expect(again[0].data.type).toBe("cv-token");
    await admin.locator('input[type="file"]').setInputFiles({ name: "made-2.pdf", mimeType: "application/pdf", buffer: Buffer.from(fixturePdf(1)) });
    const secondTick = admin.getByRole("checkbox", { name: /checked the height flag/ });
    if (await secondTick.count()) await secondTick.check();
    await admin.getByRole("button", { name: "Upload PDF" }).click();
    await expect(admin.getByText(/Saved/)).toBeVisible();

    await player.reload();
    await player.getByRole("button", { name: "Approve" }).click();
    await player.goto("/player/home?step=video");
    await expect(player.getByText("Approve your CV first")).toHaveCount(0);
    await playerContext.close(); await adminContext.close();
  });
});
