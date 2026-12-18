import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as switchRoute } from "../src/app/api/players/import/cv-links/route";
import { CvLinkSwitchCard } from "../src/components/cv-link-switch-card";
import { CV_ATTACHED_NOTE, CV_IMPORTED_NOTE } from "../src/lib/cv-ghl-import";
import { CV_LINK_BATCH, CV_LINK_SKIP_REASONS, CV_LINK_WRITES_REFUSED, cvLinkEarlySkip, cvLinkPreviewText, cvLinkRunText, cvPortalLink, isPortalCvLink, planCvLinkSwitch } from "../src/lib/cv-link-switch";
import type { CvLinkRow, CvLinkSkipReason } from "../src/lib/cv-link-switch";
import { GHL_SYNC_SETTING } from "../src/lib/ghl-write-gate";
import { partnerPrefix } from "../src/lib/cv-redact";
import { CvError, approvedCv } from "../src/server/cv";
import { cvLinkOrigin, cvLinkWrites, previewCvLinkSwitch, switchCvLinks } from "../src/server/cv-link-switch";
import { candidateStem } from "../src/server/cv-redact";
import type { RedactEnv } from "../src/server/cv-redact";
import { resetFieldCache } from "../src/server/ghl";
import type { GhlConfig } from "../src/server/ghl";
import { TEST_SECRET } from "./portal-db";
import { ACTIVE, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
import type { FakeContact, FakeGhl } from "./player-import-fixtures";

/*
 * Issue #652: Switch CV links to the portal. The planner's rules (pure), then the preview and the update on a local D1 and R2 with a fake GHL that records every request:
 * what is switched and what is skipped (each reason), the order of the writes (GHL, then the copy), the audit row with the old link, a second press changing nothing, a press that
 * stops at the first failure and resumes, and the route's guard. Nothing leaves the process; names and links are made up.
 */
Object.assign(globalThis, { React });
const APP = "https://portal.example.test", ADMIN = { id: "admin-1" };
let ghl: FakeGhl = fakeGhl();
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = ((input: unknown, init?: RequestInit) => ghlFetch(ghl)(input as string, init)) as typeof fetch; });
test.after(() => { globalThis.fetch = realFetch; });

// ---------------------------------------------------------------- the planner (pure)

const none: CvLinkRow["cv"] = { state: "none" };
const approved = (hosted: "shown" | "unavailable" | "unread" | undefined, portalFlow = false): CvLinkRow["cv"] => ({ state: "approved", portalFlow, ...(hosted ? { hosted } : {}) });
const row = (contactId: string, over: Partial<CvLinkRow> = {}): CvLinkRow => ({ contactId, inGhl: true, link: "https://drive.google.com/file/d/AAAAAAAAAA/view", cv: approved("shown"), ...over });

test("the plan: every skip reason has a case, a player gets the first reason that applies, and a switch carries the link it has and the link it gets", () => {
  const rows: CvLinkRow[] = [
    row("ok-portal", { cv: approved("shown", true) }),
    row("ok-legacy"),
    row("ok-empty", { link: "" }),
    row("gone", { inGhl: false }),
    row("gone-and-switched", { inGhl: false, link: `${APP}/cv/gone-and-switched` }),
    row("done", { link: `${APP}/cv/done` }),
    row("done-no-cv", { link: `${APP}/cv/done-no-cv`, cv: none }),
    row("nocv", { cv: none }),
    row("lost-file", { cv: approved("unavailable", true) }),
    row("nocopy", { cv: approved("unavailable", false) }),
    row("flaky", { cv: approved("unread") }),
    row("unchecked", { cv: approved(undefined) }),
  ];
  const plan = planCvLinkSwitch(rows, APP);
  assert.deepEqual(plan.switch, [
    { contactId: "ok-portal", from: "https://drive.google.com/file/d/AAAAAAAAAA/view", to: `${APP}/cv/ok-portal` },
    { contactId: "ok-legacy", from: "https://drive.google.com/file/d/AAAAAAAAAA/view", to: `${APP}/cv/ok-legacy` },
    { contactId: "ok-empty", from: "", to: `${APP}/cv/ok-empty` },
  ]);
  assert.deepEqual(plan.skip, [
    { contactId: "gone", reason: "not_in_ghl" }, { contactId: "gone-and-switched", reason: "not_in_ghl" }, { contactId: "done", reason: "already_portal" }, { contactId: "done-no-cv", reason: "already_portal" },
    { contactId: "nocv", reason: "no_portal_cv" }, { contactId: "lost-file", reason: "no_portal_cv" }, { contactId: "nocopy", reason: "no_partner_copy" }, { contactId: "flaky", reason: "check_failed" },
    { contactId: "unchecked", reason: "check_failed" },
  ]);
  assert.deepEqual([...new Set(plan.skip.map(item => item.reason))].sort(), [...CV_LINK_SKIP_REASONS].sort(), "every reason of the closed set is reached");
});

test("the link a player gets is on APP_URL's origin, with the contact ID encoded; a link already on the player's own /cv/<id> is switched, whatever its origin, slash, query or fragment", () => {
  assert.equal(cvPortalLink("https://portal.example.test", "c1"), "https://portal.example.test/cv/c1");
  assert.equal(cvPortalLink("http://127.0.0.1:3102", "a b"), "http://127.0.0.1:3102/cv/a%20b");
  assert.deepEqual(planCvLinkSwitch([row("c1")], "https://staging.example.test").switch.map(item => item.to), ["https://staging.example.test/cv/c1"]);
  for (const link of ["https://portal.example.test/cv/c1", "https://portal.example.test/cv/c1/", "http://127.0.0.1:3000/cv/c1?x=1#top", "https://other.example.test/cv/c1"]) assert.ok(isPortalCvLink(link, "c1"), link);
  for (const link of ["", "not a link", "https://portal.example.test/cv/c2", "https://portal.example.test/cv/c1/file", "https://portal.example.test/cv/0001/c1", "https://drive.google.com/file/d/AAAAAAAAAA/view", "ftp://portal.example.test/cv/c1", "javascript:/cv/c1"]) assert.ok(!isPortalCvLink(link, "c1"), link);
});

test("planning again after a switch changes 0: the planner is idempotent over its own result", () => {
  const rows = [row("a"), row("b", { link: "" }), row("c", { cv: none })];
  const first = planCvLinkSwitch(rows, APP);
  assert.equal(first.switch.length, 2);
  const after = rows.map(entry => ({ ...entry, link: first.switch.find(item => item.contactId === entry.contactId)?.to ?? entry.link }));
  const second = planCvLinkSwitch(after, APP);
  assert.deepEqual(second.switch, []);
  assert.deepEqual(second.skip.map(item => [item.contactId, item.reason]), [["a", "already_portal"], ["b", "already_portal"], ["c", "no_portal_cv"]]);
  assert.equal(cvLinkEarlySkip({ contactId: "a", inGhl: true, link: "", cv: approved(undefined) }), null, "an approved player with a link to change needs the hosted check");
});

test("the sentences: Preview says nothing changed and why players are skipped; Update says what was done, where it stopped and how many remain; a refused write is named", () => {
  const skipped = { not_in_ghl: 0, already_portal: 1, no_portal_cv: 1, no_partner_copy: 2, check_failed: 0 };
  const preview = { dryRun: true as const, toSwitch: 3, next: [], writes: { allowed: true as const }, skipped, skips: [] };
  assert.equal(cvLinkPreviewText(preview), "Preview only, nothing changed: 3 players would change. Skipped: 4 (Already switched: 1. No approved CV in the portal: 1. No partner copy yet, so the link would show CV not available: 2).");
  assert.match(cvLinkPreviewText({ ...preview, toSwitch: 1, writes: { allowed: false, reason: "read_only" } }), /1 player would change\..*GHL is read-only here, so Update changes nothing\. Preview still works\.$/);
  assert.equal(cvLinkRunText({ dryRun: false, switched: 25, unchanged: 0, failed: null, remaining: 12, writes: { allowed: true }, skipped, skips: [] }), `CV links switched: 25. Already switched meanwhile: 0. Remaining: 12, press again to switch the next ${CV_LINK_BATCH}.`);
  assert.equal(cvLinkRunText({ dryRun: false, switched: 3, unchanged: 1, failed: { contactId: "c4", name: "Cy Four", reason: "ghl" }, remaining: 5, writes: { allowed: true }, skipped, skips: [] }),
    `CV links switched: 3. Already switched meanwhile: 1. Stopped at Cy Four: GHL did not accept the change. Remaining: 5, press again to switch the next ${CV_LINK_BATCH}.`);
});

test("the write gate: read-only and staging refuse, and so does a bad APP_URL; the origin of APP_URL is what links point at", () => {
  assert.deepEqual(cvLinkWrites({}), { allowed: true });
  assert.deepEqual(cvLinkWrites({ readOnly: true }), { allowed: false, reason: "read_only" });
  assert.deepEqual(cvLinkWrites({ readOnly: false, stagingWrites: true }), { allowed: false, reason: "staging" });
  assert.equal(cvLinkOrigin(" https://portal.example.test/some/path?x=1 "), "https://portal.example.test");
  assert.equal(cvLinkOrigin("http://localhost:3102"), "http://localhost:3102");
  for (const bad of [undefined, "", "   ", "not a url", "ftp://portal.example.test", "javascript:alert(1)"]) assert.throws(() => cvLinkOrigin(bad), (error: unknown) => error instanceof CvError && error.status === 503, String(bad));
});

// ---------------------------------------------------------------- the preview and the update on D1, R2 and a fake GHL

const AT = "2026-11-01T10:00:00.000Z", SHA = "f".repeat(64);
const drive = (id: string) => `https://drive.google.com/file/d/${id}AAAAAAAAAA/view?usp=sharing`;
type Kind = "portal" | "portal_lost_file" | "partner_copy" | "legacy" | "attached_image" | "imported_image" | "none";
type Player = { id: string; kind: Kind; link?: string };
const withLink = (contact: FakeContact, link: string): FakeContact => ({ ...contact, customFields: [...contact.customFields, ...(link ? [{ id: "cv", value: link }] : [])] });
/** A bucket whose reads of a key containing `part` throw, as a storage outage would. */
const failingGet = (files: R2Bucket, part: string): R2Bucket => new Proxy(files, {
  get(target, name) {
    const value = Reflect.get(target, name, target);
    if (name === "get") return (key: string) => { if (key.includes(part)) throw new Error("storage down"); return target.get(key); };
    return typeof value === "function" ? value.bind(target) : value;
  },
});

/** Seeds one approved CV of `kind` for the contact: the row, its approval event with its note, its file, and the extra a kind needs (portal answers, a confirmed partner copy, a stored refusal). */
async function addCv(env: RedactEnv, contactId: string, kind: Exclude<Kind, "none">) {
  const { DB: database, PORTAL_FILES: files } = env as Required<Pick<RedactEnv, "DB" | "PORTAL_FILES">>, key = `cv/${contactId}/${"a".repeat(32)}.pdf`;
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(contactId, `acct-${contactId}`, contactId, kind === "portal" || kind === "portal_lost_file" ? "generated" : "own", "approved", key, "cv.pdf", AT, AT).run();
  const note = kind === "attached_image" ? CV_ATTACHED_NOTE : kind === "imported_image" ? CV_IMPORTED_NOTE : null;
  await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,?,?,?,?,?)").bind(contactId, "admin-1", "ready_for_player", "approved", note, AT).run();
  if (kind !== "portal_lost_file") await files.put(key, new TextEncoder().encode("%PDF-1.7 made-up CV"), { httpMetadata: { contentType: "application/pdf" } });
  if (kind === "portal" || kind === "portal_lost_file") await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,portal_flow,updated_at) VALUES (?,?,1,?)").bind(contactId, "{}", AT).run();
  if (kind === "partner_copy") {
    const partnerKey = `${partnerPrefix(contactId, 1)}0123456789abcdef.pdf`;
    await files.put(partnerKey, new TextEncoder().encode("%PDF-1.7 partner copy"), { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: SHA } });
    await database.prepare("INSERT INTO cv_partner_copies(contact_id,version,confirmation_id,stem,partner_key,sha256,confirmed_by,confirmed_at) VALUES (?,?,?,?,?,?,?,?)").bind(contactId, 1, crypto.randomUUID(), `cv-redacted/${contactId}/0001-0123456789abcdef`, partnerKey, SHA, "admin-1", AT).run();
  }
  if (kind === "attached_image" || kind === "imported_image") {
    // The redactor refused the CV for having no text layer, as getRedactedCv stores it.
    const row = await approvedCv(database, contactId), candidate = await candidateStem(database, row!, 1);
    await files.put(`${candidate!.stem}.failed`, "no_text_layer", { httpMetadata: { contentType: "text/plain" } });
  }
}

/** A local D1 and R2 with the players seeded from the fake GHL (copy and list), and each player's CV. A `skipped-` player is portal-only: a D1 row GHL never had. */
async function world(players: Player[], options: { portalOnly?: boolean } = {}) {
  const { proxy, database, files } = await importWorld(), env = { DB: database, PORTAL_FILES: files } as RedactEnv;
  ghl = fakeGhl(players.map(player => withLink(person(player.id, `First ${player.id}`, "Last", { tags: ACTIVE }), player.link ?? drive(player.id))));
  await seedPlayers(configFor(ghl), database, ADMIN, players.map(player => ({ contactId: player.id, status: "active" as const })));
  for (const player of players) if (player.kind !== "none") await addCv(env, player.id, player.kind);
  if (options.portalOnly) await database.prepare("INSERT INTO player_contacts (contact_id, first_name, last_name, email, status, list_json, added_by, created_at, updated_at) VALUES ('skipped-1','Port','Only','port@example.test','onboarding','{\"name\":\"Port Only\",\"cvUrl\":\"\"}','portal-approval',?,?)").bind(AT, AT).run();
  ghl.calls = [];
  return { proxy, database, files, env };
}
const puts = () => ghl.calls.filter(call => call.method === "PUT");
const cvUrls = async (database: D1Database) => Object.fromEntries((await database.prepare("SELECT contact_id, json_extract(list_json, '$.cvUrl') AS link FROM player_contacts ORDER BY contact_id").all<{ contact_id: string; link: string }>()).results.map(entry => [entry.contact_id, entry.link]));
const auditRows = async (database: D1Database, action: string) => (await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = ? ORDER BY created_at, rowid").bind(action).all<{ actor_user_id: string; affected_user_id: string; metadata_json: string }>()).results.map(entry => ({ ...entry, meta: JSON.parse(entry.metadata_json) as Record<string, string> }));
const quiet = () => { const error = console.error, log = console.log; console.error = () => undefined; console.log = () => undefined; return () => { console.error = error; console.log = log; }; };

const MIX: Player[] = [
  { id: "p1", kind: "portal" }, { id: "p2", kind: "partner_copy", link: "https://docs.google.com/document/d/BBBBBBBBBBBB/edit" }, { id: "p3", kind: "attached_image", link: "https://cdn.example.test/p3.pdf" },
  { id: "p4", kind: "legacy" }, { id: "p5", kind: "imported_image" }, { id: "p6", kind: "none" }, { id: "p7", kind: "portal", link: `${APP}/cv/p7` }, { id: "p8", kind: "portal_lost_file" }, { id: "p9", kind: "portal" },
];

test("Preview: who would change and who is skipped with which reason, reading only (no GHL write, no D1 change, no audit row)", async () => {
  const { proxy, database, files, env } = await world(MIX, { portalOnly: true }), restore = quiet();
  try {
    const before = await cvUrls(database);
    // p9's file cannot be read now: that is "could not be checked", never a guess either way.
    const report = await previewCvLinkSwitch({ ...env, PORTAL_FILES: failingGet(files, "/p9/") }, {}, APP);
    assert.equal(report.dryRun, true);
    assert.equal(report.toSwitch, 3);
    assert.deepEqual(report.next.map(player => [player.contactId, player.name, player.from]), [["p1", "First p1 Last", drive("p1")], ["p2", "First p2 Last", "https://docs.google.com/document/d/BBBBBBBBBBBB/edit"], ["p3", "First p3 Last", "https://cdn.example.test/p3.pdf"]]);
    assert.deepEqual(report.skips.map(skip => [skip.contactId, skip.reason]), [["p4", "no_partner_copy"], ["p5", "no_partner_copy"], ["p6", "no_portal_cv"], ["p7", "already_portal"], ["p8", "no_portal_cv"], ["p9", "check_failed"], ["skipped-1", "not_in_ghl"]]);
    assert.deepEqual(report.skipped, { not_in_ghl: 1, already_portal: 1, no_portal_cv: 2, no_partner_copy: 2, check_failed: 1 });
    assert.deepEqual(report.writes, { allowed: true });
    assert.equal(puts().length, 0, "nothing is written to GHL");
    assert.deepEqual(await cvUrls(database), before, "the copy is untouched");
    assert.equal((await auditRows(database, "cv.link_switched")).length + (await auditRows(database, "player.edited")).length, 0, "no audit row");
    // The same Preview under GHL_READ_ONLY still reads and says Update would not write.
    const readOnly = await previewCvLinkSwitch(env, { readOnly: true }, APP);
    assert.equal(readOnly.toSwitch, 4, "p9 is readable again");
    assert.deepEqual(readOnly.writes, { allowed: false, reason: "read_only" });
  } finally { restore(); await proxy.dispose(); }
});

test("Update: GHL is written first with only the CV Link field, then the copy; one audit row each keeps the old link; a second Update changes 0", async () => {
  const { proxy, database, env } = await world(MIX.slice(0, 4)), restore = quiet();
  try {
    // The order: when GHL gets the write, the copy still holds the old link and no audit row is there yet.
    const atWrite: { copy: string; audits: number }[] = [];
    const config: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "PUT") atWrite.push({ copy: (await cvUrls(database)).p1, audits: (await auditRows(database, "cv.link_switched")).length });
      return ghlFetch(ghl)(input as string, init);
    }) as typeof fetch };
    const run = await switchCvLinks(env, config, ADMIN, APP);
    assert.deepEqual([run.dryRun, run.switched, run.unchanged, run.failed, run.remaining], [false, 3, 0, null, 0]);
    assert.deepEqual(atWrite[0], { copy: drive("p1"), audits: 0 }, "GHL first, then the copy and the audit row");
    // Only the CV Link field is written, for exactly the switched players, nothing else.
    assert.deepEqual(puts().map(call => [call.path, call.body]), ["p1", "p2", "p3"].map(id => [`/contacts/${id}`, { customFields: [{ id: "cv", field_value: `${APP}/cv/${id}` }] }]));
    assert.deepEqual(ghl.calls.filter(call => call.method !== "GET" && call.method !== "PUT" && !(call.method === "POST" && call.path === "/contacts/search")), [], "no other GHL write");
    assert.deepEqual(await cvUrls(database), { p1: `${APP}/cv/p1`, p2: `${APP}/cv/p2`, p3: `${APP}/cv/p3`, p4: drive("p4") }, "the copy matches; the skipped player keeps the Drive link");
    assert.equal(ghl.contacts.find(contact => contact.id === "p4")!.customFields.find(field => field.id === "cv")!.value, drive("p4"), "a skipped player's GHL contact is untouched");
    const switched = await auditRows(database, "cv.link_switched");
    assert.deepEqual(switched.map(entry => [entry.actor_user_id, entry.meta.contactId, entry.meta.from, entry.meta.to]), [["admin-1", "p1", drive("p1"), `${APP}/cv/p1`], ["admin-1", "p2", "https://docs.google.com/document/d/BBBBBBBBBBBB/edit", `${APP}/cv/p2`], ["admin-1", "p3", "https://cdn.example.test/p3.pdf", `${APP}/cv/p3`]]);
    assert.equal(new Set(switched.map(entry => entry.meta.runId)).size, 1, "one press, one run id");
    assert.deepEqual((await auditRows(database, "player.edited")).map(entry => JSON.parse(entry.metadata_json)), ["p1", "p2", "p3"].map(contactId => ({ contactId, fields: ["CV Link"] })), "the player's activity shows the edit too");
    // Again: 0 change, no GHL write, no new audit row.
    ghl.calls = [];
    const again = await switchCvLinks(env, config, ADMIN, APP);
    assert.deepEqual([again.switched, again.unchanged, again.failed, again.remaining], [0, 0, null, 0]);
    assert.equal(again.skipped.already_portal, 3);
    assert.equal(puts().length, 0);
    assert.equal((await auditRows(database, "cv.link_switched")).length, 3);
  } finally { restore(); await proxy.dispose(); }
});

test("Update works in batches and resumes: 25 per press by default, and the next press takes the rest", async () => {
  const many = Array.from({ length: CV_LINK_BATCH + 3 }, (_, at) => ({ id: `q${String(at).padStart(2, "0")}`, kind: "portal" as const }));
  const { proxy, database, env } = await world(many), restore = quiet();
  try {
    const first = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([first.switched, first.remaining], [CV_LINK_BATCH, 3]);
    assert.equal(puts().length, CV_LINK_BATCH);
    const second = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([second.switched, second.remaining], [3, 0]);
    assert.equal(puts().length, CV_LINK_BATCH + 3, "each player was written once");
    assert.equal(Object.values(await cvUrls(database)).filter(link => link.startsWith(`${APP}/cv/`)).length, CV_LINK_BATCH + 3);
    const small = await world(many.slice(0, 5));
    try {
      const press = await switchCvLinks(small.env, configFor(ghl), ADMIN, APP, { batch: 2 });
      assert.deepEqual([press.switched, press.remaining], [2, 3]);
    } finally { await small.proxy.dispose(); }
  } finally { restore(); await proxy.dispose(); }
});

test("Update stops at the first GHL failure, reports what was done, leaves that player and the rest unchanged, and the next press resumes there", async () => {
  const { proxy, database, env } = await world([{ id: "r1", kind: "portal" }, { id: "r2", kind: "portal" }, { id: "r3", kind: "portal" }]), restore = quiet();
  try {
    let refuse = true;
    const config: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) =>
      refuse && init?.method === "PUT" && String(input).endsWith("/contacts/r2") ? new Response("no", { status: 400 }) : ghlFetch(ghl)(input as string, init)) as typeof fetch };
    const stopped = await switchCvLinks(env, config, ADMIN, APP);
    assert.deepEqual([stopped.switched, stopped.unchanged, stopped.failed, stopped.remaining], [1, 0, { contactId: "r2", name: "First r2 Last", reason: "ghl" }, 2]);
    assert.deepEqual(await cvUrls(database), { r1: `${APP}/cv/r1`, r2: drive("r2"), r3: drive("r3") }, "r2 and r3 keep their link: GHL did not take r2, so the copy was not changed");
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta.contactId), ["r1"], "no audit row for a change that did not happen");
    assert.equal(ghl.contacts.find(contact => contact.id === "r3")!.customFields.find(field => field.id === "cv")!.value, drive("r3"), "r3 was never tried");
    refuse = false;
    const resumed = await switchCvLinks(env, config, ADMIN, APP);
    assert.deepEqual([resumed.switched, resumed.failed, resumed.remaining, resumed.skipped.already_portal], [2, null, 0, 1]);
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta.contactId), ["r1", "r2", "r3"]);
  } finally { restore(); await proxy.dispose(); }
});

test("a contact GHL no longer has is skipped as not in GHL and the press goes on", async () => {
  const { proxy, database, env } = await world([{ id: "s1", kind: "portal" }, { id: "s2", kind: "portal" }]), restore = quiet();
  try {
    const gone: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) =>
      init?.method === "PUT" && String(input).endsWith("/contacts/s1") ? new Response("gone", { status: 404 }) : ghlFetch(ghl)(input as string, init)) as typeof fetch };
    const run = await switchCvLinks(env, gone, ADMIN, APP);
    assert.deepEqual([run.switched, run.failed, run.remaining, run.skipped.not_in_ghl], [1, null, 0, 1]);
    assert.deepEqual(run.skips.filter(skip => skip.reason === "not_in_ghl").map(skip => skip.contactId), ["s1"]);
    assert.deepEqual(await cvUrls(database), { s1: drive("s1"), s2: `${APP}/cv/s2` });
  } finally { restore(); await proxy.dispose(); }
});

test("a location with no CV Link field stops the press before any GHL write", async () => {
  const { proxy, database, env } = await world([{ id: "f1", kind: "portal" }]), restore = quiet();
  try {
    ghl.fields = [{ id: "pp", name: "Primary Position", fieldKey: "contact.primary_position", dataType: "TEXT" }];
    await database.prepare("DELETE FROM ghl_fields").run();
    resetFieldCache();
    const stopped = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([stopped.switched, stopped.failed?.reason, stopped.remaining, puts().length], [0, "no_field", 1, 0]);
    assert.equal((await cvUrls(database)).f1, drive("f1"));
  } finally { restore(); await proxy.dispose(); }
});

test("Update refuses to write when GHL is read-only or on staging: it plans nothing, writes nothing and says why; Preview is not refused", async () => {
  const { proxy, database, env } = await world([{ id: "t1", kind: "portal" }]);
  try {
    for (const [gate, reason] of [[{ readOnly: true }, "read_only"], [{ readOnly: false, stagingWrites: true }, "staging"]] as const) {
      const config: GhlConfig = { ...configFor(ghl), ...gate };
      await assert.rejects(switchCvLinks(env, config, ADMIN, APP), (error: unknown) => error instanceof CvError && error.status === 409 && error.message === CV_LINK_WRITES_REFUSED[reason]);
      assert.equal((await previewCvLinkSwitch(env, config, APP)).toSwitch, 1);
    }
    assert.equal(ghl.calls.filter(call => call.method !== "GET" && call.path !== "/contacts/search").length, 0, "no GHL write");
    assert.equal((await cvUrls(database)).t1, drive("t1"));
    assert.equal((await auditRows(database, "cv.link_switched")).length, 0);
  } finally { await proxy.dispose(); }
});

// ---------------------------------------------------------------- the route and the card

test("POST /api/players/import/cv-links: admins only and same origin (as the Edit player save), a body of dryRun only, Preview anywhere, Update 409 under GHL_READ_ONLY and on staging, links on APP_URL's origin", async () => {
  const { proxy, database, files } = await world([{ id: "u1", kind: "portal" }, { id: "u2", kind: "partner_copy" }]), restore = quiet();
  try {
    const call = (body: unknown, cookie = "", origin?: string) => switchRoute(routeRequest("/api/players/import/cv-links", body, cookie, "POST", origin));
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      assert.equal((await call({ dryRun: true })).status, 401, "no session");
      assert.equal((await call({ dryRun: true }, await cookieFor(database, "staff-1"))).status, 403, "staff");
      assert.equal((await call({ dryRun: false }, await cookieFor(database, "staff-1"))).status, 403, "staff cannot update either");
      assert.equal((await call({ dryRun: false }, admin, "https://evil.test")).status, 403, "another origin");
      assert.equal((await call({}, admin)).status, 400);
      assert.equal((await call({ dryRun: "yes" }, admin)).status, 400);
      assert.equal((await call({ dryRun: false, all: true }, admin)).status, 400, "no other field is accepted");
      assert.equal(puts().length, 0, "a refused request never reaches GHL");
      const preview = await call({ dryRun: true }, admin);
      assert.equal(preview.status, 200);
      assert.deepEqual(await preview.json().then((body: { toSwitch: number; next: { contactId: string }[] }) => [body.toSwitch, body.next.map(player => player.contactId)]), [2, ["u1", "u2"]]);
      assert.equal(puts().length, 0);
    });
    for (const env of [{ GHL_READ_ONLY: "true" }, { APP_ENV: "staging", GHL_READ_ONLY: "false", BETTER_AUTH_SECRET: TEST_SECRET }]) {
      await withBindings(database, files, async () => {
        const admin = await cookieFor(database, "admin-1");
        const refused = await call({ dryRun: false }, admin);
        assert.equal(refused.status, 409);
        assert.equal(((await refused.json()) as { error: string }).error, CV_LINK_WRITES_REFUSED.read_only);
        const preview = await call({ dryRun: true }, admin);
        assert.equal(preview.status, 200);
        assert.deepEqual(((await preview.json()) as { writes: unknown }).writes, { allowed: false, reason: "read_only" });
      }, env);
    }
    // Staging with its GHL switch on would write to production's location: still refused, with its own reason.
    await database.prepare("INSERT INTO portal_settings (key, value, updated_at, updated_by) VALUES (?, ?, ?, 'admin-1')").bind(GHL_SYNC_SETTING, new Date(Date.now() + 3_600_000).toISOString(), AT).run();
    await withBindings(database, files, async () => {
      const refused = await call({ dryRun: false }, await cookieFor(database, "admin-1"));
      assert.equal(refused.status, 409);
      assert.equal(((await refused.json()) as { error: string }).error, CV_LINK_WRITES_REFUSED.staging);
    }, { APP_ENV: "staging", GHL_READ_ONLY: "false", BETTER_AUTH_SECRET: TEST_SECRET });
    assert.equal(puts().length, 0, "no refused Update wrote to GHL");
    assert.deepEqual(await cvUrls(database), { u1: drive("u1"), u2: drive("u2") });
    await database.prepare("DELETE FROM portal_settings WHERE key = ?").bind(GHL_SYNC_SETTING).run();
    // A local run with writes on and an http APP_URL: the GHL stub takes it, the links are on APP_URL's origin, and a second press changes 0.
    await withBindings(database, files, async () => {
      const admin = await cookieFor(database, "admin-1");
      const updated = await call({ dryRun: false }, admin);
      assert.equal(updated.status, 200);
      const body = await updated.json() as { switched: number; remaining: number; failed: unknown };
      assert.deepEqual([body.switched, body.remaining, body.failed], [2, 0, null]);
      assert.deepEqual(puts().map(entry => entry.body), [{ customFields: [{ id: "cv", field_value: "http://127.0.0.1:3000/cv/u1" }] }, { customFields: [{ id: "cv", field_value: "http://127.0.0.1:3000/cv/u2" }] }]);
      assert.deepEqual(await cvUrls(database), { u1: "http://127.0.0.1:3000/cv/u1", u2: "http://127.0.0.1:3000/cv/u2" });
      const again = await (await call({ dryRun: false }, admin)).json() as { switched: number };
      assert.equal(again.switched, 0);
      assert.equal(puts().length, 2);
    }, { APP_URL: "http://127.0.0.1:3000" });
  } finally { restore(); await proxy.dispose(); }
});

test("a link on an http APP_URL is never written to a real GHL location: only a local stub takes it", async () => {
  const { proxy, database, env } = await world([{ id: "h1", kind: "portal" }]);
  try {
    const real: GhlConfig = { ...configFor(ghl), baseUrl: undefined };
    await assert.rejects(switchCvLinks(env, real, ADMIN, "http://localhost:3000"), (error: unknown) => error instanceof CvError && error.status === 409 && /https/.test(error.message));
    assert.equal(puts().length, 0);
    assert.equal((await cvUrls(database)).h1, drive("h1"));
  } finally { await proxy.dispose(); }
});

test("a link on an APP_URL without a domain (localhost) is never written: the copy could not read it back, so the plan would never settle", async () => {
  const { proxy, env } = await world([{ id: "d1", kind: "portal" }]);
  try {
    await assert.rejects(switchCvLinks(env, configFor(ghl), ADMIN, "http://localhost:3000"), (error: unknown) => error instanceof CvError && error.status === 409 && /domain/.test(error.message));
    assert.equal(puts().length, 0);
    assert.equal((await previewCvLinkSwitch(env, {}, "http://localhost:3000")).toSwitch, 1, "Preview still works");
  } finally { await proxy.dispose(); }
});

test("the card: Preview and Update on Players › Import from GHL, in the design system, saying nothing is sent and each press switches 25", () => {
  const html = renderToStaticMarkup(createElement(CvLinkSwitchCard));
  assert.match(html, /Switch CV links to the portal/);
  assert.match(html, />Preview</); assert.match(html, />Update</);
  assert.match(html, /Preview first; it changes nothing\. Each press switches at most 25\./);
  assert.match(html, /No email or notice is sent\./);
});

test("a skip reason only ever comes from the closed set", () => {
  const reasons: CvLinkSkipReason[] = [...CV_LINK_SKIP_REASONS];
  assert.deepEqual(reasons, ["not_in_ghl", "already_portal", "no_portal_cv", "no_partner_copy", "check_failed"]);
});
