import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { POST as switchRoute } from "../src/app/api/players/import/cv-links/route";
import { CvLinkSwitchCard } from "../src/components/cv-link-switch-card";
import { CV_ATTACHED_NOTE, CV_IMPORTED_NOTE } from "../src/lib/cv-ghl-import";
import * as cvLink from "../src/lib/cv-link-switch";
import * as redact from "../src/server/cv-redact";
import { editForm, editSpecs } from "../src/lib/player-edit";
import { CV_LINK_BATCH, CV_LINK_NOT_SWITCHED_ACTION, CV_LINK_SKIP_REASONS, CV_LINK_WRITES_REFUSED, cvLinkEarlySkip, cvLinkPreviewText, cvLinkRunText, cvPortalLink, isPortalCvLink, planCvLinkSwitch } from "../src/lib/cv-link-switch";
import type { CvLinkRow } from "../src/lib/cv-link-switch";
import { GHL_SYNC_SETTING } from "../src/lib/ghl-write-gate";
import { REDACTOR_VERSION, partnerPrefix } from "../src/lib/cv-redact";
import { CvError, approvedCv, readCvReview } from "../src/server/cv";
import { cvLinkOrigin, cvLinkWrites, previewCvLinkSwitch, switchCvLinkAfter, switchCvLinks } from "../src/server/cv-link-switch";
import { afterApproveHook, afterConfirmHook } from "../src/server/cv-routes";
import { POST as statusRoute } from "../src/app/api/cv-review/[id]/status/route";
import { cvHistoryItems } from "../src/components/cv-review-detail";
import { candidateStem, hostedCv } from "../src/server/cv-redact";
import type { RedactEnv } from "../src/server/cv-redact";
import { resetFieldCache } from "../src/server/ghl";
import { refreshPlayer } from "../src/server/ghl-copy";
import { EditError, savePlayerEdit } from "../src/server/player-edit";
import type { GhlConfig } from "../src/server/ghl";
import { TEST_SECRET } from "./portal-db";
import { ACTIVE, FIELDS, configFor, cookieFor, fakeGhl, ghlFetch, importWorld, person, routeRequest, seedPlayers, withBindings } from "./player-import-fixtures";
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
  const skipped = { not_in_ghl: 0, already_portal: 1, no_portal_cv: 1, no_partner_copy: 2, check_failed: 0, changed_in_ghl: 0, too_large: 0, rejected: 0 };
  const preview = { dryRun: true as const, toSwitch: 3, unchecked: 0, next: [], target: APP, writes: { allowed: true as const }, skipped, skips: [] };
  assert.equal(cvLinkPreviewText(preview), "Preview only, nothing changed: 3 players would change. Skipped: 4 (Already switched: 1. No approved CV in the portal: 1. No partner copy yet, so the link would show CV not available: 2).");
  assert.match(cvLinkPreviewText({ ...preview, toSwitch: 1, writes: { allowed: false, reason: "read_only" } }), /1 player would change\..*GHL is read-only here, so Update changes nothing\. Preview still works\.$/);
  assert.equal(cvLinkRunText({ dryRun: false, switched: 25, unchanged: 0, skippedNow: 0, failed: null, remaining: 12, target: APP, writes: { allowed: true }, skipped, skips: [] }), `CV links switched: 25. Already switched meanwhile: 0. Remaining: 12, press again to switch the next ${CV_LINK_BATCH}.`);
  assert.equal(cvLinkRunText({ dryRun: false, switched: 3, unchanged: 1, skippedNow: 0, failed: { contactId: "c4", name: "Cy Four", reason: "ghl" }, remaining: 5, target: APP, writes: { allowed: true }, skipped, skips: [] }),
    `CV links switched: 3. Already switched meanwhile: 1. Stopped at Cy Four: GHL did not accept the change. Remaining: 5, press again to switch the next ${CV_LINK_BATCH}.`);
});

test("the write gate: read-only and staging refuse, and so does a bad APP_URL; the origin of APP_URL is what links point at", () => {
  assert.deepEqual(cvLinkWrites({}, APP), { allowed: true });
  assert.deepEqual(cvLinkWrites({ readOnly: true }, APP), { allowed: false, reason: "read_only" });
  assert.deepEqual(cvLinkWrites({ readOnly: false, stagingWrites: true }, APP), { allowed: false, reason: "staging" });
  assert.equal(cvLinkOrigin(" https://portal.example.test/some/path?x=1 "), "https://portal.example.test");
  assert.equal(cvLinkOrigin("http://localhost:3102"), "http://localhost:3102");
  for (const bad of [undefined, "", "   ", "not a url", "ftp://portal.example.test", "javascript:alert(1)"]) assert.throws(() => cvLinkOrigin(bad), (error: unknown) => error instanceof CvError && error.status === 503, String(bad));
});

// ---------------------------------------------------------------- the preview and the update on D1, R2 and a fake GHL

const AT = "2026-11-01T10:00:00.000Z", SHA = "f".repeat(64);
const drive = (id: string) => `https://drive.google.com/file/d/${id}AAAAAAAAAA/view?usp=sharing`;
type Kind = "portal" | "portal_lost_file" | "partner_copy" | "legacy" | "attached_image" | "imported_image" | "none";
type Player = { id: string; kind: Kind; link?: string; position?: string };
const withLink = (contact: FakeContact, link: string): FakeContact => ({ ...contact, customFields: [...contact.customFields, ...(link ? [{ id: "cv", value: link }] : [])] });
/** A bucket whose reads (get or head) of a key containing `part` throw, as a storage outage would. */
const failingGet = (files: R2Bucket, part: string): R2Bucket => new Proxy(files, {
  get(target, name) {
    const value = Reflect.get(target, name, target);
    if (name === "get" || name === "head") return (key: string) => { if (key.includes(part)) throw new Error("storage down"); return (target[name] as (key: string) => Promise<unknown>)(key); };
    return typeof value === "function" ? value.bind(target) : value;
  },
});

/** A confirmed partner copy of the contact's version 1, as an admin's Confirm leaves it (the file with its hash, and the pointer). */
async function putPartnerCopy(env: RedactEnv, contactId: string) {
  const partnerKey = `${partnerPrefix(contactId, 1)}0123456789abcdef.pdf`;
  await env.PORTAL_FILES!.put(partnerKey, new TextEncoder().encode("%PDF-1.7 partner copy"), { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: SHA } });
  await env.DB.prepare("INSERT INTO cv_partner_copies(contact_id,version,confirmation_id,stem,partner_key,sha256,confirmed_by,confirmed_at) VALUES (?,?,?,?,?,?,?,?)").bind(contactId, 1, crypto.randomUUID(), `cv-redacted/${contactId}/0001-0123456789abcdef`, partnerKey, SHA, "admin-1", AT).run();
}

/** Seeds one approved CV of `kind` for the contact: the row, its approval event with its note, its file, and the extra a kind needs (portal answers, a confirmed partner copy, a stored refusal). */
async function addCv(env: RedactEnv, contactId: string, kind: Exclude<Kind, "none">) {
  const { DB: database, PORTAL_FILES: files } = env as Required<Pick<RedactEnv, "DB" | "PORTAL_FILES">>, key = `cv/${contactId}/${"a".repeat(32)}.pdf`;
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(contactId, `acct-${contactId}`, contactId, kind === "portal" || kind === "portal_lost_file" ? "generated" : "own", "approved", key, "cv.pdf", AT, AT).run();
  const note = kind === "attached_image" ? CV_ATTACHED_NOTE : kind === "imported_image" ? CV_IMPORTED_NOTE : null;
  await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (?,?,?,?,?,?)").bind(contactId, "admin-1", "ready_for_player", "approved", note, AT).run();
  if (kind !== "portal_lost_file") await files.put(key, new TextEncoder().encode("%PDF-1.7 made-up CV"), { httpMetadata: { contentType: "application/pdf" } });
  if (kind === "portal" || kind === "portal_lost_file") await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,portal_flow,updated_at) VALUES (?,?,1,?)").bind(contactId, "{}", AT).run();
  if (kind === "partner_copy") await putPartnerCopy(env, contactId);
  if (kind === "attached_image" || kind === "imported_image") {
    // The redactor refused the CV for having no text layer, as getRedactedCv stores it.
    const row = await approvedCv(database, contactId), candidate = await candidateStem(database, row!, 1);
    await files.put(`${candidate!.stem}.failed`, "no_text_layer", { httpMetadata: { contentType: "text/plain" } });
  }
}

/** A local D1 and R2 with the players seeded from the fake GHL (copy and list), and each player's CV. A `skipped-` player is portal-only: a D1 row GHL never had. */
async function world(players: Player[], options: { portalOnly?: boolean } = {}) {
  const { proxy, database, files } = await importWorld(), env = { DB: database, PORTAL_FILES: files } as RedactEnv;
  ghl = fakeGhl(players.map(player => withLink(person(player.id, `First ${player.id}`, "Last", { tags: ACTIVE, ...(player.position ? { position: player.position } : {}) }), player.link ?? drive(player.id))));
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

/** A database that lets `watch` see every statement prepared on it (the SQL text) before it is prepared; `watch` may throw to make that statement fail, as an outage would. */
const watched = (database: D1Database, watch: (sql: string) => void): D1Database => new Proxy(database, {
  get(target, name) {
    const value = Reflect.get(target, name, target);
    if (name === "prepare") return (sql: string) => { watch(sql); return target.prepare(sql); };
    return typeof value === "function" ? value.bind(target) : value;
  },
});
/** A bucket that counts its reads (get and head). */
function countedReads(files: R2Bucket) {
  const reads = { count: 0 };
  const bucket = new Proxy(files, {
    get(target, name) {
      const value = Reflect.get(target, name, target);
      if (name === "get" || name === "head") return (key: string) => { reads.count += 1; return (target[name] as (key: string) => Promise<unknown>)(key); };
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  return { bucket, reads };
}
/** A config whose GHL answers a write to `/contacts/<id>` with `status` (`answers` picks it per contact), and everything else as the fake does. */
const refusing = (answers: Record<string, number>): GhlConfig => ({ ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => {
  const status = init?.method === "PUT" ? answers[String(input).split("/contacts/")[1]] : undefined;
  return status ? new Response("no", { status }) : ghlFetch(ghl)(input as string, init);
}) as typeof fetch });
const ghlLink = (id: string) => ghl.contacts.find(contact => contact.id === id)!.customFields.find(field => field.id === "cv")!.value;
const AUDIT_INSERT = /^INSERT INTO audit_events/;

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
    assert.deepEqual(report.skipped, { not_in_ghl: 1, already_portal: 1, no_portal_cv: 2, no_partner_copy: 2, check_failed: 1, changed_in_ghl: 0, too_large: 0, rejected: 0 });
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
    // The order: the old link is kept in its audit row first, then GHL gets the write while the copy still holds the old link, then the copy changes.
    const atWrite: { copy: string; audits: number }[] = [];
    const config: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "PUT") atWrite.push({ copy: (await cvUrls(database)).p1, audits: (await auditRows(database, "cv.link_switched")).length });
      return ghlFetch(ghl)(input as string, init);
    }) as typeof fetch };
    const run = await switchCvLinks(env, config, ADMIN, APP);
    assert.deepEqual([run.dryRun, run.switched, run.unchanged, run.failed, run.remaining], [false, 3, 0, null, 0]);
    assert.deepEqual(atWrite[0], { copy: drive("p1"), audits: 1 }, "the audit row is there before GHL is written, the copy only after");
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

test("Update stops at a failure every player would meet (GHL refuses the token), reports what was done, leaves that player and the rest unchanged, and the next press resumes there", async () => {
  const { proxy, database, env } = await world([{ id: "r1", kind: "portal" }, { id: "r2", kind: "portal" }, { id: "r3", kind: "portal" }]), restore = quiet();
  try {
    let refuse = true;
    const config: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) =>
      refuse && init?.method === "PUT" && String(input).endsWith("/contacts/r2") ? new Response("no", { status: 403 }) : ghlFetch(ghl)(input as string, init)) as typeof fetch };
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

// ---------------------------------------------------------------- the review's fixes (PR #669): a player's own failure skips that player, a failure for all stops the press

/** More positions than the rule allows: a saved set that breaks the rule loads unchanged, and a save of the whole form is refused until it is fixed. */
const TOO_MANY_POSITIONS = "ST, CM, CB, LB";
const trio = (...kinds: Partial<Player>[]): Player[] => kinds.map((own, at) => ({ id: `q${at + 1}`, kind: "portal" as const, ...own }));

test("a player whose saved positions break the rule is switched all the same: only the CV Link is checked and written, so one player never stops every press", async () => {
  const { proxy, database, env } = await world(trio({}, { position: TOO_MANY_POSITIONS }, {})), restore = quiet();
  try {
    // The precondition is real: the Edit player save of the whole form still refuses this player until their positions are fixed.
    await assert.rejects(savePlayerEdit(configFor(ghl), database, ADMIN, "q2", { "std.firstName": "Zed" }), (error: unknown) => error instanceof EditError && error.status === 400 && Boolean(error.errors["cf.pp"]));
    const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining], [3, 0, null, 0]);
    assert.deepEqual(puts().map(call => call.body), ["q1", "q2", "q3"].map(id => ({ customFields: [{ id: "cv", field_value: `${APP}/cv/${id}` }] })), "only the CV Link is written, for all three");
    assert.deepEqual(await cvUrls(database), { q1: `${APP}/cv/q1`, q2: `${APP}/cv/q2`, q3: `${APP}/cv/q3` });
    assert.equal(ghl.contacts.find(contact => contact.id === "q2")!.customFields.find(field => field.id === "pp")!.value, TOO_MANY_POSITIONS, "the positions are left as they were");
  } finally { restore(); await proxy.dispose(); }
});

for (const [status, reason] of [[400, "rejected"], [422, "rejected"], [404, "not_in_ghl"]] as const) {
  test(`GHL answering ${status} for one player skips and lists that player (${reason}) and the press goes on; the next press skips them again and settles`, async () => {
    const { proxy, database, env } = await world(trio({}, {}, {})), restore = quiet();
    try {
      const run = await switchCvLinks(env, refusing({ q2: status }), ADMIN, APP);
      assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining], [2, 1, null, 0]);
      assert.deepEqual(run.skips.filter(skip => skip.reason === reason).map(skip => [skip.contactId, skip.name]), [["q2", "First q2 Last"]]);
      assert.equal(run.skipped[reason], 1);
      assert.deepEqual(await cvUrls(database), { q1: `${APP}/cv/q1`, q2: drive("q2"), q3: `${APP}/cv/q3` }, "the refused player keeps the Drive link in the copy");
      assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta.contactId), ["q1", "q3"], "no audit row for a change GHL refused");
      const again = await switchCvLinks(env, refusing({ q2: status }), ADMIN, APP);
      assert.deepEqual([again.switched, again.skippedNow, again.failed, again.remaining], [0, 1, null, 0], "nothing else changes and the count settles at 0");
    } finally { restore(); await proxy.dispose(); }
  });
}

test("refused players at the front of the plan never stall a press: it plans again past them and switches the next player", async () => {
  const { proxy, database, env } = await world(trio({}, {}, {})), restore = quiet();
  try {
    for (const press of [1, 2]) {
      const run = await switchCvLinks(env, refusing({ q1: 422, q2: 404 }), ADMIN, APP, { batch: 2 });
      assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining], [press === 1 ? 1 : 0, 2, null, 0], `press ${press}`);
    }
    assert.deepEqual(await cvUrls(database), { q1: drive("q1"), q2: drive("q2"), q3: `${APP}/cv/q3` }, "q3 switched on the first press");
  } finally { restore(); await proxy.dispose(); }
});

test("a contact GHL does not have any more is skipped and listed as not in GHL, and the count settles", async () => {
  const { proxy, env } = await world(trio({}, {}, {})), restore = quiet();
  try {
    ghl.contacts = ghl.contacts.filter(contact => contact.id !== "q2");
    for (const press of [1, 2]) {
      const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
      assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining, run.skips.filter(skip => skip.reason === "not_in_ghl").map(skip => skip.contactId)], [press === 1 ? 2 : 0, 1, null, 0, ["q2"]], `press ${press}`);
    }
  } finally { restore(); await proxy.dispose(); }
});

test("a player whose GHL contact is too large to copy is skipped and listed (too large), and the press goes on", async () => {
  const { proxy, database, env } = await world(trio({}, {}, {})), restore = quiet();
  try {
    const stored = await database.prepare("SELECT contact_json FROM player_contacts WHERE contact_id = 'q2'").first<{ contact_json: string }>(), copy = JSON.parse(stored!.contact_json) as { custom: Record<string, string> };
    copy.custom.ps = "x".repeat(1_900_000);
    await database.prepare("UPDATE player_contacts SET contact_json = ? WHERE contact_id = 'q2'").bind(JSON.stringify(copy)).run();
    const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining, run.skips.filter(skip => skip.reason === "too_large").map(skip => skip.contactId)], [2, 1, null, 0, ["q2"]]);
    assert.equal(ghlLink("q2"), drive("q2"), "nothing was written to GHL for the player whose copy would not fit");
  } finally { restore(); await proxy.dispose(); }
});

test("a failure every player would meet stops the press: GHL down answers 503, the player's audit row stays (the write may have landed), the rest wait", async () => {
  const { proxy, database, env } = await world(trio({}, {}, {})), restore = quiet();
  try {
    const run = await switchCvLinks(env, refusing({ q2: 503 }), ADMIN, APP);
    assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining], [1, 0, { contactId: "q2", name: "First q2 Last", reason: "ghl" }, 2]);
    assert.equal(ghlLink("q3"), drive("q3"), "q3 was never tried");
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta.contactId), ["q1", "q2"], "an answer that never came may hide a write that landed, so its row is kept");
  } finally { restore(); await proxy.dispose(); }
});

test("a database failure stops the press before any GHL write, and says so", async () => {
  const { proxy, database, env } = await world(trio({}, {})), restore = quiet();
  try {
    const down = { ...env, DB: watched(database, sql => { if (AUDIT_INSERT.test(sql)) throw new Error("D1 is down"); }) };
    const run = await switchCvLinks(down, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.switched, run.failed?.reason, run.remaining, puts().length], [0, "other", 2, 0]);
  } finally { restore(); await proxy.dispose(); }
});

test("a crash after GHL took the write loses nothing: the old link is already in its audit row, and a sync before the next press does not hide it", async () => {
  const { proxy, database, env } = await world(trio({})), restore = quiet();
  try {
    let wrote = false;
    const config: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => { const answer = await ghlFetch(ghl)(input as string, init); if (init?.method === "PUT") wrote = true; return answer; }) as typeof fetch };
    const dying = { ...env, DB: watched(database, () => { if (wrote) throw new Error("the Worker was stopped"); }) };
    const run = await switchCvLinks(dying, config, ADMIN, APP);
    assert.deepEqual([run.switched, run.failed?.reason], [0, "other"]);
    assert.equal(ghlLink("q1"), `${APP}/cv/q1`, "GHL took the new link");
    assert.equal((await cvUrls(database)).q1, drive("q1"), "the copy was not updated");
    await refreshPlayer(configFor(ghl), database, "q1");
    assert.equal((await cvUrls(database)).q1, `${APP}/cv/q1`, "a sync now shows the player as switched");
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => [entry.meta.contactId, entry.meta.from]), [["q1", drive("q1")]], "and the old link is still on record");
  } finally { restore(); await proxy.dispose(); }
});

test("the old link comes from GHL live: a CV Link edited in GHL since the last sync is not overwritten, the player is skipped and listed, and after a sync it is switched with the edited link kept", async () => {
  const { proxy, database, env } = await world(trio({}, {})), restore = quiet();
  try {
    const edited = "https://drive.google.com/file/d/EDITEDINGHLAAAA/view";
    ghl.contacts.find(contact => contact.id === "q1")!.customFields.find(field => field.id === "cv")!.value = edited;
    const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.switched, run.skippedNow, run.failed, run.remaining, run.skips.filter(skip => skip.reason === "changed_in_ghl").map(skip => skip.contactId)], [1, 1, null, 0, ["q1"]]);
    assert.equal(ghlLink("q1"), edited, "the edit made in GHL is still there");
    assert.deepEqual(puts().map(call => call.path), ["/contacts/q2"], "no write for the player left alone");
    await refreshPlayer(configFor(ghl), database, "q1");
    const next = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([next.switched, next.skippedNow], [1, 0]);
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => [entry.meta.contactId, entry.meta.from]), [["q2", drive("q2")], ["q1", edited]], "the audit row keeps the link GHL had");
  } finally { restore(); await proxy.dispose(); }
});

// ---------------------------------------------------------------- the read budget

test("Update checks storage only until it has its batch: 40 portal CVs cost 25 reads, not 40; the others wait, counted as remaining", async () => {
  const many = Array.from({ length: 40 }, (_, at) => ({ id: `m${String(at).padStart(2, "0")}`, kind: "portal" as const }));
  const { proxy, env, files } = await world(many), restore = quiet(), { bucket, reads } = countedReads(files);
  try {
    const run = await switchCvLinks({ ...env, PORTAL_FILES: bucket }, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.switched, run.remaining, reads.count], [CV_LINK_BATCH, 40 - CV_LINK_BATCH, CV_LINK_BATCH]);
  } finally { restore(); await proxy.dispose(); }
});

test("Preview checks storage for at most the number it is allowed and says how many players it left unchecked", async () => {
  const many = Array.from({ length: 40 }, (_, at) => ({ id: `m${String(at).padStart(2, "0")}`, kind: "portal" as const }));
  const { proxy, env, files } = await world(many), restore = quiet(), { bucket, reads } = countedReads(files);
  try {
    const report = await previewCvLinkSwitch({ ...env, PORTAL_FILES: bucket }, {}, APP, { checks: 10 });
    assert.deepEqual([report.toSwitch, report.unchecked, reads.count], [10, 30, 10]);
    assert.match(cvLinkPreviewText(report), /30 more players not checked in this Preview/);
    const all = await previewCvLinkSwitch(env, {}, APP);
    assert.deepEqual([all.toSwitch, all.unchecked], [40, 0], "inside the allowance every player is checked");
  } finally { restore(); await proxy.dispose(); }
});

test("one query settles who has no CV or no partner copy: 30 legacy CVs and 3 portal CVs cost one statement and three storage reads, and every player is still listed with the reason", async () => {
  const legacy = Array.from({ length: 30 }, (_, at) => ({ id: `l${String(at).padStart(2, "0")}`, kind: "legacy" as const }));
  const { proxy, database, env, files } = await world([...legacy, { id: "p1", kind: "portal" }, { id: "p2", kind: "portal" }, { id: "p3", kind: "portal" }]), restore = quiet(), { bucket, reads } = countedReads(files);
  try {
    let statements = 0;
    const report = await previewCvLinkSwitch({ ...env, DB: watched(database, () => { statements += 1; }), PORTAL_FILES: bucket }, {}, APP);
    assert.deepEqual([report.toSwitch, report.skipped.no_partner_copy, report.unchecked, reads.count], [3, 30, 0, 3]);
    assert.ok(statements <= 3, `${statements} statements`);
    assert.equal(report.skips.filter(skip => skip.reason === "no_partner_copy").length, 30);
  } finally { restore(); await proxy.dispose(); }
});

test("the head-only check gives the answer the hosted link gives, for every kind of CV and a CV whose file is gone", async () => {
  const { proxy, database, env } = await world(MIX), restore = quiet();
  try {
    const answers: Record<string, boolean> = {};
    for (const player of MIX.filter(entry => entry.kind !== "none")) {
      const row = (await approvedCv(database, player.id))!, file = await hostedCv(env, row);
      await file?.body.cancel();
      const available = await redact.hostedCvAvailable(env, row);
      assert.equal(available, Boolean(file), `${player.id} (${player.kind})`);
      answers[player.id] = available;
    }
    assert.deepEqual(answers, { p1: true, p2: true, p3: true, p4: false, p5: false, p7: true, p8: false, p9: true });
  } finally { restore(); await proxy.dispose(); }
});

// ---------------------------------------------------------------- the target address, the write gate in Preview, the registry key

test("Preview names the address links get; with writes allowed only a link on that address counts as switched, so a wrong address is repaired; where Update cannot write any address counts", async () => {
  const wrong = "https://wrong.example.test";
  const { proxy, database, env } = await world([{ id: "w1", kind: "portal", link: `${wrong}/cv/w1` }, { id: "w2", kind: "portal" }]), restore = quiet();
  try {
    const preview = await previewCvLinkSwitch(env, {}, APP);
    assert.equal(preview.target, APP);
    assert.deepEqual(preview.next.map(player => player.contactId), ["w1", "w2"], "a link on another address is not switched");
    const readOnly = await previewCvLinkSwitch(env, { readOnly: true }, APP);
    assert.deepEqual([readOnly.toSwitch, readOnly.skipped.already_portal], [1, 1], "where Update cannot write, production's links must not show as changes");
    const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.deepEqual([run.target, run.switched], [APP, 2]);
    assert.deepEqual(await cvUrls(database), { w1: `${APP}/cv/w1`, w2: `${APP}/cv/w2` });
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => [entry.meta.contactId, entry.meta.from]), [["w1", `${wrong}/cv/w1`], ["w2", drive("w2")]], "the wrong link is kept in the audit row");
  } finally { restore(); await proxy.dispose(); }
});

test("Preview shows the https and domain refusals Update applies, with the same text", async () => {
  const { proxy, env } = await world([{ id: "g1", kind: "portal" }]);
  try {
    const stub = "http://127.0.0.1:9";
    for (const [baseUrl, origin, writes] of [[undefined, "http://localhost:3000", "not_https"], [stub, "http://localhost:3000", "no_domain"], [undefined, "https://localhost", "no_domain"], [stub, "http://127.0.0.1:3102", null], [undefined, APP, null]] as const) {
      const report = await previewCvLinkSwitch(env, { baseUrl }, origin);
      assert.deepEqual([report.writes, report.toSwitch], [writes ? { allowed: false, reason: writes } : { allowed: true }, 1], `${origin} ${baseUrl}`);
      if (!writes) continue;
      assert.ok(cvLinkPreviewText(report).endsWith(CV_LINK_WRITES_REFUSED[writes]), "Preview says why Update would not write");
      await assert.rejects(switchCvLinks(env, { ...configFor(ghl), baseUrl }, ADMIN, origin), (error: unknown) => error instanceof CvError && error.status === 409 && error.message === CV_LINK_WRITES_REFUSED[writes]);
    }
    assert.equal(puts().length, 0);
  } finally { await proxy.dispose(); }
});

test("the registry names the CV Link field by its key, so no code finds it by its visible label, and the browser's form carries no write binding", () => {
  const specs = editSpecs(withLink(person("c1", "Ann", "One"), "https://drive.google.com/file/d/AAAAAAAAAA/view") as never, FIELDS);
  const named = specs.filter(spec => "id" in spec.write && spec.write.registry === "cvUrl");
  assert.deepEqual(named.map(spec => [spec.key, spec.label, spec.value]), [["cf.cv", "CV Link", "https://drive.google.com/file/d/AAAAAAAAAA/view"]]);
  assert.doesNotMatch(JSON.stringify(editForm(specs)), /registry|cvUrl/);
});

test("a refused save says why by its code, not by its words: not found, invalid with its fields, nothing changed", async () => {
  const { proxy, database } = await world(trio({})), restore = quiet();
  try {
    const refusal = (changes: unknown, contactId = "q1") => savePlayerEdit(configFor(ghl), database, ADMIN, contactId, changes).then(() => null, (error: unknown) => error instanceof EditError ? [error.status, error.code, Object.keys(error.errors)] : error);
    assert.deepEqual(await refusal({ "std.firstName": "Ann" }, "nobody"), [404, "not_found", []]);
    assert.deepEqual(await refusal({ "std.email": "nope" }), [400, "invalid", ["std.email"]]);
    assert.deepEqual(await refusal({ "std.firstName": "First q1" }), [400, "nothing_changed", []]);
    assert.equal(await refusal({ "std.firstName": "Zed" }), null);
  } finally { restore(); await proxy.dispose(); }
});

test("every reason a report lists for a player who is not switched is in the closed set and has a label: Preview reaches the plan's, Update the ones found while writing", async () => {
  const mixed: Player[] = [{ id: "a1", kind: "portal" }, { id: "a2", kind: "legacy" }, { id: "a3", kind: "none" }, { id: "a4", kind: "portal", link: `${APP}/cv/a4` }, { id: "a5", kind: "portal" },
    { id: "a6", kind: "portal" }, { id: "a7", kind: "portal" }, { id: "a8", kind: "portal" }, { id: "a9", kind: "portal" }];
  const { proxy, database, env, files } = await world(mixed, { portalOnly: true }), restore = quiet();
  try {
    const stored = await database.prepare("SELECT contact_json FROM player_contacts WHERE contact_id = 'a9'").first<{ contact_json: string }>(), copy = JSON.parse(stored!.contact_json) as { custom: Record<string, string> };
    copy.custom.ps = "x".repeat(1_900_000);
    await database.prepare("UPDATE player_contacts SET contact_json = ? WHERE contact_id = 'a9'").bind(JSON.stringify(copy)).run();
    ghl.contacts = ghl.contacts.filter(contact => contact.id !== "a6");
    ghl.contacts.find(contact => contact.id === "a8")!.customFields.find(field => field.id === "cv")!.value = "https://drive.google.com/file/d/EDITEDINGHLAAAA/view";
    const unreadable = { ...env, PORTAL_FILES: failingGet(files, "/a5/") };
    const preview = await previewCvLinkSwitch(unreadable, {}, APP), run = await switchCvLinks(unreadable, refusing({ a7: 400 }), ADMIN, APP);
    const listed = [...new Set([...preview.skips, ...run.skips].map(skip => skip.reason))].sort();
    assert.deepEqual(listed, [...cvLink.CV_LINK_SKIPS].sort());
    for (const reason of listed) assert.ok(cvLink.CV_LINK_SKIP_LABEL[reason].length > 10, reason);
    assert.deepEqual(Object.keys(run.skipped).sort(), [...cvLink.CV_LINK_SKIPS].sort(), "a report counts every reason");
    assert.equal(run.switched, 1, "only a1 is switched");
  } finally { restore(); await proxy.dispose(); }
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

// ---------------------------------------------------------------- issue #667: the switch after each approval and each partner copy confirmation

const LOOP = "http://127.0.0.1:3000";
const notSwitched = async (database: D1Database) => (await auditRows(database, CV_LINK_NOT_SWITCHED_ACTION)).map(entry => [entry.actor_user_id, entry.meta.contactId, entry.meta.reason, entry.meta.trigger]);

test("#667 after an approval: a portal CV and a staff-attached image-only CV are switched through the batch's write (GHL first, the old link kept), and a second approval writes nothing more", async () => {
  const { proxy, database, env } = await world([{ id: "a1", kind: "portal" }, { id: "a2", kind: "attached_image", link: "https://cdn.example.test/a2.pdf" }]), restore = quiet();
  try {
    assert.deepEqual(await switchCvLinkAfter(env, configFor(ghl), APP, { id: "staff-1" }, "a1", "approval"), { kind: "switched" });
    assert.deepEqual(await switchCvLinkAfter(env, configFor(ghl), APP, ADMIN, "a2", "approval"), { kind: "switched" });
    assert.deepEqual(puts().map(call => [call.path, call.body]), ["a1", "a2"].map(id => [`/contacts/${id}`, { customFields: [{ id: "cv", field_value: `${APP}/cv/${id}` }] }]));
    assert.deepEqual([ghlLink("a1"), ghlLink("a2")], [`${APP}/cv/a1`, `${APP}/cv/a2`]);
    assert.deepEqual(await cvUrls(database), { a1: `${APP}/cv/a1`, a2: `${APP}/cv/a2` }, "list_json.cvUrl matches GHL");
    // The audit row keeps the old link, with who approved and what started it; the player's activity shows the edit.
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => [entry.actor_user_id, entry.meta]),
      [["staff-1", { contactId: "a1", from: drive("a1"), to: `${APP}/cv/a1`, trigger: "approval" }], ["admin-1", { contactId: "a2", from: "https://cdn.example.test/a2.pdf", to: `${APP}/cv/a2`, trigger: "approval" }]]);
    assert.equal((await auditRows(database, "player.edited")).length, 2);
    // Again (a replaced CV, or a partner copy confirmed later): already the portal link, so no GHL write and no row at all.
    assert.deepEqual(await switchCvLinkAfter(env, configFor(ghl), APP, ADMIN, "a1", "partner_copy"), { kind: "not_switched", reason: "already_portal" });
    assert.equal(puts().length, 2);
    assert.equal((await auditRows(database, "cv.link_switched")).length + (await auditRows(database, CV_LINK_NOT_SWITCHED_ACTION)).length, 2);
  } finally { restore(); await proxy.dispose(); }
});

test("#667 a legacy or imported CV whose hosted link shows CV not available is skipped at approval and switched when its partner copy is confirmed", async () => {
  const { proxy, database, env } = await world([{ id: "l1", kind: "legacy" }]), restore = quiet();
  try {
    assert.deepEqual(await switchCvLinkAfter(env, configFor(ghl), APP, ADMIN, "l1", "approval"), { kind: "not_switched", reason: "no_partner_copy" });
    assert.equal(puts().length, 0, "nothing is written while the hosted link says CV not available");
    assert.equal((await cvUrls(database)).l1, drive("l1"));
    assert.deepEqual(await notSwitched(database), [["admin-1", "l1", "no_partner_copy", "approval"]]);
    await putPartnerCopy(env, "l1");
    assert.deepEqual(await switchCvLinkAfter(env, configFor(ghl), APP, ADMIN, "l1", "partner_copy"), { kind: "switched" });
    assert.equal(ghlLink("l1"), `${APP}/cv/l1`);
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta), [{ contactId: "l1", from: drive("l1"), to: `${APP}/cv/l1`, trigger: "partner_copy" }]);
  } finally { restore(); await proxy.dispose(); }
});

test("#667 never writes under GHL_READ_ONLY, on staging, without APP_URL or for a portal-only player: the CV history says why and the copy is unchanged", async () => {
  const { proxy, database, env } = await world([{ id: "g1", kind: "portal" }], { portalOnly: true }), restore = quiet();
  try {
    const cases: [GhlConfig | null, string | null, string, string][] = [
      [{ ...configFor(ghl), readOnly: true }, APP, "g1", "read_only"], [{ ...configFor(ghl), readOnly: false, stagingWrites: true }, APP, "g1", "staging"],
      [configFor(ghl), null, "g1", "no_app_url"], [null, APP, "g1", "no_app_url"], [configFor(ghl), "http://localhost:3000", "g1", "no_domain"], [configFor(ghl), APP, "skipped-1", "not_in_ghl"], [configFor(ghl), APP, "no-copy-yet", "no_copy"],
    ];
    for (const [config, origin, contactId, reason] of cases) assert.deepEqual(await switchCvLinkAfter(env, config, origin, ADMIN, contactId, "approval"), { kind: "not_switched", reason }, reason);
    assert.equal(ghl.calls.filter(call => call.method !== "GET" && call.path !== "/contacts/search").length, 0, "no GHL write");
    assert.equal((await cvUrls(database)).g1, drive("g1"));
    assert.deepEqual((await notSwitched(database)).map(row => row[2]), cases.map(entry => entry[3]));
    assert.equal((await auditRows(database, "cv.link_switched")).length, 0);
  } finally { restore(); await proxy.dispose(); }
});

test("#667 a GHL failure keeps the approval: nothing thrown, the copy unchanged, no switch row for a write GHL refused, and the reason recorded for the batch switch to repeat", async () => {
  const { proxy, database, env } = await world([{ id: "x1", kind: "portal" }, { id: "x2", kind: "portal" }]), restore = quiet();
  try {
    assert.deepEqual(await switchCvLinkAfter(env, refusing({ x1: 403 }), APP, ADMIN, "x1", "approval"), { kind: "not_switched", reason: "ghl" });
    assert.deepEqual(await switchCvLinkAfter(env, refusing({ x2: 422 }), APP, ADMIN, "x2", "approval"), { kind: "not_switched", reason: "rejected" });
    // OQ2: one try only. A GHL that answers 503 once and would then accept gets one PUT, and the failure is recorded for the batch switch.
    let tries = 0;
    const flaky: GhlConfig = { ...configFor(ghl), fetchImpl: (async (input: unknown, init?: RequestInit) => {
      if (init?.method === "PUT") { tries += 1; if (tries === 1) return new Response("busy", { status: 503 }); }
      return ghlFetch(ghl)(input as string, init);
    }) as typeof fetch };
    assert.deepEqual(await switchCvLinkAfter(env, flaky, APP, ADMIN, "x2", "approval"), { kind: "not_switched", reason: "ghl" });
    assert.equal(tries, 1, "no second PUT");
    // A database that fails is still no throw.
    const broken = { ...env, DB: watched(env.DB, sql => { if (sql.includes("FROM player_contacts p")) throw new Error("D1 down"); }) };
    assert.deepEqual(await switchCvLinkAfter(broken, configFor(ghl), APP, ADMIN, "x1", "approval"), { kind: "not_switched", reason: "other" });
    // A database gone altogether (every prepare throws, as after the request): still no throw, even for the row that records it.
    const gone = { ...env, DB: watched(env.DB, () => { throw new Error("D1 gone"); }) };
    assert.deepEqual(await switchCvLinkAfter(gone, configFor(ghl), APP, ADMIN, "x2", "approval"), { kind: "not_switched", reason: "other" });
    assert.deepEqual(await cvUrls(database), { x1: drive("x1"), x2: drive("x2") });
    // A refused write (4xx) removes its old-link row; a 5xx may have landed, so that row stays and the CV history says the change may not be saved.
    assert.deepEqual((await auditRows(database, "cv.link_switched")).map(entry => entry.meta.contactId), ["x2"]);
    assert.deepEqual((await notSwitched(database)).map(row => [row[1], row[2]]), [["x1", "ghl"], ["x2", "rejected"], ["x2", "ghl"], ["x1", "other"]], "the gone database records nothing, and does not throw");
    // The batch switch then takes them, as it is safe to repeat.
    const run = await switchCvLinks(env, configFor(ghl), ADMIN, APP);
    assert.equal(run.switched, 2);
  } finally { restore(); await proxy.dispose(); }
});

test("#667 the hooks: an approval starts the partner copy and then switches the link (by the approving account), a Confirm switches it, read-only writes nothing; the CV history shows each", async () => {
  const { proxy, database, files, env } = await world([{ id: "h1", kind: "portal" }, { id: "h2", kind: "legacy" }, { id: "h3", kind: "portal" }]), restore = quiet();
  try {
    const waits: Promise<unknown>[] = [];
    await withBindings(database, files, async () => {
      (await afterApproveHook("staff-1"))("h1", 1);
      (await afterApproveHook("admin-1"))("h2", 1);
    }, { APP_URL: LOOP }, waits);
    await Promise.all(waits.splice(0));
    assert.equal(ghlLink("h1"), `${LOOP}/cv/h1`);
    assert.equal(ghlLink("h2"), drive("h2"), "a legacy CV waits for its partner copy");
    await putPartnerCopy(env, "h2");
    await withBindings(database, files, async () => (await afterConfirmHook("admin-1"))("h2"), { APP_URL: LOOP }, waits);
    await Promise.all(waits.splice(0));
    assert.equal(ghlLink("h2"), `${LOOP}/cv/h2`);
    // Read-only (staging with its GHL switch off): nothing written, the reason recorded.
    await withBindings(database, files, async () => (await afterApproveHook("admin-1"))("h3", 1), { APP_URL: LOOP, GHL_READ_ONLY: "true" }, waits);
    await Promise.all(waits.splice(0));
    const review = await readCvReview(database, "h2"), titles = cvHistoryItems(review!.history, Date.now(), review!.prefillUploads, review!.cvLinks).map(item => item.title);
    assert.deepEqual(titles.slice(0, 2), [
      `GHL CV Link set to the portal link by admin-1 name. Old link: ${drive("h2")}`,
      "GHL CV Link not set: the hosted link shows CV not available until a partner copy is confirmed.",
    ]);
    const h3 = await readCvReview(database, "h3");
    assert.equal(cvHistoryItems(h3!.history, Date.now(), [], h3!.cvLinks)[0].title, "GHL CV Link not set: GHL is read-only here.");
    assert.equal(ghlLink("h3"), drive("h3"));
    assert.equal(puts().length, 2, "one write each for h1 and h2");
    assert.equal((await auditRows(database, "cv.link_switched")).find(entry => entry.meta.contactId === "h1")?.actor_user_id, "staff-1", "the approving account acts");
  } finally { restore(); await proxy.dispose(); }
});

test("#667 the admin's Approve on CV Review (the status route) runs the switch after the response, as the admin who approved; the approval answers 200 whatever the switch does", async () => {
  const { proxy, database, files } = await world([{ id: "m1", kind: "none" }]), restore = quiet();
  try {
    // An own CV in Own CV check (a legacy CV): the admin approves it, its hosted link waits for the partner copy.
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('m1','staff-1','m1','own','own_check','cv/m1/x.pdf','cv.pdf',?,?)").bind(AT, AT).run();
    await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES ('m1','staff-1','not_started','own_check',NULL,?)").bind(AT).run();
    const waits: Promise<unknown>[] = [];
    const response = await withBindings(database, files, async () => statusRoute(routeRequest("/api/cv-review/m1/status", { to: "approved" }, await cookieFor(database, "admin-1")), { params: Promise.resolve({ id: "m1" }) }), { APP_URL: LOOP }, waits);
    assert.equal(response.status, 200);
    await Promise.all(waits);
    assert.deepEqual(await notSwitched(database), [["admin-1", "m1", "no_partner_copy", "approval"]]);
    assert.equal(puts().length, 0);
  } finally { restore(); await proxy.dispose(); }
});

test("#667 a staff-attached image-only CV: the attach hook waits for the partner copy's answer (the Worker refuses it for having no text layer), so the hosted link shows it and the link is switched", async () => {
  const { proxy, database, files } = await world([{ id: "i1", kind: "legacy" }]), restore = quiet();
  try {
    await database.prepare("UPDATE player_cv_events SET note = ? WHERE contact_id = 'i1' AND to_status = 'approved'").bind(CV_ATTACHED_NOTE).run();
    // The Worker answers after a while, as the real one does: a switch that did not wait for it would see no partner copy yet.
    const worker = { fetch: async () => { await new Promise(done => setTimeout(done, 500)); return Response.json({ error: "no_text_layer" }, { status: 422, headers: { "x-redactor-version": String(REDACTOR_VERSION) } }); } } as unknown as Fetcher;
    const waits: Promise<unknown>[] = [];
    await withBindings(database, files, async () => (await afterApproveHook("admin-1", true))("i1", 1), { APP_URL: LOOP, CV_REDACT: worker }, waits);
    await Promise.all(waits);
    assert.equal(ghlLink("i1"), `${LOOP}/cv/i1`, "switched once the refusal was stored");
    assert.deepEqual(await notSwitched(database), []);
  } finally { restore(); await proxy.dispose(); }
});
