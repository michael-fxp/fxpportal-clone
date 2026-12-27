import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument } from "pdf-lib";
import { POST as decision } from "../src/app/api/player/cv/decision/route";
import { GET as ownFile } from "../src/app/api/player/cv/file/route";
import { GET as reviewFile } from "../src/app/api/cv-review/[id]/file/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { GET as redactedRoute } from "../src/app/api/cv-review/[id]/redacted/route";
import { GET as partnerCopyRoute } from "../src/app/api/cv-review/[id]/partner-copy/route";
import { POST as prepareRoute } from "../src/app/api/cv-review/[id]/redaction/prepare/route";
import { POST as reviewedRoute } from "../src/app/api/cv-review/[id]/redaction/reviewed/route";
import { POST as confirmRoute } from "../src/app/api/cv-review/[id]/redaction/confirm/route";
import { POST as rejectRoute } from "../src/app/api/cv-review/[id]/redaction/reject/route";
import { POST as uploadRoute } from "../src/app/api/cv-review/[id]/redaction/upload/route";
import { GET as publicFile } from "../src/app/cv/[slug]/[id]/file/route";
import { GET as hostedFile } from "../src/app/cv/[slug]/file/route";
import { CV_ATTACHED_NOTE, CV_ATTACHED_WITH_COPY_NOTE, CV_IMPORTED_NOTE } from "../src/lib/cv-ghl-import";
import { CV_PARTNER_HINT } from "../src/components/cv-card";
import { publicCvFile, publicCvPage } from "../src/lib/cv";
import { REDACTOR_VERSION, SHOWN_AS_IS_NOTICE, candidateNotice, cleanValues, hashedValues, isPartnerKeyOf, isStemOf, partnerScale, redactionStem } from "../src/lib/cv-redact";
import type { ContactValue, PartnerSection } from "../src/lib/cv-redact";
import { attachmentDisposition } from "../src/lib/player-approvals";
import { createAccountAuth } from "../src/server/account-auth";
import { cvPdfRef } from "../src/server/cv";
import type { CvRow } from "../src/server/cv";
import { readContactValues } from "../src/server/cv-contact-values";
import { confirmPartnerCopy, getRedactedCv, markReviewed, partnerCopyFor, partnerCv, preparePartnerCopy, readPartnerSection, rejectPartnerCopy } from "../src/server/cv-redact";
import type { RedactEnv } from "../src/server/cv-redact";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Plan 0113 (acceptance 9 to 31, as far as unit and route tests reach): contact values from D1 only, the redacted copy and its stored failures, Prepare/Review/Confirm/Not clean with their races
 * on a real local D1 and R2, the admin routes' access rules, and the partner page's file. CV_REDACT is a fake Worker; GHL is a stub on the loopback address that never answers a write.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-redact-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET };
const ORIGINAL = new TextEncoder().encode("%PDF-1.7 original with ann@example.test");
const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, ghlWrites: string[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    if (method !== "GET") ghlWrites.push(url);
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; assert.deepEqual(ghlWrites, [], "GHL is never written"); });

/** A fake CV_REDACT. `redact` decides the answer of /redact; /assemble answers a PDF made from the page bytes. Every call is recorded. */
type Call = { path: string; values?: ContactValue[]; pages?: number; sizes?: string };
function fakeWorker(redact: (call: Call) => Response | Promise<Response> = () => ok()) {
  const calls: Call[] = [];
  const worker = {
    async fetch(input: RequestInfo | URL, init?: RequestInit) {
      const request = new Request(input, init), path = new URL(request.url).pathname, form = await request.formData();
      if (path === "/redact") { const call = { path, values: JSON.parse(String(form.get("values"))) as ContactValue[] }; calls.push(call); return redact(call); }
      const pages = form.getAll("pages") as File[], call = { path, pages: pages.length, sizes: String(form.get("sizes")) }; calls.push(call);
      const bytes = new Uint8Array(await new Blob(pages).arrayBuffer());
      return new Response(new Blob([new TextEncoder().encode("%PDF-1.7 assembled "), bytes]), { headers: { "content-type": "application/pdf", "x-redactor-version": String(REDACTOR_VERSION) } });
    },
  } as unknown as Fetcher;
  return { worker, calls };
}
const SIZES = JSON.stringify([[595, 842], [595, 842]]);
const ok = (body = "%PDF-1.7 redacted", sizes = SIZES) => new Response(body, { headers: { "content-type": "application/pdf", "x-redactor-version": String(REDACTOR_VERSION), "x-redact-count": "3", "x-page-sizes": sizes } });
const refuse = (status: number, error: string, version = REDACTOR_VERSION) => Response.json({ error }, { status, headers: { "x-redactor-version": String(version) } });

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, `Name ${id}`, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
const AT = "2026-11-01T10:00:00.000Z";
/** A player account, its submission (with a WhatsApp number) and an approved CV of `source`. */
async function approvedCv(database: D1Database, files: R2Bucket, id: string, { source = "own", approvals = 1, status = "approved" }: { source?: string; approvals?: number; status?: string } = {}) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES (?,?,?,'player','active',1,0,0)").bind(id, id, `${id}@example.test`).run();
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,?,?,'[]','approved',?)")
    .bind(`s-${id}`, AT, AT, AT, `${id}@example.test`, `parent-${id}@example.test`, `c-${id}`, JSON.stringify({ phoneCountry: "ph", whatsappNational: "917 123 4567" }), id).run();
  const key = `cv/c-${id}/${"a".repeat(32)}.pdf`;
  await files.put(key, ORIGINAL, { httpMetadata: { contentType: "application/pdf" } });
  await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)").bind(`c-${id}`, id, `Player ${id}`, source, status, key, "Ann CV final.pdf", AT, AT).run();
  for (let n = 0; n < approvals; n++) await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,created_at) VALUES (?,?,?,?,?)").bind(`c-${id}`, id, "ready_for_player", "approved", AT).run();
  return (await database.prepare("SELECT * FROM player_cvs WHERE contact_id = ?").bind(`c-${id}`).first<CvRow>())!;
}

type Portal = { database: D1Database; files: R2Bucket; env: RedactEnv; waits: Promise<unknown>[]; setWorker: (worker?: Fetcher) => void };
async function withPortal(run: (portal: Portal) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  const bindings: Record<string, unknown> = { DB: database, PORTAL_FILES: files, ...ENV }, waits: Promise<unknown>[] = [];
  global[CONTEXT] = { env: bindings, cf: {}, ctx: { waitUntil: (work: Promise<unknown>) => { waits.push(work); }, passThroughOnException: () => undefined } };
  resetFieldCache();
  const env = bindings as unknown as RedactEnv;
  try { await run({ database, files, env, waits, setWorker: worker => { bindings.CV_REDACT = worker; } }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const get = (path: string, cookie = "", extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: { host: "portal.test", ...(cookie ? { cookie } : {}), ...extra } });
const post = (path: string, cookie: string, body: unknown, extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, { "content-type": "application/json", ...extra }), body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const publicParams = (version: string, id: string) => ({ params: Promise.resolve({ slug: version, id }) });
const listKeys = async (files: R2Bucket, prefix = "cv-redacted/") => (await files.list({ prefix })).objects.map(object => object.key).sort();
const JPEG = (n: number) => new File([new Uint8Array([0xff, 0xd8, 0xff, n, 0xff, 0xd9])], `p${n}.jpg`, { type: "image/jpeg" });
const prepareForm = (stem: string, sha256: string, pages: File[]) => { const form = new FormData(); form.append("stem", stem); form.append("sha256", sha256); for (const page of pages) form.append("pages", page); return form; };

/** Redact, prepare, fetch, review: the state just before Confirm for this admin. */
async function readyToConfirm(env: RedactEnv, row: CvRow, adminId: string, pages = [JPEG(1), JPEG(2)]) {
  const read = await readPartnerSection(env, row, adminId), candidate = read!.section.candidate!;
  assert.equal(candidate.state, "ready");
  const copy = await preparePartnerCopy(env, row, 1, adminId, prepareForm(candidate.stem, candidate.sha256!, pages));
  const object = await partnerCopyFor(env, row, 1, adminId, copy.key, candidate.stem);
  await object!.body.cancel();
  await markReviewed(env, row, 1, adminId, { ...copy, stem: candidate.stem });
  return { ...copy, stem: candidate.stem };
}
const status = async (work: Promise<unknown>) => { try { await work; return 200; } catch (error) { return (error as { status?: number }).status ?? 500; } };

test("plan 0113: key shapes, hashing, links, the hint, Download disposition and the section's words", async () => {
  assert.equal(publicCvPage(2, "c 1"), "/cv/0002/c%201"); assert.equal(publicCvFile(2, "c1"), "/cv/0002/c1/file");
  assert.deepEqual(cleanValues([{ kind: "handle", value: " https://www.instagram.com/ann.k/ " }, { kind: "handle", value: "@ann" }, { kind: "email", value: "  " }]), [{ kind: "handle", value: "ann.k" }, { kind: "handle", value: "ann" }]);
  assert.deepEqual(hashedValues([{ kind: "phone", value: "1" }, { kind: "email", value: "B@x" }, { kind: "email", value: "b@x" }]), [["email", "b@x"], ["phone", "1"]]);
  const stem = await redactionStem("c1", 3, "cv/c1/x.pdf", [{ kind: "email", value: "a@b" }]);
  assert.match(stem, /^cv-redacted\/c1\/0003-[0-9a-f]{16}$/); assert.ok(isStemOf(stem, "c1", 3)); assert.ok(!isStemOf(stem, "c1", 2));
  assert.equal(stem, await redactionStem("c1", 3, "cv/c1/x.pdf", [{ kind: "email", value: "A@B " }]), "values are normalised before hashing");
  assert.notEqual(stem, await redactionStem("c1", 4, "cv/c1/x.pdf", [{ kind: "email", value: "a@b" }]), "a new approval is a new stem (13)");
  assert.ok(isPartnerKeyOf("cv-redacted/c1/0003-partner-0123456789abcdef.pdf", "c1", 3)); assert.ok(!isPartnerKeyOf("cv-redacted/c2/0003-partner-0123456789abcdef.pdf", "c1", 3));
  assert.equal(partnerScale(595, 842), 2); assert.ok(partnerScale(1191, 1684) * 1684 <= 3400, "A3 fits 3400 px");
  assert.match(attachmentDisposition("Ann CV.pdf"), /^attachment; filename="Ann CV.pdf"/);
  assert.equal(CV_PARTNER_HINT, "Clubs can open this link after the FUTXPERFORM team checks your CV.");
  const published = { confirmationId: "x", stem, key: "k", sha256: "s", by: "Bo", at: AT };
  const words = (section: PartnerSection) => candidateNotice(section)?.text;
  assert.equal(words({ candidate: { stem, state: "failed", reason: "no_text_layer" } }), "Partners cannot see this CV: the PDF has no selectable text.");
  assert.equal(words({ candidate: { stem, state: "failed", reason: "no_text_layer", shownAsIs: true } }), SHOWN_AS_IS_NOTICE, "issue #742: never says hidden when the hosted link shows the CV");
  assert.equal(words({ published, candidate: { stem, state: "failed", reason: "rejected" } }), "The new partner copy could not be made: an admin marked the partner copy as not clean.");
  assert.equal(words({ candidate: { stem, state: "ready" } }), "Check the partner copy before partners can see it.");
  assert.equal(words({ published, candidate: { stem, state: "ready" } }), "Check the new partner copy. Partners see the published copy until you confirm it.");
  assert.equal(words({ candidate: { stem, state: "pending" } }), "The partner copy is being made. Reload the page in a minute.");
  assert.equal(words({ valuesUnavailable: true }), "The partner copy could not be checked. Reload the page.");
  assert.equal(words({ valuesUnavailable: true, published }), undefined, "with a published copy the unreadable values only hide the candidate");
});

test("12, 14a: contact values come from D1 only (contact copy, submissions, guardian, account, CV answers); a purged submission is skipped; a broken source makes them unavailable", async () => {
  await withPortal(async ({ database, files }) => {
    await approvedCv(database, files, "ann");
    await database.prepare("INSERT INTO ghl_fields(id,field_key,name,data_type,updated_at) VALUES ('rLlV5qRoMkRVYgch85zQ','contact.instagram_handle','Instagram Handle','TEXT',?)").bind(AT).run();
    const copy = { id: "c-ann", email: "copy@example.test", phone: "+639170000001", address1: "12 Fake Street", postalCode: "1000", additionalEmails: ["alt@example.test"], custom: { "contact.instagram_handle": "@ann.k", qi1QYbPb6faftRHYwpGR: "+639170000002" } };
    await database.prepare("INSERT INTO player_contacts(contact_id,email,status,added_by,created_at,updated_at,contact_json,contact_copied_at) VALUES ('c-ann','pc@example.test','active','x',?,?,?,?)").bind(AT, AT, JSON.stringify(copy), AT).run();
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,purged_at) VALUES ('s-old',?,?,?,'old@example.test','c-ann','{}','[]','rejected',?)").bind(AT, AT, AT, AT).run();
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,submitted_answers,updated_at) VALUES ('c-ann',?,?,?)")
      .bind(JSON.stringify({ contact: { phone: "0917 555 0199", email: "" }, references: [{ name: "Coach", role: "", phone: "0918 222 3333", email: "coach@example.test" }] }), JSON.stringify({ contact: { phone: "", email: "cvform@example.test" }, references: [] }), AT).run();
    const values = await readContactValues(database, "c-ann");
    assert.ok(values);
    const has = (kind: string, value: string) => assert.ok(values.some(entry => entry.kind === kind && entry.value === value), `${kind} ${value}`);
    for (const value of ["pc@example.test", "copy@example.test", "alt@example.test", "ann@example.test", "parent-ann@example.test", "coach@example.test", "cvform@example.test"]) has("email", value);
    for (const value of ["+639170000001", "+639170000002", "917 123 4567", "0917 555 0199", "0918 222 3333"]) has("phone", value);
    assert.ok(values.some(entry => entry.kind === "phone" && entry.value.endsWith("9171234567")), "the full WhatsApp number");
    has("address", "12 Fake Street"); has("postal", "1000"); has("handle", "ann.k");
    assert.ok(!values.some(entry => entry.value === "old@example.test"), "a purged submission holds nothing");
    assert.ok(!values.some(entry => !entry.value.trim()), "no empty values");

    await database.prepare("UPDATE player_cv_answers SET answers = '[1]' WHERE contact_id = 'c-ann'").run();
    assert.equal(await readContactValues(database, "c-ann"), null, "a CV answers column that is not an object");
    await database.prepare("UPDATE player_cv_answers SET answers = '{}' WHERE contact_id = 'c-ann'").run();
    await database.prepare("UPDATE player_contacts SET contact_json = 'broken' WHERE contact_id = 'c-ann'").run();
    assert.equal(await readContactValues(database, "c-ann"), null, "a copy that cannot be read while contact_copied_at is set");
    await database.prepare("UPDATE player_contacts SET contact_json = '{}', contact_copied_at = NULL WHERE contact_id = 'c-ann'").run();
    await database.prepare("UPDATE onboarding_submissions SET answers_json = 'x' WHERE id = 's-ann'").run();
    assert.equal(await readContactValues(database, "c-ann"), null, "an unpurged submission whose answers are not an object");
  });
});

test("10, 12, 14, 14a: the redacted copy is stored with its sha256 and pages, a repeatable refusal as .failed, anything else writes nothing; no values means no Worker call", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    const row = await approvedCv(database, files, "ann", { source: "generated" });
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,updated_at) VALUES ('c-ann',?,?)").bind(JSON.stringify({ contact: { phone: "", email: "" }, references: [{ phone: "0918 222 3333", email: "" }] }), AT).run();
    let answer: () => Response | Promise<Response> = () => new Response("down", { status: 502, headers: { "x-redactor-version": String(REDACTOR_VERSION) } });
    const { worker, calls } = fakeWorker(() => answer());
    await getRedactedCv(env, "c-ann", 1);
    assert.deepEqual(await listKeys(files), [], "no binding: nothing written");
    setWorker(worker);
    for (const next of [() => new Response("down", { status: 502, headers: { "x-redactor-version": "1" } }), () => refuse(500, "failed"), () => ok("%PDF", SIZES).headers.set("x-redactor-version", "9") as never, () => refuse(422, "no_text_layer", REDACTOR_VERSION + 1), () => new Promise<Response>(() => undefined)]) {
      answer = next as typeof answer;
      await getRedactedCv(env, "c-ann", 1, { timeoutMs: 50 });
      assert.deepEqual(await listKeys(files), [], "5xx, failed, version mismatch or timeout: nothing written");
    }
    assert.ok(calls[0].values!.some(value => value.value === "0918 222 3333"), "14a: a reference phone is sent");
    assert.equal(await getRedactedCv(env, "c-other", 1), undefined, "no approved CV: nothing");
    for (const [code, statusCode] of [["too_large", 413], ["no_text_layer", 422], ["invalid_pdf", 422], ["unsupported_pdf", 422], ["redaction_incomplete", 500]] as const) {
      await database.prepare("UPDATE player_cv_answers SET answers = ? WHERE contact_id = 'c-ann'").bind(JSON.stringify({ contact: { phone: code, email: "" }, references: [] })).run();
      answer = () => refuse(statusCode, code);
      await getRedactedCv(env, "c-ann", 1);
      const failed = (await listKeys(files)).filter(key => key.endsWith(".failed"));
      const texts = await Promise.all(failed.map(async key => (await files.get(key))!.text()));
      assert.ok(texts.includes(code), `${code} is stored`);
    }
    await database.prepare("UPDATE player_cv_answers SET answers = '{}' WHERE contact_id = 'c-ann'").run();
    answer = () => ok();
    await getRedactedCv(env, "c-ann", 1);
    const section = await readPartnerSection(env, row, "admin");
    const stored = await files.head(`${section!.section.candidate!.stem}.pdf`);
    assert.match(stored!.customMetadata!.sha256, /^[0-9a-f]{64}$/); assert.equal(stored!.customMetadata!.pages, SIZES);
    assert.equal(section!.section.candidate!.state, "ready"); assert.equal(section!.section.published, undefined, "no pointer yet");
    const before = calls.length;
    await getRedactedCv(env, "c-ann", 1);
    assert.equal(calls.length, before, "a stored copy is not made again");
    await database.prepare("UPDATE player_cv_answers SET answers = '[1]' WHERE contact_id = 'c-ann'").run();
    await getRedactedCv(env, "c-ann", 1);
    assert.equal(calls.length, before, "12: values unavailable, no Worker call");
    const unreadable = await readPartnerSection(env, row, "admin");
    assert.deepEqual(unreadable!.section, { valuesUnavailable: true }, "15: the candidate part is hidden");
  });
});

test("11: parallel triggers, a success and a failure in both orders: the .pdf wins", async () => {
  for (const order of ["success-first", "failure-first"]) {
    await withPortal(async ({ database, files, env, setWorker }) => {
      const row = await approvedCv(database, files, "ann");
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      let n = 0;
      setWorker(fakeWorker(async () => { const mine = n++; await gate; return (mine === 0) === (order === "success-first") ? ok() : refuse(500, "redaction_incomplete"); }).worker);
      const both = Promise.all([getRedactedCv(env, "c-ann", 1), getRedactedCv(env, "c-ann", 1)]);
      await new Promise(done => setTimeout(done, 50)); release(); await both;
      const keys = await listKeys(files);
      assert.equal(keys.length, 2, `${order}: both answers stored (${keys})`);
      assert.equal((await readPartnerSection(env, row, "admin"))!.section.candidate!.state, "ready", `${order}: .pdf wins`);
    });
  }
});

test("9, 15, 26: afterApprove runs once per approval, on both approval paths only; CV Review's original opens with Download as an attachment", async () => {
  await withPortal(async ({ database, files, waits, setWorker }) => {
    const { worker, calls } = fakeWorker();
    setWorker(worker);
    const admin = await signedIn(database, "admin-a", "admin");
    // Admin path: own_check -> approved.
    await approvedCv(database, files, "bo", { status: "own_check", approvals: 0 });
    assert.equal((await reviewStatus(post("/api/cv-review/c-bo/status", admin, { to: "own_failed", note: "Fix it." }), params("c-bo"))).status, 200);
    assert.equal(waits.length, 0, "a failed check starts nothing");
    await database.prepare("UPDATE player_cvs SET status = 'own_check' WHERE contact_id = 'c-bo'").run();
    assert.equal((await reviewStatus(post("/api/cv-review/c-bo/status", admin, { to: "approved" }), params("c-bo"))).status, 200);
    assert.equal(waits.length, 1, "approve starts one redaction"); await Promise.all(waits);
    assert.equal(calls.filter(call => call.path === "/redact").length, 1);
    assert.ok((await listKeys(files)).some(key => key.startsWith("cv-redacted/c-bo/0001-") && key.endsWith(".pdf")), "version 1 stem");
    // Player path: ready_for_player -> approved (version 2 for a second approval).
    const cy = await signedIn(database, "cy", "player");
    contacts["c-cy"] = { id: "c-cy", type: "customer", contactName: "Player cy", email: "cy@example.test", tags: [] };
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES ('s-cy',?,?,?,'cy@example.test','c-cy','{}','[]','approved','cy')").bind(AT, AT, AT).run();
    const key = `cv/c-cy/${"b".repeat(32)}.pdf`;
    await files.put(key, ORIGINAL, { httpMetadata: { contentType: "application/pdf" } });
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES ('c-cy','cy','Player cy','generated','ready_for_player',?,'cv.pdf',?,?)").bind(key, AT, AT).run();
    await database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,created_at) VALUES ('c-cy','cy','ready_for_player','approved',?)").bind(AT).run();
    const pdfRef = await cvPdfRef(key);
    assert.equal((await decision(post("/api/player/cv/decision", cy, { action: "revise", note: "Change it.", pdfRef }))).status, 200);
    assert.equal(waits.length, 1, "a revision starts nothing");
    await database.prepare("UPDATE player_cvs SET status = 'ready_for_player' WHERE contact_id = 'c-cy'").run();
    assert.equal((await decision(post("/api/player/cv/decision", cy, { action: "approve", pdfRef }))).status, 200);
    assert.equal(waits.length, 2); await Promise.all(waits);
    assert.ok((await listKeys(files)).some(name => name.startsWith("cv-redacted/c-cy/0002-")), "version 2 stem (13)");

    const download = await reviewFile(get("/api/cv-review/c-bo/file?download=1", admin), params("c-bo"));
    assert.match(download.headers.get("content-disposition")!, /^attachment; filename="Ann CV final.pdf"/); await download.body?.cancel();
    const inline = await reviewFile(get("/api/cv-review/c-bo/file", admin), params("c-bo"));
    assert.match(inline.headers.get("content-disposition")!, /^inline/); await inline.body?.cancel();
    const mine = await ownFile(get("/api/player/cv/file?download=1", cy));
    assert.equal(mine.status, 200); assert.match(mine.headers.get("content-disposition")!, /^attachment;/); await mine.body?.cancel();
  });
});

test("16 to 21: Prepare checks stem, sha256 and page count; Review needs the GET; Confirm only this admin's reviewed copy; two admins share one object", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    const { worker, calls } = fakeWorker();
    setWorker(worker);
    const row = await approvedCv(database, files, "ann");
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('a1','Ada','a1@example.test','admin','active',1,0,0),('a2','Ben','a2@example.test','admin','active',1,0,0)").run();
    const first = await readPartnerSection(env, row, "a1");
    assert.equal(first!.section.candidate!.state, "pending"); assert.deepEqual(first!.trigger, { contactId: "c-ann", version: 1 }, "15: neither: one trigger");
    await getRedactedCv(env, "c-ann", 1);
    const { stem, sha256 } = (await readPartnerSection(env, row, "a1"))!.section.candidate!;
    for (const [form, code] of [
      [prepareForm(stem.replace(/.$/, stem.endsWith("0") ? "1" : "0"), sha256!, [JPEG(1), JPEG(2)]), 409],
      [prepareForm(stem, "0".repeat(64), [JPEG(1), JPEG(2)]), 409],
      [prepareForm(stem, sha256!, [JPEG(1)]), 409],
      [prepareForm(stem, sha256!, [JPEG(1), new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.jpg", { type: "image/jpeg" })]), 413],
    ] as const) assert.equal(await status(preparePartnerCopy(env, row, 1, "a1", form)), code);
    assert.equal((await listKeys(files)).filter(key => key.includes("-partner-")).length, 0, "nothing written");
    assert.equal(calls.filter(call => call.path === "/assemble").length, 0);

    const copy = await preparePartnerCopy(env, row, 1, "a1", prepareForm(stem, sha256!, [JPEG(1), JPEG(2)]));
    assert.ok(isPartnerKeyOf(copy.key, "c-ann", 1));
    assert.equal(calls.at(-1)!.sizes, SIZES, "the Worker gets the redacted copy's page sizes");
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a1", { key: copy.key, sha256: copy.sha256, expectedConfirmationId: null })), 409, "18: Prepare without reviewed");
    assert.equal(await status(markReviewed(env, row, 1, "a1", { ...copy, stem })), 409, "18: reviewed before the GET");
    const second = await readPartnerSection(env, row, "a2");
    assert.equal(second!.section.candidate!.prepared, undefined, "19: admin 2 sees Prepare when only admin 1 prepared");
    const copy2 = await preparePartnerCopy(env, row, 1, "a2", prepareForm(stem, sha256!, [JPEG(1), JPEG(2)]));
    assert.deepEqual(copy2, copy, "19: identical bytes, one object");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM cv_partner_prepared").first<{ n: number }>())!.n, 2, "two rows");
    // 21: admin 2's GET does not mark admin 1's row.
    (await partnerCopyFor(env, row, 1, "a2", copy.key, stem))!.body.cancel();
    assert.equal(await status(markReviewed(env, row, 1, "a1", { ...copy, stem })), 409, "21: another admin's fetch does not count");
    (await partnerCopyFor(env, row, 1, "a1", copy.key, stem))!.body.cancel();
    await markReviewed(env, row, 1, "a1", { ...copy, stem });
    // 20: retrying Prepare after reviewed keeps the copy confirmable; after reload the page resumes the prepared copy.
    await preparePartnerCopy(env, row, 1, "a1", prepareForm(stem, sha256!, [JPEG(1), JPEG(2)]));
    assert.deepEqual((await readPartnerSection(env, row, "a1"))!.section.candidate!.prepared, { key: copy.key, sha256: copy.sha256, reviewed: true });
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a2", { key: copy.key, sha256: copy.sha256, expectedConfirmationId: null })), 409, "18: admin 2 has not reviewed");
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a1", { key: copy.key, sha256: copy.sha256, expectedConfirmationId: "nope" })), 409, "22: expected id with no pointer");
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM cv_partner_copies").first<{ n: number }>())!.n, 0);
    const { confirmationId } = await confirmPartnerCopy(env, row, 1, "a1", { key: copy.key, sha256: copy.sha256, expectedConfirmationId: null });
    const after = (await readPartnerSection(env, row, "a1"))!.section;
    assert.equal(after.published?.confirmationId, confirmationId); assert.equal(after.published?.by, "Ada"); assert.equal(after.candidate, undefined);
    // 21: viewing the published copy sets nothing.
    await database.prepare("UPDATE cv_partner_prepared SET fetched_at = NULL WHERE prepared_by = 'a2'").run();
    (await partnerCopyFor(env, row, 1, "a2", copy.key, null))!.body.cancel();
    assert.equal((await database.prepare("SELECT fetched_at FROM cv_partner_prepared WHERE prepared_by = 'a2'").first<{ fetched_at: string | null }>())!.fetched_at, null);
    assert.equal(await partnerCopyFor(env, row, 1, "a1", "cv-redacted/c-ann/0001-partner-ffffffffffffffff.pdf", stem), null, "a key that is neither prepared nor published");
    const served = await partnerCv(env, "c-ann", 1);
    assert.ok(served); assert.match(await served.text(), /^%PDF-1.7 assembled/);
  });
});

test("22 to 24: races and Not clean: exactly one of reject and Confirm wins; a rejected copy's bytes never come back; Not clean on the published copy makes it unavailable", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    setWorker(fakeWorker().worker);
    const row = await approvedCv(database, files, "ann");
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('a1','Ada','a1@example.test','admin','active',1,0,0)").run();
    await getRedactedCv(env, "c-ann", 1);
    // Candidate reject vs Confirm, Confirm first: the reject is a 409.
    const a = await readyToConfirm(env, row, "a1");
    const { confirmationId: idA } = await confirmPartnerCopy(env, row, 1, "a1", { key: a.key, sha256: a.sha256, expectedConfirmationId: null });
    assert.equal(await status(rejectPartnerCopy(env, row, 1, "a1", { target: "candidate", stem: a.stem })), 409, "Confirm won");
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a1", { key: a.key, sha256: a.sha256, expectedConfirmationId: null })), 409, "a stale Confirm with no expected id");
    // Published reject with a stale id is a 409; with the right id the copy is no longer served (works with unreadable values).
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,updated_at) VALUES ('c-ann','[1]',?)").bind(AT).run();
    assert.equal(await status(rejectPartnerCopy(env, row, 1, "a1", { target: "published", confirmationId: "stale" })), 409);
    await rejectPartnerCopy(env, row, 1, "a1", { target: "published", confirmationId: idA });
    assert.equal(await partnerCv(env, "c-ann", 1), null, "24: not available");
    const section = (await readPartnerSection(env, row, "a1"))!.section;
    assert.equal(section.published, undefined); assert.equal(section.pointerConfirmationId, idA, "the pointer id stays for the next Confirm");
    assert.equal(await status(rejectPartnerCopy(env, row, 1, "a1", { target: "published", confirmationId: idA })), 200, "a double click is fine");
    await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = 'c-ann'").run();
    // 24: the rejected stem stays rejected after values change and change back.
    assert.equal((await readPartnerSection(env, row, "a1"))!.section.candidate?.reason, "rejected");
    // A new stem (values changed), same picture bytes as the rejected copy: Confirm is a 409 (23).
    await database.prepare("INSERT INTO player_cv_answers(contact_id,answers,updated_at) VALUES ('c-ann',?,?)").bind(JSON.stringify({ contact: { phone: "+639990000000", email: "" }, references: [] }), AT).run();
    await getRedactedCv(env, "c-ann", 1);
    const b = await readyToConfirm(env, row, "a1");
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a1", { key: b.key, sha256: b.sha256, expectedConfirmationId: idA })), 409, "23: identical bytes to a rejected copy");
    // Different bytes: B is served.
    const c = await readyToConfirm(env, row, "a1", [JPEG(7), JPEG(8)]);
    const { confirmationId: idC } = await confirmPartnerCopy(env, row, 1, "a1", { key: c.key, sha256: c.sha256, expectedConfirmationId: idA });
    assert.ok(await partnerCv(env, "c-ann", 1));
    assert.equal(await status(confirmPartnerCopy(env, row, 1, "a1", { key: c.key, sha256: c.sha256, expectedConfirmationId: idA })), 409, "22: a paused Confirm after another was published");
    assert.equal(await status(rejectPartnerCopy(env, row, 1, "a1", { target: "published", confirmationId: idA })), 409, "22: a stale published reject after a replacement");
    assert.ok(await partnerCv(env, "c-ann", 1), "the replacement is still served");
    // Candidate Not clean while a copy is published leaves the published copy served.
    await database.prepare("UPDATE player_cv_answers SET answers = ? WHERE contact_id = 'c-ann'").bind(JSON.stringify({ contact: { phone: "+639990000001", email: "" }, references: [] })).run();
    await getRedactedCv(env, "c-ann", 1);
    const d = (await readPartnerSection(env, row, "a1"))!.section.candidate!;
    await rejectPartnerCopy(env, row, 1, "a1", { target: "candidate", stem: d.stem });
    assert.ok(await partnerCv(env, "c-ann", 1), "24: the published copy stays");
    assert.equal((await readPartnerSection(env, row, "a1"))!.section.published?.confirmationId, idC);
    // A sha256 mismatch between the pointer and the object makes it unavailable (28).
    await database.prepare("UPDATE cv_partner_copies SET sha256 = ? WHERE contact_id = 'c-ann'").bind("0".repeat(64)).run();
    assert.equal(await partnerCv(env, "c-ann", 1), null);
  });
});

test("22: on real D1, a candidate reject and a Confirm sent together: exactly one wins, both orders", async () => {
  for (const order of [0, 1]) {
    await withPortal(async ({ database, files, env, setWorker }) => {
      setWorker(fakeWorker().worker);
      const row = await approvedCv(database, files, "ann");
      await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('a1','Ada','a1@example.test','admin','active',1,0,0)").run();
      await getRedactedCv(env, "c-ann", 1);
      const a = await readyToConfirm(env, row, "a1");
      const work = [() => status(confirmPartnerCopy(env, row, 1, "a1", { key: a.key, sha256: a.sha256, expectedConfirmationId: null })), () => status(rejectPartnerCopy(env, row, 1, "a1", { target: "candidate", stem: a.stem }))];
      const results = await Promise.all(order ? [work[1](), work[0]()] : [work[0](), work[1]()]);
      assert.deepEqual(results.sort(), [200, 409], `order ${order}: one wins`);
      const served = await partnerCv(env, "c-ann", 1), rejected = Boolean(await database.prepare("SELECT 1 AS x FROM cv_partner_rejections").first());
      assert.notEqual(Boolean(served), rejected, "served exactly when not rejected");
      await served?.body.cancel();
    });
  }
});

test("25: the partner copy routes: 401 signed out, 403 other roles and cross-origin POSTs, 404 held player, 409 not approved or old stem; GET works without Origin", async () => {
  await withPortal(async ({ database, files, env, waits, setWorker }) => {
    setWorker(fakeWorker().worker);
    const row = await approvedCv(database, files, "ann");
    const admin = await signedIn(database, "admin-a", "admin"), staff = await signedIn(database, "staff-a", "staff");
    await getRedactedCv(env, "c-ann", 1);
    const { stem, sha256 } = (await readPartnerSection(env, row, "admin-a"))!.section.candidate!;
    const q = `?stem=${encodeURIComponent(stem)}`;
    assert.equal((await redactedRoute(get(`/api/cv-review/c-ann/redacted${q}`), params("c-ann"))).status, 401);
    assert.equal((await redactedRoute(get(`/api/cv-review/c-ann/redacted${q}`, staff), params("c-ann"))).status, 403);
    const opened = await redactedRoute(get(`/api/cv-review/c-ann/redacted${q}`, admin), params("c-ann"));
    assert.equal(opened.status, 200, "no Origin needed"); assert.equal(opened.headers.get("cache-control"), "private, no-store"); await opened.body?.cancel();
    assert.equal((await redactedRoute(get(`/api/cv-review/c-ann/redacted?stem=cv-redacted/c-ann/0001-0000000000000000`, admin), params("c-ann"))).status, 409, "another stem");
    assert.equal((await redactedRoute(get(`/api/cv-review/c-ann/redacted?stem=${encodeURIComponent(stem.replace("/0001-", "/0002-"))}`, admin), params("c-ann"))).status, 409, "old version");
    for (const route of [reviewedRoute, confirmRoute, rejectRoute]) {
      assert.equal((await route(post("/api/cv-review/c-ann/redaction/x", admin, {}, { origin: "https://evil.test" }), params("c-ann"))).status, 403, "cross-origin");
      assert.equal((await route(post("/api/cv-review/c-ann/redaction/x", staff, {}), params("c-ann"))).status, 403);
    }
    const form = prepareForm(stem, sha256!, [JPEG(1), JPEG(2)]), probe = new Response(form), body = await probe.arrayBuffer();
    const prepared = await prepareRoute(new Request(`${ORIGIN}/api/cv-review/c-ann/redaction/prepare`, { method: "POST", headers: headers(admin, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }), params("c-ann"));
    assert.equal(prepared.status, 200);
    const copy = await prepared.json() as { key: string; sha256: string };
    const fetched = await partnerCopyRoute(get(`/api/cv-review/c-ann/partner-copy?key=${encodeURIComponent(copy.key)}&stem=${encodeURIComponent(stem)}`, admin), params("c-ann"));
    assert.equal(fetched.status, 200); assert.equal(fetched.headers.get("x-copy-sha256"), copy.sha256); await fetched.body?.cancel();
    assert.equal((await reviewedRoute(post("/api/cv-review/c-ann/redaction/reviewed", admin, { ...copy, stem }), params("c-ann"))).status, 200);
    assert.equal((await confirmRoute(post("/api/cv-review/c-ann/redaction/confirm", admin, { ...copy, expectedConfirmationId: null }), params("c-ann"))).status, 200);
    // Issue #667: the Confirm then runs the CV Link switch after the response, as the admin who confirmed (here it is recorded, not written: GHL is not set up in this test).
    await Promise.all(waits);
    const linked = await database.prepare("SELECT actor_user_id, json_extract(metadata_json, '$.trigger') AS trigger FROM audit_events WHERE action IN ('cv.link_switched', 'cv.link_not_switched') AND json_extract(metadata_json, '$.contactId') = 'c-ann'").all<{ actor_user_id: string; trigger: string }>();
    assert.deepEqual(linked.results.filter(entry => entry.trigger === "partner_copy"), [{ actor_user_id: "admin-a", trigger: "partner_copy" }]);
    // Held player: a newer new-flow registration before Funds received.
    await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id,flow_version) VALUES ('s-held','2026-11-02T00:00:00.000Z','2026-11-02T00:00:00.000Z','2026-11-02T00:00:00.000Z','ann@example.test','c-ann','{}','[]','awaiting_payment','ann',2)").run();
    assert.equal((await redactedRoute(get(`/api/cv-review/c-ann/redacted${q}`, admin), params("c-ann"))).status, 404, "held");
    await database.prepare("DELETE FROM onboarding_submissions WHERE id = 's-held'").run();
    await database.prepare("UPDATE player_cvs SET status = 'ready_for_player' WHERE contact_id = 'c-ann'").run();
    assert.equal((await partnerCopyRoute(get(`/api/cv-review/c-ann/partner-copy?key=${encodeURIComponent(copy.key)}`, admin), params("c-ann"))).status, 409, "not approved");
  });
});

test("27 to 31: the public file: 303 to the page unless the viewer asks, 404 malformed or old, 503 without a confirmed copy, the partner copy as CV.pdf with no contact value or file name in a header", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    const { worker, calls } = fakeWorker();
    const row = await approvedCv(database, files, "ann");
    const viewer = { "x-fxp-viewer": "1" };
    const open = (version: string, id: string, query = "?viewer=1", extra: Record<string, string> = viewer) => publicFile(get(`/cv/${version}/${id}/file${query}`, "", extra), publicParams(version, id));
    assert.equal((await open("1", "c-ann")).status, 404, "malformed version");
    assert.equal((await open("0001", "bad id")).status, 404, "malformed id");
    const redirect = await open("0001", "c-ann", "", {});
    assert.equal(redirect.status, 303); assert.equal(redirect.headers.get("location"), `${ORIGIN}/cv/0001/c-ann`, "29: an old /file link goes to the page");
    assert.equal((await open("0001", "c-ann", "?viewer=1", {})).status, 303, "29: ?viewer=1 opened directly");
    assert.equal((await open("0001", "c-ann", "", viewer)).status, 303);
    assert.equal((await open("0002", "c-ann")).status, 404, "old or future version");
    const none = await open("0001", "c-ann");
    assert.equal(none.status, 503); assert.equal(none.headers.get("cache-control"), "no-store"); assert.match(none.headers.get("x-robots-tag")!, /noindex/);
    assert.equal(await none.text(), "CV not available");
    setWorker(worker);
    await getRedactedCv(env, "c-ann", 1);
    assert.equal((await open("0001", "c-ann")).status, 503, "28: a redacted copy without Confirm is not served");
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('a1','Ada','a1@example.test','admin','active',1,0,0)").run();
    const a = await readyToConfirm(env, row, "a1");
    await confirmPartnerCopy(env, row, 1, "a1", { key: a.key, sha256: a.sha256, expectedConfirmationId: null });
    const before = calls.length;
    const served = await open("0001", "c-ann");
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-disposition"), `inline; filename="CV.pdf"; filename*=UTF-8''CV.pdf`); assert.equal(served.headers.get("cache-control"), "private, no-store");
    assert.equal(served.headers.get("x-content-type-options"), "nosniff"); assert.match(served.headers.get("x-robots-tag")!, /noindex/);
    const body = await served.text();
    assert.match(body, /^%PDF-1.7 assembled/, "27: the partner copy"); assert.ok(!body.includes("ann@example.test"), "never the original");
    const all = JSON.stringify([...served.headers]);
    for (const secret of ["ann@example.test", "Ann CV final", "917"]) assert.ok(!all.includes(secret), `no ${secret} in a header`);
    assert.equal(calls.length, before, "28: the partner path never calls the Worker");
    // 28: a read error counts as not available.
    const broken = { ...env, PORTAL_FILES: { head: () => Promise.reject(new Error("down")), get: () => Promise.reject(new Error("down")) } } as unknown as RedactEnv;
    await assert.rejects(partnerCv(broken, "c-ann", 1));
    await database.prepare("UPDATE player_cvs SET status = 'ready_for_player' WHERE contact_id = 'c-ann'").run();
    assert.equal((await open("0001", "c-ann")).status, 404, "no approval");
  });
});

test("owner decision 18 Dec 2026: the hosted link shows a staff-attached CV with no text layer as it is; an imported CV, another refusal or no answer yet stays not available", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    let refusal = refuse(422, "no_text_layer");
    setWorker(fakeWorker(() => refusal).worker);
    const open = (id: string) => hostedFile(get(`/cv/${id}/file?viewer=1`, "", { "x-fxp-viewer": "1" }), { params: Promise.resolve({ slug: id }) });
    const attached = async (id: string, note: string) => {
      await approvedCv(database, files, id);
      await database.prepare("UPDATE player_cv_events SET note = ? WHERE contact_id = ?").bind(note, `c-${id}`).run();
    };
    await attached("ann", CV_ATTACHED_NOTE);
    assert.equal((await open("c-ann")).status, 503, "not tried yet: not available");
    await getRedactedCv(env, "c-ann", 1);
    const served = await open("c-ann");
    assert.equal(served.status, 200);
    assert.equal(served.headers.get("content-disposition"), `inline; filename="CV.pdf"; filename*=UTF-8''CV.pdf`);
    assert.equal(await served.text(), new TextDecoder().decode(ORIGINAL), "the attached file as it is");
    await attached("bob", CV_IMPORTED_NOTE);
    await getRedactedCv(env, "c-bob", 1);
    assert.equal((await open("c-bob")).status, 503, "imported from GHL: not available");
    refusal = refuse(500, "redaction_incomplete");
    await attached("cyd", CV_ATTACHED_NOTE);
    await getRedactedCv(env, "c-cyd", 1);
    assert.equal((await open("c-cyd")).status, 503, "contact details found but not all removed: not available");
  });
});

/** A real PDF of `pages` blank pages, as an admin's blacked-out copy (`mark` makes the bytes differ). */
async function blankPdf(pages = 1, mark = "copy") {
  const doc = await PDFDocument.create();
  doc.setTitle(mark);
  for (let n = 0; n < pages; n++) doc.addPage([595, 842]);
  return new File([new Uint8Array(await doc.save())], "partner.pdf", { type: "application/pdf" });
}
async function uploadRequest(id: string, cookie: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}/api/cv-review/${id}/redaction/upload`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body });
}

test("issue #742: an uploaded partner copy takes the place of the redacted one: hidden until confirmed, a new phone number keeps it, Not clean asks for a corrected one", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    const worker = fakeWorker(() => refuse(422, "no_text_layer"));
    setWorker(worker.worker);
    const open = () => hostedFile(get("/cv/c-ann/file?viewer=1", "", { "x-fxp-viewer": "1" }), { params: Promise.resolve({ slug: "c-ann" }) });
    const row = await approvedCv(database, files, "ann"), admin = await signedIn(database, "boss", "admin");
    const upload = async (file: File, cookie = admin) => uploadRoute(await uploadRequest("c-ann", cookie, file), params("c-ann"));
    const candidate = async () => (await readPartnerSection(env, row, "boss"))!.section.candidate!;
    // A picture CV attached alone is public as it is (18 Dec 2026). An uploaded copy hides it at once.
    await database.prepare("UPDATE player_cv_events SET note = ? WHERE contact_id = 'c-ann'").bind(CV_ATTACHED_NOTE).run();
    await getRedactedCv(env, "c-ann", 1);
    assert.equal((await open()).status, 200);
    assert.equal((await candidate()).reason, "no_text_layer");
    assert.equal((await candidate()).shownAsIs, true, "CV Review says that clubs see it");
    assert.equal((await upload(await blankPdf(2), "")).status, 401);
    assert.equal((await upload(await blankPdf(2), await signedIn(database, "cloe", "closer"))).status, 403);
    assert.equal((await upload(new File([ORIGINAL], "cv.pdf", { type: "application/pdf" }))).status, 422, "the CV itself is refused");
    assert.equal((await upload(new File(["%PDF-1.7 broken"], "x.pdf", { type: "application/pdf" }))).status, 422, "a PDF that cannot be read is refused");
    assert.equal((await upload(await blankPdf(21))).status, 422, "more than 20 pages is refused");
    assert.equal((await open()).status, 200, "a refused upload changes nothing");
    const first = await blankPdf(2);
    assert.equal((await upload(first)).status, 200);
    assert.equal((await open()).status, 503, "the CV itself is no longer shown");
    const ready = await candidate();
    assert.equal(ready.state, "ready");
    // The player's new phone number does not replace the admin's copy, and the Worker is not asked again.
    await database.prepare("UPDATE onboarding_submissions SET answers_json = ? WHERE id = 's-ann'").bind(JSON.stringify({ phoneCountry: "ph", whatsappNational: "917 000 0000" })).run();
    await getRedactedCv(env, "c-ann", 1);
    assert.equal((await candidate()).stem, ready.stem);
    assert.equal(worker.calls.filter(call => call.path === "/redact").length, 1);
    // Not clean: the same file stays refused, a corrected one is a new candidate.
    await rejectPartnerCopy(env, row, 1, "boss", { target: "candidate", stem: ready.stem });
    assert.equal((await candidate()).reason, "rejected");
    assert.equal((await candidate()).shownAsIs, undefined, "a refused copy does not bring the CV itself back");
    assert.equal((await open()).status, 503);
    assert.equal((await upload(first)).status, 409);
    assert.equal((await upload(await blankPdf(2, "corrected"))).status, 200);
    assert.notEqual((await candidate()).stem, ready.stem);
    const copy = await readyToConfirm(env, row, "boss");
    assert.equal((await open()).status, 503, "reviewed is not confirmed");
    await confirmPartnerCopy(env, row, 1, "boss", { ...copy, expectedConfirmationId: null });
    const served = await open();
    assert.equal(served.status, 200);
    assert.match(await served.text(), /^%PDF-1\.7 assembled /, "the flattened copy, not the uploaded file and not the CV");
    assert.equal((await database.prepare("SELECT count(*) AS n FROM audit_events WHERE action = 'cv.partner_uploaded'").first<{ n: number }>())?.n, 2);
  });
});

test("issue #742: a CV attached with a partner copy is never shown as it is, also when the copy was not stored", async () => {
  await withPortal(async ({ database, files, env, setWorker }) => {
    setWorker(fakeWorker(() => refuse(422, "no_text_layer")).worker);
    const row = await approvedCv(database, files, "ann");
    await database.prepare("UPDATE player_cv_events SET note = ? WHERE contact_id = 'c-ann'").bind(CV_ATTACHED_WITH_COPY_NOTE).run();
    await getRedactedCv(env, "c-ann", 1);
    assert.equal((await hostedFile(get("/cv/c-ann/file?viewer=1", "", { "x-fxp-viewer": "1" }), { params: Promise.resolve({ slug: "c-ann" }) })).status, 503);
    assert.equal((await readPartnerSection(env, row, "boss"))!.section.candidate!.shownAsIs, undefined);
  });
});

test("30, 31: the partner page has no download, print or copy link, a neutral title, noindex and no-referrer; approved copy links use the page", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile("src/app/cv/[slug]/[id]/page.tsx", "utf8");
  assert.match(page, /title: "CV · FUTXPERFORM"/); assert.match(page, /robots: \{ index: false, follow: false \}/); assert.match(page, /referrer: "no-referrer"/);
  assert.match(page, /export const dynamic = "force-dynamic"/); assert.match(page, /brandLabel="Player CV" brandHref="\/"/);
  assert.match(page, /\?viewer=1/);
  const viewer = await readFile("src/components/cv-partner-viewer.tsx", "utf8");
  assert.doesNotMatch(viewer, /downloadHref|copyLink/); assert.match(viewer, /retry=\{false\}/); assert.match(viewer, /errorTitle="CV not available"/);
  for (const file of ["src/components/player-wizard.tsx", "src/components/player-detail.tsx", "src/components/cv-review-detail.tsx"]) assert.match(await readFile(file, "utf8"), /publicCvPage\(/, file);
});
