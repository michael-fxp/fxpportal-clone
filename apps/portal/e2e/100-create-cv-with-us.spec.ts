import { test, expect, request as pwRequest } from "@playwright/test";
import type { Page } from "@playwright/test";
import { loopback, statePath } from "./support/accounts";
import { needs } from "./support/page";
import { fixturePdf } from "./support/fixture-pdf";

/*
 * Issue #164 (plan 0112), changed by issues #675 and #695: Create CV with us. The portal makes no CV PDF. The admin reaches the CV Generator by the `?cv=` link on CV Review (Copy and Open; the page never
 * opens the generator itself, so nothing here loads the Shopify page), makes the PDF there and uploads it. The link carries a public photo URL. Nothing is published to Shopify, no GHL write, no real mail.
 * - Admin cases (any environment): the link shows with Copy and Open and nothing else for the generator, and a stale submission id is a 409. They need a CV in For Review with portal answers; otherwise they skip.
 * - The full flow runs only against a local portal (loopback) with the seeded player: form, send, link with a photo that loads with no cookie, PDF, change request (a note), revised PDF, approve, video unlocked.
 */
const GENERATOR_PAGE = "https://futxperform.com/pages/admin-cv-generator-2026?cv=";
/** The first bytes of a JPEG: the portal reads the type from them. */
const JPEG_STUB = [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1];
const LINK_FIELD = "CV Generator link (team only)";

/** The first CV in For Review whose page shows the CV Generator link, or null. */
async function forReviewWithAnswers(page: Page) {
  await page.goto("/cv-review");
  const links = await page.locator('a.player-name-link[href^="/cv-review/"]').evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).getAttribute("href")!));
  for (const href of links.slice(0, 15)) {
    await page.goto(href);
    // The page loads its review in the browser: wait for it before looking for the link.
    await page.getByText("Loading the page").waitFor({ state: "detached" }).catch(() => undefined);
    if (await page.getByRole("textbox", { name: LINK_FIELD }).isVisible().catch(() => false)) return href;
  }
  return null;
}

/** What the page offers for the CV Generator: the link with Copy and Open, and none of the controls issue #695 removed. Answers the link. */
async function expectGeneratorLink(page: Page) {
  await expect(page.getByRole("heading", { name: "Generate & Upload CV" })).toBeVisible();
  const field = page.getByRole("textbox", { name: LINK_FIELD }), url = await field.inputValue();
  expect(url.startsWith(GENERATOR_PAGE)).toBe(true);
  await expect(page.getByRole("button", { name: "Copy" })).toBeVisible();
  const open = page.getByRole("link", { name: "Open the CV Generator link" });
  await expect(open).toHaveAttribute("target", "_blank");
  await expect(open).toHaveAttribute("href", url);
  for (const gone of ["Open CV Generator", "Regenerate CV", "Generate FXP CV", "Download photo"]) {
    await expect(page.getByRole("button", { name: gone })).toHaveCount(0);
    await expect(page.getByRole("link", { name: gone })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: gone })).toHaveCount(0);
  }
  return url;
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

test.describe("admin: the CV Generator link", () => {
  test.use({ storageState: statePath("admin") });
  test.beforeEach(async ({}, testInfo) => needs("admin", testInfo));

  test("a CV in For Review shows the link with Copy and Open, and no Open CV Generator, Regenerate or Download photo", async ({ page }) => {
    const href = await forReviewWithAnswers(page);
    test.skip(!href, "no CV in For Review with portal answers here");
    await expectGeneratorLink(page);
  });

  test("a PDF sent for a stale submission is a 409 and nothing is sent", async ({ page }) => {
    const href = await forReviewWithAnswers(page);
    test.skip(!href, "no CV in For Review with portal answers here");
    const response = await page.request.post(`/api${href}/file?submission=stale-e2e`, { multipart: { file: { name: "made.pdf", mimeType: "application/pdf", buffer: Buffer.from(fixturePdf(1)) } }, headers: { origin: new URL(page.url()).origin } });
    expect(response.status()).toBe(409);
  });
});

test.describe("local: the full Create CV with us flow", () => {
  test.skip(!loopback(), "writes CV data: a local portal only");

  test("form, send, generator link, PDF, change request note, revised PDF, approve; then Video Highlights opens", async ({ browser }) => {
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
    // Issue #695: the Generate & Upload CV card shows the link (Copy, Open) and the upload, and the admin cannot approve it before an upload. No Regenerate, no menu.
    const url = await expectGeneratorLink(admin);
    await expect(admin.getByRole("button", { name: "Approve" })).toHaveCount(0);
    await expect(admin.getByRole("button", { name: "More CV actions" })).toHaveCount(0);
    // The photo in the link is the public copy of the form photo and loads with no cookie and no session.
    const photo = (JSON.parse(new URL(url).searchParams.get("cv")!) as { personal: { photo: string } }).personal.photo;
    expect(photo).toMatch(/\/cv-photos\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/);
    const anonymous = await pwRequest.newContext();
    const loaded = await anonymous.get(new URL(new URL(photo).pathname, admin.url()).toString());
    expect(loaded.status()).toBe(200);
    expect(loaded.headers()["content-type"]).toBe("image/jpeg");
    await anonymous.dispose();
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

    // The admin sees the note first, then the same link and upload; the link shows in For Revision too, and the upload is the only way out.
    await admin.reload();
    await expect(admin.getByRole("status").filter({ hasText: "The player asked for a change" }).getByText("Change my position to LB.")).toBeVisible();
    await expectGeneratorLink(admin);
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
