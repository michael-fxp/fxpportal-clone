// #652: Players > Import from GHL has a card, Switch CV links to the portal. Preview reads only; Update (25 players a press) writes the hosted link to the GHL CV Link and keeps the old link in an audit row.
// Never against a real GHL: the first part runs on the server as it is (GHL on a dead port, read-only); the second part (local only) restarts the dev server on a loopback GHL stub that this run owns,
// so every write has one possible destination, the stub. On staging only Preview and the refusals run: Update is refused there by design (AC5).
import { join } from "node:path";
import { PREFIX, mayPressUpdate, textPdf } from "../lib.mjs";
import { freePort, ghlEventsSince, logSize, openSession, quote, r2Put, short, startGhlStub, startServer, visit } from "../harness.mjs";

export const scene = { id: "652", scopes: ["652"], rows: ["652-ac1", "652-ac2", "652-ac3", "652-ac4", "652-ac5", "652-ac6"] };

const CARD = "Switch CV links to the portal";
const PATH = "/players/import";
/** Presses Preview of the card (Ardia: the page also has a Preview seed button, so the click is made inside the card). Reads only. */
const PRESS_PREVIEW = `(() => { let el = [...document.querySelectorAll("h1,h2,h3,h4")].find(node => node.textContent.trim() === ${JSON.stringify(CARD)}); while (el) { const button = [...el.querySelectorAll("button")].find(node => node.textContent.trim() === "Preview"); if (button) { button.click(); return "pressed"; } el = el.parentElement; } return "no card"; })()`;

const linksOf = (d1, players) => Object.fromEntries(d1.read(`SELECT contact_id, json_extract(list_json, '$.cvUrl') AS link FROM player_contacts WHERE contact_id IN (${players.map(item => quote(item.contactId)).join(",")})`).map(row => [row.contact_id, row.link ?? ""]));
const switchedRows = d1 => d1.read(`SELECT metadata_json FROM audit_events WHERE action = 'cv.link_switched' AND metadata_json LIKE '%${PREFIX}%'`).map(row => JSON.parse(row.metadata_json));
const editedRows = (d1, players, since) => d1.read(`SELECT COUNT(*) AS n FROM audit_events WHERE action = 'player.edited' AND datetime(created_at) >= datetime(${quote(since)}) AND EXISTS (SELECT 1 FROM (VALUES ${players.map(item => `(${quote(`%${item.contactId}%`)})`).join(",")}) WHERE metadata_json LIKE column1)`)[0]?.n ?? 0;

/** The card of a page: the innermost block that holds the heading and the Update button. */
async function card(session) {
  const page = session.page, heading = page.getByRole("heading", { name: CARD });
  await heading.waitFor({ timeout: 30_000 });
  return page.locator("section, article, div").filter({ has: heading }).filter({ has: page.getByRole("button", { name: "Update", exact: true }) }).last();
}
/** Opens every "Show all (n more)" of the card, so a long list is complete. */
async function showAll(box) { for (let i = 0; i < 6; i += 1) { const more = box.getByRole("button", { name: /^Show all/ }).first(); if (!(await more.count())) return; await more.click(); } }
/** Presses Preview and answers the route's JSON and the card's text. */
async function preview(session, box) {
  const answer = session.page.waitForResponse(res => /\/api\/players\/import\/cv-links$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
  await box.getByRole("button", { name: "Preview", exact: true }).click();
  const res = await answer, json = await res.json().catch(() => null);
  await box.getByText(/Preview only, nothing changed/).waitFor({ timeout: 30_000 });
  await showAll(box);
  return { status: res.status(), json, text: (await box.innerText()).replace(/\s+/g, " ") };
}
/** Presses Update and its confirm. Answers the route's status and JSON and the card's (or the dialog's) text. */
async function update(session, box) {
  const page = session.page, answer = page.waitForResponse(res => /\/api\/players\/import\/cv-links$/.test(res.url()) && res.request().method() === "POST", { timeout: 120_000 });
  await box.getByRole("button", { name: "Update", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ timeout: 15_000 });
  await dialog.getByRole("button", { name: "Update", exact: true }).click();
  const res = await answer, json = await res.json().catch(() => null);
  if (res.status() === 200) { await dialog.waitFor({ state: "detached", timeout: 30_000 }); await showAll(box); return { status: 200, json, text: (await box.innerText()).replace(/\s+/g, " ") }; }
  await page.waitForTimeout(800);
  const text = (await dialog.innerText().catch(() => "")).replace(/\s+/g, " ");
  await page.keyboard.press("Escape");
  return { status: res.status(), json, text };
}
/** The skip group a player's name sits under (the paragraph before its list), "" when it is not listed. */
const groupOf = (box, name) => box.locator("li", { hasText: name }).first().evaluate(item => { const list = item.closest("ul"); return (list?.previousElementSibling?.textContent ?? "").trim(); }).catch(() => "");

export async function run(ctx) {
  const { d1 } = ctx, players = ctx.fixtures.cvlinks, by = slot => players.find(item => item.slot === slot), nameOf = item => `${item.first} ${item.last}`;
  const portal = players.filter(item => item.cv === "portal"), seeded = linksOf(d1, players);
  // Precondition by hand: the three approved CVs have their PDFs in storage (the hosted link only shows a CV whose file is there).
  for (const item of portal) r2Put(ctx.target, item.fileKey, textPdf([`E657 Verify CV ${item.slot}`, "Throwaway CV of the e657verify check."]), { yes: ctx.opts.yes });
  const admin = await openSession(ctx, { as: "admin", scopes: ["652"] });

  // ---- phase A: the server as it is (read-only) ----
  let first = null, refused = null;
  try {
    await visit(admin, PATH);
    const box = await card(admin);
    const logFrom = ctx.server ? logSize(ctx.server.logPath) : null;
    first = await preview(admin, box);
    // Nit 1: on a local server, what the server logged while Preview ran: no GHL write, not even a skipped one.
    if (logFrom !== null) { await new Promise(done => setTimeout(done, 1500)); first.ghlLogged = ghlEventsSince(ctx.server.logPath, logFrom); }
    // Update is pressed only on a server whose Preview said writes are not allowed. On staging the switch of #329 can make GHL (the production location) writable: then no press is made.
    refused = mayPressUpdate(first.json) ? await update(admin, box) : { error: "Update not pressed: Preview did not say that writes are refused here" };
  } catch (error) { first ??= { error: short(error) }; refused ??= { error: short(error) }; }

  // AC1: Preview
  {
    const json = first?.json, parts = [];
    if (!json) parts.push({ label: "Preview answered", ok: false, note: first?.error ?? `HTTP ${first?.status}` });
    else {
      const next = json.next ?? [], listed = portal.filter(item => next.some(row => row.contactId === item.contactId));
      parts.push({ label: "Preview answered 200 and is a dry run", ok: first.status === 200 && json.dryRun === true });
      parts.push({ label: "the 3 players with an approved portal CV and a Drive link will change", ok: json.toSwitch <= 25 ? listed.length === 3 : json.toSwitch >= 3, note: json.toSwitch <= 25 ? `${listed.length} of 3 listed, ${json.toSwitch} will change in all` : `${json.toSwitch} will change in all (the answer lists the first 25 only)` });
      parts.push({ label: "each is listed with the Drive link it has now (its host)", ok: json.toSwitch > 25 || listed.every(item => next.find(row => row.contactId === item.contactId)?.from === item.link), note: "drive.google.com" });
      const none = json.skips?.find(row => row.contactId === by("cvn").contactId), legacy = json.skips?.find(row => row.contactId === by("cvl").contactId);
      parts.push({ label: "the player with no portal CV is skipped, with the reason no portal CV", ok: none?.reason === "no_portal_cv", note: `reason ${none?.reason ?? "not listed"}` });
      parts.push({ label: "the card says what Preview found (Preview only, nothing changed; N players would change; Skipped: N)", ok: /Preview only, nothing changed: \d+ players? would change\. Skipped: \d+/.test(first.text), note: (first.text.match(/Preview only[^.]*\.[^.]*\./)?.[0] ?? "").slice(0, 130) });
      if (json.toSwitch <= 25) parts.push({ label: "the card lists the 3 players by name", ok: portal.every(item => first.text.includes(nameOf(item))) });
      const after = linksOf(d1, players), changed = players.filter(item => after[item.contactId] !== seeded[item.contactId]);
      parts.push({ label: "nothing is written: the 5 players' links in D1 are as seeded, and there are no cv.link_switched audit rows", ok: !changed.length && switchedRows(d1).length === 0, note: `${changed.length} links changed, ${switchedRows(d1).length} audit rows` });
      parts.push(ctx.server
        ? { label: "GHL is untouched: Preview is a dry run and the server's log has no GHL write (not even a skipped one) while it ran", ok: json.dryRun === true && first.ghlLogged?.length === 0, note: first.ghlLogged ? `${first.ghlLogged.length} GHL write lines in the server log` : "the server log was not read" }
        : { label: "GHL is untouched: Preview is a dry run and says writes are refused here (this run has no server log to read)", ok: json.dryRun === true && json.writes?.allowed === false });
    }
    ctx.row("652-ac1", parts, await ctx.ev.shot({ issue: "652", label: "preview", as: "admin", path: PATH, full: true, steps: [{ eval: PRESS_PREVIEW }, { wait: 4000 }] }));
  }

  // AC4: the legacy player is skipped with the reason "no partner copy"
  {
    const json = first?.json, parts = [], legacy = json?.skips?.find(row => row.contactId === by("cvl").contactId);
    parts.push({ label: "the player whose hosted link shows CV not available (approved CV, no confirmed partner copy) is skipped", ok: legacy?.reason === "no_partner_copy", note: `reason ${legacy?.reason ?? "not listed"}` });
    try {
      const group = await groupOf(await card(admin), nameOf(by("cvl")));
      parts.push({ label: "the card lists that player under the reason no partner copy", ok: /partner copy/i.test(group), note: group.slice(0, 60) || "not listed" });
    } catch (error) { parts.push({ label: "the card's list was read", ok: false, note: short(error) }); }
    parts.push({ label: "and that player is not in the list of players who will change", ok: !(json?.next ?? []).some(row => row.contactId === by("cvl").contactId) });
    ctx.row("652-ac4", parts, []);
  }

  // AC5: read-only (the default local server, and staging): Update is refused, nothing is written, the card says so
  {
    const parts = [], json = first?.json;
    parts.push({ label: "Preview says Update is off here (writes not allowed), and still lists the players", ok: json?.writes?.allowed === false && /read.only|staging/.test(String(json?.writes?.reason ?? "")) && (json?.toSwitch ?? 0) >= 3, note: `writes ${JSON.stringify(json?.writes ?? null)}`.slice(0, 120) });
    parts.push({ label: "the card shows the refusal under Preview", ok: json?.writes?.allowed === false && /GHL|read.only|staging/i.test(first?.text ?? ""), note: (first?.text.match(/Preview only.*$/)?.[0] ?? "").slice(-150) });
    parts.push({ label: "Update answers 409 and the confirm dialog shows why", ok: refused?.status === 409 && (refused.text ?? "").length > 20, note: refused?.error ?? `HTTP ${refused?.status}: ${(refused?.json?.error ?? refused?.text ?? "").slice(0, 110)}` });
    const after = linksOf(d1, players);
    parts.push({ label: "no write happened: the links in D1 are as seeded and no cv.link_switched row exists", ok: players.every(item => after[item.contactId] === seeded[item.contactId]) && switchedRows(d1).length === 0 });
    ctx.row("652-ac5", parts, []);
  }

  // AC6: only admins
  {
    const parts = [];
    for (const [slot, who] of [["staff", "a staff account"], ["closer", "a closer"]]) {
      try {
        const session = await openSession(ctx, { as: slot, scopes: ["652"] });
        await visit(session, PATH);
        const path = new URL(session.page.url()).pathname, headings = await session.page.getByRole("heading", { name: CARD }).count();
        const denied = await session.api("POST", "/api/players/import/cv-links", { dryRun: true });
        parts.push({ label: `${who} has no card (the page is not the import page)`, ok: headings === 0 && path !== PATH, note: `ended on ${path}` });
        parts.push({ label: `${who} gets a refusal from the route`, ok: denied.status === 403, note: `HTTP ${denied.status}` });
        await session.close();
      } catch (error) { parts.push({ label: `${who} was checked`, ok: false, note: short(error) }); }
    }
    ctx.row("652-ac6", parts, []);
  }

  // ---- phase B (local only): the dev server on a loopback GHL stub that this run owns ----
  if (ctx.target !== "local") return;
  if (!ctx.server) { for (const id of ["652-ac2", "652-ac3"]) ctx.skip(id, "Update needs this run's own dev server on a GHL stub: run without --reuse-server"); return; }
  const stubPort = await freePort();
  const stub = await startGhlStub({ port: stubPort, contacts: players.map(item => ({ id: item.contactId, first: item.first, last: item.last, email: item.email, link: item.link })) });
  const origin = `http://127.0.0.1:${ctx.opts.port}`;
  try {
    for (const session of ctx.sessions) await session.close().catch(() => undefined); // pages of the old server would log their dropped hot-reload sockets
    console.error(`- restarting the dev server on 127.0.0.1:${ctx.opts.port} with GHL on a stub at 127.0.0.1:${stubPort} (writes can only reach the stub)`);
    await ctx.server.stop();
    ctx.server = await startServer({ port: ctx.opts.port, mode: "stub", stubPort, logPath: join(ctx.out, "server-stub.log"), step: message => console.error(`- ${message}`) });
    ctx.base = origin; ctx.cookieJar = new Map();
    const desk = await openSession(ctx, { as: "admin", width: 1440, scopes: ["652"] }), phone = await openSession(ctx, { as: "admin", width: 390, scopes: ["652"] });
    const wanted = Object.fromEntries(portal.map(item => [item.contactId, `${origin}/cv/${item.contactId}`]));
    const parts2 = [], parts3 = [], shots = [];
    try {
      await visit(desk, PATH);
      const box = await card(desk);
      const dry = await preview(desk, box);
      parts2.push({ label: "in write mode Preview says Update may write (writes allowed) and lists the 3 players", ok: dry.json?.writes?.allowed === true && dry.json?.toSwitch >= 3, note: `writes ${JSON.stringify(dry.json?.writes ?? null)}, ${dry.json?.toSwitch} to switch` });
      const run1 = await update(desk, box), ours = (run1.json?.switched ?? 0) >= 3;
      parts2.push({ label: "Update answers 200 and the card says the 3 players were switched (CV links switched: N)", ok: run1.status === 200 && ours && !run1.json?.failed && /CV links switched: \d+\./.test(run1.text), note: `${run1.json?.switched} switched, unchanged ${run1.json?.unchanged}, skipped ${run1.json?.skippedNow}, failed ${JSON.stringify(run1.json?.failed)}` });
      shots.push(await ctx.ev.pageShot(desk.page, { issue: "652", label: "update-first", width: 1440, full: true }));
      const writes = stub.writes().filter(item => item.method === "PUT");
      const sent = Object.fromEntries(writes.map(item => [decodeURIComponent(item.path.replace(/^\/contacts\//, "")), (item.body?.customFields ?? []).find(field => field.id === stub.fieldId)?.field_value]));
      parts2.push({ label: "GHL's CV Link of each of the 3 players is the portal link (the stub received the write, and holds it)", ok: portal.every(item => sent[item.contactId] === wanted[item.contactId] && stub.linkOf(item.contactId) === wanted[item.contactId]), note: `${writes.length} writes to the stub: ${portal.map(item => stub.linkOf(item.contactId).replace(origin, "")).join(", ")}` });
      parts2.push({ label: "the 2 players that are not switchable got no write (no CV; no partner copy)", ok: ["cvn", "cvl"].every(slot => stub.linkOf(by(slot).contactId) === by(slot).link && !sent[by(slot).contactId]) });
      const after = linksOf(d1, players);
      parts2.push({ label: "list_json.cvUrl matches in D1 (persisted)", ok: portal.every(item => after[item.contactId] === wanted[item.contactId]), note: portal.map(item => after[item.contactId].replace(origin, "")).join(", ") });
      const rows = switchedRows(d1);
      parts2.push({ label: "each of the 3 has an audit row cv.link_switched that holds the old Drive link", ok: portal.every(item => rows.filter(row => row.contactId === item.contactId && row.from === item.link && row.to === wanted[item.contactId]).length === 1), note: `${rows.length} rows` });
      parts2.push({ label: "and each has its player.edited row (the Edit player save the switch goes through)", ok: editedRows(d1, portal, ctx.startedAt) === 3, note: `${editedRows(d1, portal, ctx.startedAt)} rows` });

      // The same press again, from a phone: 0 players change and nothing more is written.
      const writesBefore = stub.writes().length, auditBefore = switchedRows(d1).length;
      await visit(phone, PATH);
      const box2 = await card(phone);
      await preview(phone, box2);
      const run2 = await update(phone, box2);
      parts3.push({ label: "Update again answers 200 and switches 0 (CV links switched: 0)", ok: run2.status === 200 && run2.json?.switched === 0 && run2.json?.unchanged === 0 && /CV links switched: 0\./.test(run2.text), note: `${run2.json?.switched} switched, ${run2.json?.unchanged} unchanged` });
      parts3.push({ label: "GHL got no more writes, and no more audit rows were made", ok: stub.writes().length === writesBefore && switchedRows(d1).length === auditBefore, note: `${stub.writes().length} stub writes, ${switchedRows(d1).length} audit rows` });
      parts3.push({ label: "the links in D1 are unchanged by the second press", ok: portal.every(item => linksOf(d1, players)[item.contactId] === wanted[item.contactId]) });
      shots.push(await ctx.ev.pageShot(phone.page, { issue: "652", label: "update-again", width: 390, full: true }));
    } catch (error) { parts2.push({ label: "Update was pressed", ok: false, note: short(error) }); }
    ctx.row("652-ac2", parts2, shots.slice(0, 1));
    ctx.row("652-ac3", parts3.length ? parts3 : [{ label: "the second Update ran", ok: false, note: "the first part did not finish" }], shots.slice(1));
  } finally { await stub.stop(); }
}
