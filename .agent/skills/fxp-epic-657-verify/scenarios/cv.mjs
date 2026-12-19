// #653, #654 and #655: the CV loop on the real pages. The player fills the CV form and sends it; the admin opens the generator (a stub page answers its address), uploads the PDF; the player gets the
// in-app notice, asks for a change, the admin uploads again; an invited player and a guardian get theirs. The generator's own page is never loaded: Playwright answers its (made-up) address.
import { GENERATOR_URL, accountId, contactId, textPdf } from "../lib.mjs";
import { openSession, quote, short, textOf, visit } from "../harness.mjs";

export const scene = { id: "cv", scopes: ["653", "654", "655", "signed-out"], rows: [
  "653-ac1", "653-ac2", "653-ac3", "653-ac4", "654-ac1", "654-ac2", "654-ac3", "654-ac4", "655-ac1", "655-ac2", "655-ac3", "655-ac4", "655-ac5"] };

const GENERATOR_HOST = new URL(GENERATOR_URL).hostname, GENERATOR_ORIGIN = new URL(GENERATOR_URL).origin; // futxperform.com: the handoff only talks to that origin
/** The first bytes of a JPEG: the portal reads the type from them. */
const JPEG_STUB = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
const ABOUT = "Left-footed centre back who wins the first ball, steps into midfield with the ball and organises the back line. Comfortable in a back three or four. Looking for regular senior minutes abroad with a club that plays out from the back and trusts young players.";
const STUB_PAGE = `<!doctype html><html><body><p id="state">waiting</p><script>
  window.received = [];
  window.addEventListener("message", event => { window.received.push({ origin: event.origin, data: event.data }); document.getElementById("state").textContent = "token"; });
  setTimeout(() => { if (window.opener) window.opener.postMessage({ type: "cv-ready" }, "*"); }, 300);
</script></body></html>`;

/** Opens the bell for an Ardia shot (the button's name starts with Notifications; Ardia's name match is not used for it). Opens a list only. */
const BELL_OPEN = `document.querySelector('button[aria-label^="Notifications"]')?.click()`;
const notices = (d1, slot, kind) => d1.read(`SELECT kind, title, body, href, read_at FROM notifications WHERE account_id = ${quote(accountId(slot))}${kind ? ` AND kind = ${quote(kind)}` : ""} ORDER BY created_at`);
const cvRow = (d1, slot) => d1.read(`SELECT status, source FROM player_cvs WHERE contact_id = ${quote(contactId(slot))}`)[0];

/** The player picks an option in a picker, ticks it and closes the picker. */
async function pick(page, picker, option) {
  await page.getByRole("button", { name: picker }).click();
  await page.getByText(option, { exact: true }).click();
  await page.keyboard.press("Escape");
}

/** The player fills the CV form the way a player does and presses Send to team. */
async function fillAndSend(page) {
  await page.getByRole("button", { name: /Start blank/ }).click();
  await page.getByRole("textbox", { name: "Full name *" }).waitFor({ timeout: 30_000 });
  await pick(page, /^Position \*/, "Centre Back (CB)");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "me.jpg", mimeType: "image/jpeg", buffer: JPEG_STUB });
  await page.getByRole("button", { name: "Your CV photo" }).waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: /^Date of birth \*/ }).click();
  await page.locator("select", { has: page.locator("option", { hasText: "2008" }) }).selectOption("2008");
  await page.locator("select", { has: page.locator("option", { hasText: "March" }) }).selectOption({ label: "March" });
  await page.getByRole("button", { name: /(^|\D)14(\D|$)/ }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("textbox", { name: "Place of birth *" }).fill("Manila");
  await pick(page, /^Passports \*/, "Philippines");
  await page.getByRole("textbox", { name: "Height, centimetres" }).fill("182");
  await page.getByRole("textbox", { name: "Weight, kilograms" }).fill("68");
  await page.getByRole("textbox", { name: "Phone *" }).fill("+63 900 111 2222");
  await page.getByRole("textbox", { name: "Club *" }).fill("FC One");
  await page.getByRole("textbox", { name: "Country or division *" }).fill("Philippines");
  await page.getByRole("textbox", { name: "Years *" }).fill("2022 to 2024");
  await page.getByRole("textbox", { name: "Language *" }).fill("English");
  await page.getByRole("combobox", { name: /^Level \*/ }).click();
  await page.getByRole("option", { name: "Native" }).click();
  await page.getByRole("textbox", { name: /^About me \*/ }).fill(ABOUT);
  await page.getByRole("combobox", { name: /^Preferred foot \*/ }).click();
  await page.getByRole("option", { name: "Right" }).click();
  await page.getByRole("button", { name: "Send to team" }).click();
  await page.locator("#main").getByText("The team is preparing your CV.").waitFor({ timeout: 30_000 });
}

/** Open CV Generator: the stub page answers the generator's address, the click opens it, the token comes by postMessage. Answers what the tab received, its address, and the token route's status. */
async function handoff(admin) {
  const { context, page } = admin;
  // Every request to the generator's host is answered here, whatever it asks for: nothing reaches the real site.
  if (!context.e657Generator) { context.e657Generator = true; await context.route(url => url.hostname === GENERATOR_HOST, route => route.fulfill({ status: 200, contentType: "text/html", body: STUB_PAGE })); }
  const tokenResponse = page.waitForResponse(res => /\/generator-token$/.test(res.url()), { timeout: 30_000 });
  const [tab] = await Promise.all([context.waitForEvent("page"), page.getByRole("button", { name: "Open CV Generator" }).click()]);
  await tab.locator("#state").filter({ hasText: "token" }).waitFor({ timeout: 20_000 });
  const received = await tab.evaluate(() => window.received), url = tab.url();
  await tab.close();
  return { received, url, tokenStatus: (await tokenResponse).status() };
}

/** Chooses the PDF, ticks the height flag when the page asks for it and presses Upload PDF. Answers the upload request's URL and whether the page said Saved. */
async function upload(admin, name, { double = false } = {}) {
  const { page } = admin;
  await page.locator('input[type="file"]').setInputFiles({ name, mimeType: "application/pdf", buffer: textPdf([`E657 Verify CV ${name}`, "Throwaway CV of the e657verify check."]) });
  const tick = page.getByRole("checkbox", { name: /checked the height flag/ });
  if (await tick.count()) await tick.check();
  const sent = page.waitForRequest(req => /\/api\/cv-review\/[^/]+\/file/.test(req.url()) && req.method() === "POST", { timeout: 30_000 });
  const button = page.getByRole("button", { name: "Upload PDF" });
  if (double) await button.dblclick(); else await button.click();
  const request = await sent;
  const saved = await page.getByText(/Saved/).first().waitFor({ timeout: 30_000 }).then(() => true).catch(() => false);
  return { url: request.url(), saved, request };
}

export async function run(ctx) {
  const { d1 } = ctx, ann = contactId("ann"), review = `/cv-review/${ann}`;
  const admin = await openSession(ctx, { as: "admin", scopes: ctx.scopes });
  const player = await openSession(ctx, { as: "ann", scopes: ctx.scopes });
  const facts = {};

  // ---- the player fills the form and sends it: the CV is For Review ----
  try {
    await visit(player, "/player/home?step=cv");
    await fillAndSend(player.page);
    facts.sent = true;
  } catch (error) { facts.sent = false; facts.sentError = short(error); }
  const status = () => cvRow(d1, "ann")?.status;

  // ---- #653 AC1, AC4: the admin's page for a CV in For Review ----
  {
    const parts = [{ label: "the player sent the CV form (D1: For Review)", ok: facts.sent && status() === "for_review", note: facts.sentError ?? `status ${status()}` }];
    try {
      await visit(admin, review);
      const page = admin.page, steps = page.getByRole("list", { name: "CV Generator steps" }).getByRole("listitem");
      const texts = await steps.allInnerTexts();
      parts.push({ label: "steps 1 and 2 are Open CV Generator and Upload the generated PDF, in that order", ok: texts.length === 2 && /Open CV Generator/.test(texts[0]) && /Upload the generated PDF/.test(texts[1]), note: texts.map(text => text.replace(/\s+/g, " ").slice(0, 40)).join(" | ") });
      const names = await page.locator("main").evaluate(main => [...main.querySelectorAll("button, a[href]")].map(el => (el.innerText || el.getAttribute("aria-label") || "").trim().replace(/\s+/g, " ")).filter(Boolean));
      const at = names.indexOf("Open CV Generator"), up = names.indexOf("Upload PDF");
      parts.push({ label: "no other action sits above Open CV Generator, and Upload PDF follows it", ok: at >= 0 && up > at && names.slice(0, at).every(name => /^(More CV actions|Open Player Detail)$/.test(name)), note: `above: ${names.slice(0, at).join(", ").slice(0, 80) || "nothing"}` });
      parts.push({ label: "no Approve button (the admin cannot approve before an upload)", ok: (await page.getByRole("button", { name: "Approve" }).count()) === 0 });
      const regenerate = { main: await page.getByRole("button", { name: "Regenerate CV" }).count() };
      await page.getByRole("button", { name: "More CV actions" }).click();
      regenerate.menu = await page.getByRole("menuitem", { name: "Regenerate CV" }).count();
      await page.keyboard.press("Escape");
      parts.push({ label: "Regenerate CV is only in the More CV actions menu", ok: regenerate.main === 0 && regenerate.menu === 1, note: `main ${regenerate.main}, menu ${regenerate.menu}` });
      const shots = [...await ctx.ev.shot({ issue: "653", label: "admin-for-review", as: "admin", path: review, full: true }),
        ...await ctx.ev.shot({ issue: "653", label: "admin-more-actions", as: "admin", path: review, steps: [{ click: { role: "button", name: "More CV actions" } }] })];
      ctx.row("653-ac1", parts.filter(part => !/Regenerate/.test(part.label)), shots.slice(0, 4));
      ctx.row("653-ac4", [parts[0], parts.at(-1)], shots.slice(4));
    } catch (error) { ctx.row("653-ac1", [...parts, { label: "the review page was read", ok: false, note: short(error) }], []); }
  }

  // ---- #653 AC2: Open CV Generator ----
  {
    const parts = [];
    try {
      await visit(admin, review);
      const shot = await handoff(admin);
      const token = shot.received[0]?.data?.token ?? "";
      parts.push({ label: "the token route answered 200", ok: shot.tokenStatus === 200, note: `HTTP ${shot.tokenStatus}` });
      parts.push({ label: "the generator tab got the token once, by message", ok: shot.received.length === 1 && shot.received[0].data?.type === "cv-token" && token.length > 20 });
      parts.push({ label: "the token is never in the address", ok: /#portal-launch$/.test(shot.url) && !!token && !shot.url.includes(token), note: shot.url.replace(/[?#].*$/, "") });
      const data = await admin.api("POST", "/api/cv-generator/data", { token }, { origin: GENERATOR_ORIGIN });
      const text = JSON.stringify(data.json ?? {});
      parts.push({ label: "the generator data holds the player's answers", ok: data.status === 200 && /E657 Verify Ann/.test(text) && /Philippines/.test(text) && /Manila/.test(text), note: `HTTP ${data.status}, keys ${Object.keys(data.json ?? {}).join(",").slice(0, 80)}` });
      const photo = data.json?.photo, answers = d1.read(`SELECT submitted_answers AS a FROM player_cv_answers WHERE contact_id = ${quote(ann)}`)[0]?.a ?? "";
      const fetched = typeof photo === "string" && /\/api\/cv-generator\/photo\/[0-9a-f]+\?sig=/.test(photo) ? await admin.api("GET", new URL(photo).pathname + new URL(photo).search) : null;
      parts.push({ label: "and the photo, as a signed address that serves the photo", ok: fetched?.status === 200, note: `D1 photoFileId ${/"photoFileId":"[^"]+"/.test(answers) ? "set" : "missing"}, payload photo ${photo === null ? "null" : typeof photo === "string" ? "a signed address" : "absent"}, fetch ${fetched ? `HTTP ${fetched.status}` : "not tried"}` });
      const again = await admin.api("POST", "/api/cv-generator/data", { token }, { origin: GENERATOR_ORIGIN });
      parts.push({ label: "the token works once (a second redeem answers 401)", ok: again.status === 401, note: `HTTP ${again.status}` });
    } catch (error) { parts.push({ label: "the generator handoff ran", ok: false, note: short(error) }); }
    ctx.row("653-ac2", parts, []);
  }

  // ---- #653 AC3 and #655 AC5: Upload PDF (a double click, then a retry of the same upload) ----
  let firstUpload = null;
  {
    const parts = [], dup = [];
    try {
      await visit(admin, review);
      firstUpload = await upload(admin, "made-1.pdf", { double: true });
      const after = status();
      parts.push({ label: "Upload PDF saved (the page says Saved)", ok: firstUpload.saved });
      parts.push({ label: "the CV is Sent to Player (D1: ready_for_player)", ok: after === "ready_for_player", note: `status ${after}` });
      await visit(admin, review);
      parts.push({ label: "after a full reload the page shows Sent to Player", ok: /Sent to Player/.test(await textOf(admin.page)) });
      const mail = notices(d1, "ann", "cv_ready");
      parts.push({ label: "the player got one in-app notice Your CV is ready to review", ok: mail.length === 1 && /^Your CV is ready to (review|check)$/.test(mail[0].title), note: `${mail.length} notices` });
      dup.push({ label: "a double click on Upload PDF made one notice", ok: mail.length === 1, note: `${mail.length} cv_ready notices` });
      // The same upload again (a retry): the page's own request, repeated as it was sent.
      const body = firstUpload.request.postDataBuffer();
      const retry = await admin.api("POST", new URL(firstUpload.url).pathname + new URL(firstUpload.url).search, { raw: body, type: firstUpload.request.headers()["content-type"] });
      const mail2 = notices(d1, "ann", "cv_ready");
      dup.push({ label: "a retry of the same upload (refused or ignored) made no second notice", ok: mail2.length === 1 && status() === "ready_for_player", note: `HTTP ${retry.status}, ${mail2.length} notices` });
    } catch (error) { parts.push({ label: "the upload ran", ok: false, note: short(error) }); }
    const shots = await ctx.ev.shot({ issue: "653", label: "admin-sent-to-player", as: "admin", path: review, full: true });
    ctx.row("653-ac3", parts, shots);
    ctx.row("655-ac5", dup, []);
  }

  // ---- #655 AC1 and AC4: the player's bell and the guardian's bell ----
  for (const [id, slot, who] of [["655-ac1", "ann", "the player"], ["655-ac4", "gus", "the guardian"]]) {
    const parts = [];
    try {
      const session = slot === "ann" ? player : await openSession(ctx, { as: "gus", scopes: ctx.scopes });
      await visit(session, "/player/profile");
      const bell = session.page.getByRole("button", { name: /^Notifications/ }).first();
      await bell.waitFor({ timeout: 30_000 });
      const label = await bell.getAttribute("aria-label");
      parts.push({ label: `${who}'s bell says 1 unread`, ok: /1 unread/i.test(label ?? ""), note: label ?? "no bell" });
      await bell.click();
      const card = session.page.getByRole("dialog", { name: "Notifications" }).or(session.page.locator(".fxp-bell__card")).first();
      const item = card.getByRole("link", { name: /Your CV is ready to review/ }).first();
      await item.waitFor({ timeout: 15_000 });
      parts.push({ label: "it lists Your CV is ready to review", ok: true });
      await item.click();
      await session.page.waitForURL(url => /^\/player\/home$/.test(url.pathname), { timeout: 20_000 }).catch(() => undefined);
      await session.page.waitForLoadState("domcontentloaded");
      const to = new URL(session.page.url()), stored = notices(d1, "ann", "cv_ready")[0];
      parts.push({ label: "opening it goes to the CV card", ok: /^\/player\/home$/.test(to.pathname) && /step=cv/.test(to.search) && stored?.href === "/player/home?step=cv", note: `${to.pathname}${to.search}` });
      if (slot === "gus") {
        // A guardian's bell shows the child's one notice (the row is the child's); what the guardian reads is the guardian's own state (guardian_notice_reads), never the child's read_at.
        const reads = d1.read(`SELECT COUNT(*) AS n FROM guardian_notice_reads WHERE parent_account_id = ${quote(accountId("gus"))} AND notification_id IN (SELECT id FROM notifications WHERE account_id = ${quote(accountId("ann"))} AND kind = 'cv_ready')`)[0]?.n;
        parts.push({ label: "D1: the notice is the child's one row, and the guardian's read of it is the guardian's own (guardian_notice_reads)", ok: notices(d1, "ann", "cv_ready").length === 1 && reads === 1, note: `${notices(d1, "ann", "cv_ready").length} child notice, ${reads} guardian read` });
      }
    } catch (error) { parts.push({ label: "the bell was read", ok: false, note: short(error) }); }
    ctx.row(id, parts, await ctx.ev.shot({ issue: "655", label: `bell-${slot}`, as: slot, path: "/player/profile", steps: [{ eval: BELL_OPEN }, { wait: 1500 }] }));
  }

  // ---- #654 AC1: the player asks for a change ----
  {
    const parts = [];
    try {
      await visit(player, "/player/home?step=cv");
      await player.page.getByRole("button", { name: "Ask for a change" }).click();
      await player.page.getByRole("textbox").last().fill("Change my position to LB.");
      await player.page.getByRole("button", { name: "Send" }).click();
      await player.page.getByText("The team is updating your CV.").waitFor({ timeout: 30_000 });
      parts.push({ label: "the player card says The team is updating your CV", ok: true });
      parts.push({ label: "the CV is For Revision (D1)", ok: status() === "revision_requested", note: `status ${status()}` });
      const card = await player.page.locator("#main").innerText();
      parts.push({ label: "the card shows no form and no way to send again", ok: !/Edit your answers/.test(card) && (await player.page.getByRole("button", { name: /Send to team|Ask for a change/ }).count()) === 0 });
      const admins = d1.read(`SELECT n.title, n.body FROM notifications n JOIN account a ON a.id = n.account_id WHERE n.kind = 'cv_change_request' AND a.role = 'admin' AND n.title LIKE '%E657 Verify Ann%'`);
      parts.push({ label: "the admin got a cv_change_request notice naming the player", ok: admins.length >= 1, note: `${admins.length} notices` });
      const note = d1.read(`SELECT note FROM player_cv_events WHERE contact_id = ${quote(ann)} AND to_status = 'revision_requested' ORDER BY rowid DESC LIMIT 1`)[0]?.note;
      parts.push({ label: "the history keeps the note", ok: note === "Change my position to LB.", note: String(note).slice(0, 40) });
    } catch (error) { parts.push({ label: "the change request ran", ok: false, note: short(error) }); }
    ctx.row("654-ac1", parts, await ctx.ev.shot({ issue: "654", label: "player-for-revision", as: "ann", path: "/player/home?step=cv" }));
  }

  // ---- #654 AC2: the admin's page in For Revision ----
  {
    const parts = [];
    try {
      await visit(admin, review);
      const page = admin.page;
      parts.push({ label: "the page shows the player's note", ok: (await page.getByRole("status").filter({ hasText: "The player asked for a change" }).getByText("Change my position to LB.").count()) > 0 });
      const texts = await page.getByRole("list", { name: "CV Generator steps" }).getByRole("listitem").allInnerTexts();
      parts.push({ label: "then Open CV Generator and Upload the generated PDF", ok: texts.length === 2 && /Open CV Generator/.test(texts[0]) && /Upload the generated PDF/.test(texts[1]) });
      const shot = await handoff(admin);
      parts.push({ label: "the generator gets its token in For Revision too (the route answers 200)", ok: shot.tokenStatus === 200 && shot.received.length === 1, note: `HTTP ${shot.tokenStatus}` });
    } catch (error) { parts.push({ label: "the For Revision page was read", ok: false, note: short(error) }); }
    ctx.row("654-ac2", parts, await ctx.ev.shot({ issue: "654", label: "admin-for-revision", as: "admin", path: review, full: true }));
  }

  // ---- #654 AC4: the player can no longer send the CV from For Revision ----
  {
    const parts = [];
    try {
      const got = await player.api("GET", "/api/player/cv/answers");
      const revision = got.json?.revision;
      const edit = await player.api("PUT", "/api/player/cv/answers", { answers: got.json?.answers ?? {}, revision });
      const submit = await player.api("POST", "/api/player/cv/answers/submit", { revision });
      parts.push({ label: "editing the answers from For Revision answers 409", ok: edit.status === 409, note: `HTTP ${edit.status}` });
      parts.push({ label: "sending them again answers 409", ok: submit.status === 409, note: `HTTP ${submit.status}` });
      parts.push({ label: "the status is unchanged (For Revision)", ok: status() === "revision_requested", note: `status ${status()}` });
    } catch (error) { parts.push({ label: "the refusals ran", ok: false, note: short(error) }); }
    ctx.row("654-ac4", parts, []);
  }

  // ---- #654 AC3 and #655 AC3: the second upload ----
  {
    const parts = [], revised = [];
    try {
      await visit(admin, review);
      await upload(admin, "made-2.pdf", { double: true });
      parts.push({ label: "the CV is Sent to Player again (D1)", ok: status() === "ready_for_player", note: `status ${status()}` });
      const mail = notices(d1, "ann", "cv_revised");
      parts.push({ label: "the player got the cv_revised notice (one)", ok: mail.length === 1 && mail[0].title === "Your revised CV is ready", note: `${mail.length} notices` });
      revised.push({ label: "an upload in For Revision gave one cv_revised notice", ok: mail.length === 1, note: `${mail.length} notices` });
      parts.push({ label: "the notice does not mention the form", ok: mail.length === 1 && !/form/i.test(`${mail[0].title} ${mail[0].body ?? ""}`), note: `${mail[0]?.title}: ${mail[0]?.body}`.slice(0, 90) });
      await visit(player, "/player/home?step=cv");
      const card = await player.page.locator("#main").innerText();
      parts.push({ label: "the card offers the player the CV to approve or to ask for another change", ok: (await player.page.getByRole("button", { name: /Approve/ }).count()) > 0 && (await player.page.getByRole("button", { name: "Ask for a change" }).count()) > 0, note: "Approve, Ask for a change" });
      parts.push({ label: "the card offers no form to edit or send again", ok: (await player.page.getByRole("heading", { name: "Edit your answers" }).count()) === 0 && (await player.page.getByRole("button", { name: "Send to team" }).count()) === 0, note: card.replace(/\s+/g, " ").slice(0, 90) });
    } catch (error) { parts.push({ label: "the second upload ran", ok: false, note: short(error) }); }
    ctx.row("654-ac3", parts, await ctx.ev.shot({ issue: "654", label: "player-revised", as: "ann", path: "/player/home?step=cv" }));
    ctx.row("655-ac3", revised, []);
  }

  // ---- #655 AC2: an invited player with no password ----
  {
    const parts = [], dee = contactId("dee");
    try {
      await visit(admin, `/cv-review/${dee}`);
      await upload(admin, "made-dee.pdf");
      const stored = notices(d1, "dee", "cv_ready");
      parts.push({ label: "the upload stored the notice for the invited player (no password yet)", ok: stored.length === 1 && cvRow(d1, "dee")?.status === "ready_for_player", note: `${stored.length} notices` });
      const invited = await openSession(ctx, { as: null, scopes: ctx.scopes });
      await visit(invited, `/accept-invite?token=${ctx.resetToken}`);
      await invited.page.getByLabel("New password", { exact: true }).fill(ctx.creds.dee.password);
      await invited.page.getByLabel("Confirm password").fill(ctx.creds.dee.password);
      await invited.page.getByRole("button", { name: /^set password$/i }).click();
      await invited.page.waitForURL(url => /^\/player\//.test(url.pathname), { timeout: 30_000 }).catch(() => undefined);
      parts.push({ label: "setting a password on the activation link signs the player in and opens the player page", ok: /^\/player\//.test(new URL(invited.page.url()).pathname), note: new URL(invited.page.url()).pathname });
      await visit(invited, "/player/profile");
      const bell = invited.page.getByRole("button", { name: /^Notifications/ }).first();
      await bell.waitFor({ timeout: 30_000 });
      parts.push({ label: "the bell then shows the notice", ok: /1 unread/i.test((await bell.getAttribute("aria-label")) ?? ""), note: (await bell.getAttribute("aria-label")) ?? "" });
    } catch (error) { parts.push({ label: "the invited player's path ran", ok: false, note: short(error) }); }
    ctx.row("655-ac2", parts, []);
  }
}
