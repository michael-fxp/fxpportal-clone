import assert from "node:assert/strict";
import test from "node:test";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { POST as decision } from "../src/app/api/player/cv/decision/route";
import { GET as ownFile } from "../src/app/api/player/cv/file/route";
import { POST as upload } from "../src/app/api/player/cv/upload/route";
import { GET as reviewFile, POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { POST as reviewStatus } from "../src/app/api/cv-review/[id]/status/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { cvPdfRef } from "../src/server/cv";
import { ghlConfig } from "../src/server/ghl";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Plan 0075 through the real route handlers, with real session cookies from a local D1 and a local R2. GHL is a stub on the loopback address and Resend is the fake mailer: both are answered by a fake
 * global fetch, which records every request, so the tests prove that GHL is only read and how many emails went. Nothing leaves the process. The form address is a made-up one.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-test-password-1", FORM = "https://forms.example.test/cv";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const PDF = new TextEncoder().encode("%PDF-1.7 sample");

const contacts: Record<string, Record<string, unknown>> = {};
const realFetch = globalThis.fetch, requests: { method: string; url: string }[] = [], mails: { to: string[]; subject: string; html: string }[] = [];
let mailDown = false;
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input), method = init?.method ?? "GET";
    requests.push({ method, url });
    if (url === "https://api.resend.com/emails") { if (mailDown) return new Response("down", { status: 500 }); mails.push(JSON.parse(String(init?.body)) as typeof mails[number]); return Response.json({ id: "m1" }); }
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: [{ id: "cvf", name: "CV Link" }] });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
/** A signed-in player linked to a contact. `email` differs from the account's for the mismatch case. */
async function player(database: D1Database, id: string, extra: Record<string, unknown> = {}, email = `${id}@example.test`) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email, tags: [], ...extra };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)").bind(`s-${id}`, at, at, at, email, `c-${id}`, id).run();
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const post = (path: string, cookie: string, body?: unknown) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, body === undefined ? {} : { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body) });
const get = (path: string, cookie: string) => new Request(`${ORIGIN}${path}`, { headers: headers(cookie) });
/** A multipart request with a real length, as a browser sends it. */
async function multipart(path: string, cookie: string, file: File) {
  const form = new FormData();
  form.append("file", file);
  const probe = new Response(form), body = await probe.arrayBuffer();
  return new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body });
}
const pdf = (name = "cv.pdf") => new File([PDF], name, { type: "application/pdf" });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const status = async (database: D1Database, id: string) => (await database.prepare("SELECT status FROM player_cvs WHERE contact_id = ?").bind(id).first<{ status: string }>())?.status;
/** Issue #164: the decision names the PDF the player was shown. */
const pdfRefOf = async (database: D1Database, id: string) => cvPdfRef((await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = ?").bind(id).first<{ file_key: string }>())!.file_key);
const decide = async (database: D1Database, cookie: string, id: string, body: Record<string, unknown>) => decision(post("/api/player/cv/decision", cookie, { ...body, pdfRef: await pdfRefOf(database, id) }));
/** A player in `form_sent` from before the release (issue #164): the GHL form, no portal answers row. The admin's manual For Review move is for these only. */
async function legacyFormSent(database: D1Database, cookie: string, id: string) {
  assert.equal((await choice(post("/api/player/cv/choice", cookie))).status, 200);
  await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = ?").bind(id).run();
}
const events = async (database: D1Database, id: string) => (await database.prepare("SELECT from_status, to_status FROM player_cv_events WHERE contact_id = ? ORDER BY rowid").bind(id).all<{ from_status: string; to_status: string }>()).results.map(row => `${row.from_status}>${row.to_status}`);

async function withPortal(run: (portal: { database: D1Database; files: R2Bucket; env: Record<string, unknown> }) => Promise<void>, env: Record<string, unknown> = {}) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  const bindings = { DB: database, PORTAL_FILES: files, ...ENV, ...env };
  global[CONTEXT] = { env: bindings, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  requests.length = 0; mails.length = 0; mailDown = false; resetFieldCache();
  try { await run({ database, files, env: bindings }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

test("own upload: refused files change nothing; a real PDF goes to own_check; the admin opens and approves it; the player sees Approved and opens it", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const [file, code] of [[new File([png], "x.pdf", { type: "application/pdf" }), 415], [new File([png], "x.png", { type: "image/png" }), 415], [new File([], "x.pdf", { type: "application/pdf" }), 400]] as const) {
      assert.equal((await upload(await multipart("/api/player/cv/upload", ann, file))).status, code, file.name);
      assert.equal(await status(database, "c-ann"), undefined, "no record");
    }
    assert.equal((await upload(new Request(`${ORIGIN}/api/player/cv/upload`, { method: "POST", headers: headers(ann, { "content-type": "multipart/form-data; boundary=x", "content-length": String(11 * 1024 * 1024) }), body: "--x--" }))).status, 413, "over 10 MB");
    assert.equal((await ownFile(get("/api/player/cv/file", ann))).status, 404, "nothing to show yet");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 200);
    assert.equal(await status(database, "c-ann"), "own_check");
    const row = await database.prepare("SELECT file_key, source, player_name FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string; source: string; player_name: string }>();
    assert.match(row!.file_key, /^cv\/c-ann\/[0-9a-f]{32}\.pdf$/, "the player's file name is not in the key");
    assert.deepEqual([row!.source, row!.player_name], ["own", "Player ann"]);
    const opened = await reviewFile(get("/api/cv-review/c-ann/file", admin), params("c-ann"));
    assert.equal(opened.status, 200);
    assert.equal(opened.headers.get("content-type"), "application/pdf"); assert.equal(opened.headers.get("cache-control"), "private, no-store"); assert.equal(opened.headers.get("x-content-type-options"), "nosniff");
    assert.match(opened.headers.get("x-robots-tag")!, /noindex/); assert.match(opened.headers.get("content-disposition")!, /^inline/);
    await opened.body?.cancel();
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 200);
    assert.equal(await status(database, "c-ann"), "approved");
    const mine = await ownFile(get("/api/player/cv/file", ann));
    assert.equal(mine.status, 200); await mine.body?.cancel();
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const own = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(own.status === "ready"); assert.equal(own.detail.cv?.status, "approved");
    assert.notEqual(own.detail.nextAction.title, "Add your CV");
    assert.deepEqual(mails, [], "an approval sends no email");
  });
});

test("a failed check needs a note, emails the player once without the note, and the player sees it; uploading again or choosing the generator both work", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await upload(await multipart("/api/player/cv/upload", ann, pdf()));
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed" }), params("c-ann"))).status, 400);
    assert.equal(await status(database, "c-ann"), "own_check");
    const failed = await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed", note: "Please add your position." }), params("c-ann"));
    assert.equal(failed.status, 200); assert.equal((await failed.json() as { mail: string }).mail, "sent");
    assert.equal(mails.length, 1); assert.deepEqual(mails[0].to, ["ann@example.test"]);
    assert.ok(mails[0].html.includes(`${LOCAL}/player/home?step=cv`)); assert.ok(!mails[0].html.includes("add your position"), "the note stays in the portal");
    const own = await getOwnPlayerDetail(await ghlConfig(), database, { id: "ann", email: "ann@example.test", name: "ann" });
    assert.ok(own.status === "ready"); assert.equal(own.detail.cv?.note, "Please add your position."); assert.equal(own.detail.nextAction.title, "Your CV needs a change");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 200);
    assert.equal(await status(database, "c-ann"), "own_check");
    await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "own_failed", note: "Still no position." }), params("c-ann"));
    assert.equal((await choice(post("/api/player/cv/choice", ann))).status, 200);
    assert.equal(await status(database, "c-ann"), "form_sent");
    assert.equal((await ownFile(get("/api/player/cv/file", ann))).status, 404, "the failed upload is no longer served");
  }, { CV_FORM_URL: FORM });
});

test("a legacy GHL form CV (issue #164): choosing works with CV_FORM_URL unset and gives no form address; the admin moves the GHL submission to For Review; two revisions, then approved; one email per upload", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    const chosen = await choice(post("/api/player/cv/choice", ann));
    assert.equal(chosen.status, 200);
    assert.deepEqual(await chosen.json(), { status: "form_sent" }, "no form address: the portal form needs none");
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const own = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(own.status === "ready"); assert.equal(own.detail.nextAction.title, "Complete your CV form");
    assert.doesNotMatch(JSON.stringify(own.detail), /formUrl|cvForm|forms\.example/, "no GHL form address in the player's data");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"))).status, 409, "a portal CV is not moved by hand");
    await database.prepare("DELETE FROM player_cv_answers WHERE contact_id = 'c-ann'").run();
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review", reviewUrl: "not a link" }), params("c-ann"))).status, 400);
    assert.equal(await status(database, "c-ann"), "form_sent");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review", reviewUrl: "https://example.test/editor" }), params("c-ann"))).status, 200);
    const round = async (expected: number) => {
      const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf("made.pdf")), params("c-ann"));
      assert.equal(sent.status, 200); assert.equal((await sent.json() as { mail: string }).mail, "sent");
      assert.equal(await status(database, "c-ann"), "ready_for_player"); assert.equal(mails.length, expected, "one email for this upload");
    };
    await round(1);
    assert.equal((await decide(database, ann, "c-ann", { action: "revise" })).status, 400, "no note");
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "Fix my height." })).status, 200);
    await round(2);
    assert.equal((await decide(database, ann, "c-ann", { action: "revise", note: "And my club." })).status, 200);
    await round(3);
    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 200);
    assert.deepEqual(await events(database, "c-ann"), ["not_started>form_sent", "form_sent>for_review", "for_review>ready_for_player", "ready_for_player>revision_requested", "revision_requested>ready_for_player", "ready_for_player>revision_requested", "revision_requested>ready_for_player", "ready_for_player>approved"], "every allowed move once");
    const detail = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(detail.status === "ready");
    const payload = JSON.stringify(detail.detail);
    assert.doesNotMatch(payload, /example\.test\/editor|admin-a|reviewUrl|contactId/, "no review link, actor or admin ID in the player's data");
    assert.equal((await getPlayerDetail(await ghlConfig(), database, "c-ann"))?.cv?.status, "approved");
  });
});

test("moves out of order answer 409 and change nothing; a player cannot pass their own check and an admin cannot approve for a player", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await upload(await multipart("/api/player/cv/upload", ann, pdf()));
    assert.equal((await decide(database, ann, "c-ann", { action: "approve" })).status, 409, "own check");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 409, "a second upload while waiting");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"))).status, 409, "the admin's upload is not for an own check");
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 200);
    assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "approved" }), params("c-ann"))).status, 409, "approving twice");
    assert.equal((await upload(await multipart("/api/player/cv/upload", ann, pdf()))).status, 409, "uploading after approval");
    assert.equal((await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"))).status, 409);
    assert.deepEqual(await events(database, "c-ann"), ["not_started>own_check", "own_check>approved"]);
    assert.equal((await reviewStatus(post("/api/cv-review/none/status", admin, { to: "approved" }), params("none"))).status, 404);

    const bea = await player(database, "bea");
    await legacyFormSent(database, bea, "c-bea");
    await reviewStatus(post("/api/cv-review/c-bea/status", admin, { to: "for_review" }), params("c-bea"));
    await reviewUpload(await multipart("/api/cv-review/c-bea/file", admin, pdf()), params("c-bea"));
    assert.equal((await reviewStatus(post("/api/cv-review/c-bea/status", admin, { to: "approved" }), params("c-bea"))).status, 409, "an admin cannot approve for a player");
    assert.equal(await status(database, "c-bea"), "ready_for_player");
    const shown = await pdfRefOf(database, "c-bea");
    assert.equal((await decision(post("/api/player/cv/decision", bea, { action: "approve", pdfRef: shown }))).status, 200);
    assert.equal((await decision(post("/api/player/cv/decision", bea, { action: "approve", pdfRef: shown }))).status, 409, "approving from a stale page");
  }, { CV_FORM_URL: FORM });
});

test("access: player A cannot reach B's CV; other roles and signed-out callers are refused, before any body is read; a mismatched contact gets no actions; another origin is refused", async () => {
  await withPortal(async ({ database, files }) => {
    const ann = await player(database, "ann"), bea = await player(database, "bea"), staff = await signedIn(database, "staff-a", "staff"), closer = await signedIn(database, "closer-a", "closer");
    const cy = await player(database, "cy", {}, "guardian@example.test");
    await upload(await multipart("/api/player/cv/upload", ann, pdf()));
    const key = (await database.prepare("SELECT file_key FROM player_cvs WHERE contact_id = 'c-ann'").first<{ file_key: string }>())!.file_key;
    assert.ok(await files.head(key), "the file is stored");
    assert.equal((await ownFile(get("/api/player/cv/file", bea))).status, 404, "B has no CV and never gets A's");
    for (const [who, cookie, code] of [["player", ann, 403], ["player B", bea, 403], ["staff", staff, 403], ["closer", closer, 403], ["signed out", "", 401]] as const) {
      assert.equal((await reviewFile(get("/api/cv-review/c-ann/file", cookie), params("c-ann"))).status, code, `${who}: file`);
      assert.equal((await reviewStatus(post("/api/cv-review/c-ann/status", cookie, { to: "approved" }), params("c-ann"))).status, code, `${who}: status`);
      assert.equal((await reviewUpload(post("/api/cv-review/c-ann/file", cookie, {}), params("c-ann"))).status, code, `${who}: upload, with no real multipart body`);
    }
    for (const [who, cookie, code] of [["staff", staff, 403], ["closer", closer, 403], ["signed out", "", 401]] as const) {
      assert.equal((await choice(post("/api/player/cv/choice", cookie))).status, code, who);
      assert.equal((await upload(post("/api/player/cv/upload", cookie, {}))).status, code, who);
      assert.equal((await decision(post("/api/player/cv/decision", cookie, { action: "approve", pdfRef: "0123456789abcdef" }))).status, code, who);
      assert.equal((await ownFile(get("/api/player/cv/file", cookie))).status, code, who);
    }
    for (const call of [choice(post("/api/player/cv/choice", cy)), upload(await multipart("/api/player/cv/upload", cy, pdf())), decision(post("/api/player/cv/decision", cy, { action: "approve", pdfRef: "0123456789abcdef" })), ownFile(get("/api/player/cv/file", cy))]) assert.equal((await call).status, 403, "a guardian's contact");
    assert.equal(await status(database, "c-cy"), undefined);
    const foreign = new Request(`${ORIGIN}/api/player/cv/choice`, { method: "POST", headers: { host: "portal.test", origin: "https://evil.test", cookie: ann } });
    assert.equal((await choice(foreign)).status, 403, "another origin");
    assert.equal(await status(database, "c-ann"), "own_check");
  }, { CV_FORM_URL: FORM });
});

test("a failed or refused email does not undo the move, and the admin is told; no CV route writes to GHL", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await legacyFormSent(database, ann, "c-ann");
    await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"));
    mailDown = true;
    const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"));
    assert.equal(sent.status, 200); assert.equal((await sent.json() as { mail: string }).mail, "failed");
    assert.equal(await status(database, "c-ann"), "ready_for_player");
    const ghlWrites = requests.filter(item => item.url.startsWith(STUB) && item.method !== "GET");
    assert.deepEqual(ghlWrites, [], "GHL is only read");
  }, { CV_FORM_URL: FORM });
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann"), admin = await signedIn(database, "admin-a", "admin");
    await legacyFormSent(database, ann, "c-ann");
    await reviewStatus(post("/api/cv-review/c-ann/status", admin, { to: "for_review" }), params("c-ann"));
    const sent = await reviewUpload(await multipart("/api/cv-review/c-ann/file", admin, pdf()), params("c-ann"));
    assert.equal((await sent.json() as { mail: string }).mail, "refused", "staging's guard");
    assert.deepEqual(mails, []);
    assert.equal(await status(database, "c-ann"), "ready_for_player");
  }, { CV_FORM_URL: FORM, APP_ENV: "staging" });
});

test("an old GHL link with no record: not told the CV is missing; a replacement keeps the link until the new CV is approved", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann", { customFields: [{ id: "cvf", value: "https://example.test/old.pdf" }] });
    const account = { id: "ann", email: "ann@example.test", name: "ann" };
    const before = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(before.status === "ready"); assert.equal(before.detail.cv, null); assert.equal(before.detail.player.cvUrl, "https://example.test/old.pdf");
    assert.notEqual(before.detail.nextAction.title, "Add your CV");
    await upload(await multipart("/api/player/cv/upload", ann, pdf()));
    const during = await getOwnPlayerDetail(await ghlConfig(), database, account);
    assert.ok(during.status === "ready"); assert.equal(during.detail.cv?.status, "own_check"); assert.equal(during.detail.player.cvUrl, "https://example.test/old.pdf");
  });
});

/** A player approved while GHL was read-only: the stored contact ID is `skipped-<uuid>`, which GHL never had. */
async function portalOnlyPlayer(database: D1Database, id: string, status = "approved", email = `${id}@example.test`) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z", answers = JSON.stringify({ firstName: "portal", lastName: id, playerEmail: email, program: "Double Window" });
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,?,'[]',?,?)")
    .bind(`s-${id}`, at, at, at, email, `skipped-${id}`, answers, status, id).run();
  return cookie;
}

test("a portal-only (skipped-) player uploads a CV: the record is keyed by the stored contact ID, the admin queue and review show it, GHL is never asked about that contact; others and wrong origins are refused", async () => {
  await withPortal(async ({ database }) => {
    const pia = await portalOnlyPlayer(database, "pia"), bea = await player(database, "bea"), admin = await signedIn(database, "admin-a", "admin");
    assert.equal((await upload(await multipart("/api/player/cv/upload", pia, new File([new Uint8Array([1, 2, 3])], "x.docx", { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" })))).status, 415, "only PDF");
    const foreign = await multipart("/api/player/cv/upload", pia, pdf());
    const evil = new Request(foreign.url, { method: "POST", headers: { ...Object.fromEntries(foreign.headers), origin: "https://evil.test" }, body: await foreign.arrayBuffer() });
    assert.equal((await upload(evil)).status, 403, "another origin");
    assert.equal((await upload(await multipart("/api/player/cv/upload", pia, pdf()))).status, 200);
    assert.equal(await status(database, "skipped-pia"), "own_check");
    const row = await database.prepare("SELECT player_name, player_account_id FROM player_cvs WHERE contact_id = 'skipped-pia'").first<{ player_name: string; player_account_id: string }>();
    assert.deepEqual([row!.player_name, row!.player_account_id], ["Portal Pia", "pia"]);
    const { listCvQueue, readCvReview } = await import("../src/server/cv");
    assert.ok((await listCvQueue(database)).some(entry => entry.contactId === "skipped-pia" && entry.hasFile), "in the admin queue");
    assert.equal((await readCvReview(database, "skipped-pia"))?.playerName, "Portal Pia");
    const opened = await reviewFile(get("/api/cv-review/skipped-pia/file", admin), params("skipped-pia"));
    assert.equal(opened.status, 200); await opened.body?.cancel();
    assert.equal((await ownFile(get("/api/player/cv/file", bea))).status, 404, "another player never gets it");
    assert.equal(await status(database, "c-bea"), undefined);
    const admins = await getPlayerDetail(await ghlConfig(), database, "skipped-pia");
    assert.ok(admins?.portalOnly && !admins.edit, "the admin page shows the portal profile, not editable");
    assert.ok(admins!.activity.some(event => event.title === "CV uploaded"), "the upload is an activity entry");
    assert.ok(!requests.some(request => request.url.includes("skipped-")), "GHL is never asked about a skipped contact");
  });
});
