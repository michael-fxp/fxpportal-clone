import assert from "node:assert/strict";
import test from "node:test";
import { GET as loadAnswers, PUT as saveAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { POST as reviewUpload } from "../src/app/api/cv-review/[id]/file/route";
import { GET as detailRoute } from "../src/app/api/players/[id]/route";
import { createAccountAuth } from "../src/server/account-auth";
import { createApprovedCv, cvSummary, declineCvUpdate, replaceApprovedCv, uploadCvAsAdmin } from "../src/server/cv";
import { fundsReceivedCvNotice, saveOwnAnswers, storeOwnCvPhoto, submitOwnAnswers } from "../src/server/cv-answers";
import { importIntakeCv, importOwnCv } from "../src/server/cv-import";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getOwnPlayerDetail, getPlayerDetail } from "../src/server/player-detail";
import { anonymisePlayer } from "../src/server/privacy";
import type { CvAnswers } from "../src/lib/cv-answers";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";

/*
 * Issue #727 (risk review of PR #750): what may still happen to a CV once its player was anonymised. Two rules: no write that started before the anonymise lands after it, and a player who registers
 * again on the same GHL contact starts a new CV with none of the former player's data. Real route handlers and sessions on a local D1 and R2; GHL is a read-only stub, mail is refused by it.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-removed-password-1", AT = "2026-09-01T10:00:00.000Z";
const CONTACT = "c-one", CONTEXT = Symbol.for("__cloudflare-context__"), OLD_LINK = "https://files.example.test/former-player-cv.pdf";
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const CONFIG: Parameters<typeof getPlayerDetail>[0] = { token: "test-token", locationId: "loc", contactType: "customer", baseUrl: STUB };
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), PDF = new TextEncoder().encode("%PDF-1.7 sample");
const FIELDS = [{ id: "cvf", name: "Approved CV Link" }, { id: "club", name: "Current Club" }, { id: "style", name: "Playing Style" }, { id: "intake", name: "Upload CV", fieldKey: "contact.intake_cv_upload", dataType: "FILE_UPLOAD" }];
/** The GHL contact as it stays after Anonymise: GHL is not changed. */
const contact = { id: CONTACT, type: "customer", firstName: "Sam", lastName: "Player", contactName: "Sam Player", email: "sam@example.test", phone: "+63 900 111 2222", dateOfBirth: "2008-03-14T00:00:00.000Z", tags: [],
  customFields: [{ id: "cvf", value: OLD_LINK }, { id: "club", value: "Former Club" }, { id: "style", value: "Former style" }, { id: "intake", value: [{ url: "https://storage.googleapis.com/msgsndr/former.pdf", meta: { originalname: "former.pdf" } }] }] };
const realFetch = globalThis.fetch;
let mails = 0;
test.before(() => {
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url === "https://api.resend.com/emails") { mails++; return Response.json({ id: "m1" }); }
    if (!url.startsWith(STUB)) throw new Error(`Network is off in tests: ${url}`);
    return url.slice(STUB.length).startsWith("/locations/") ? Response.json({ customFields: FIELDS }) : Response.json({ contact });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

type Portal = { database: D1Database; files: R2Bucket };
async function withPortal(run: (portal: Portal) => Promise<void>) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  mails = 0; resetFieldCache();
  try { await run({ database, files }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
async function signedIn(database: D1Database, id: string, role: string, email = `${id}@example.test`) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, id, email, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
/** A player registered on the one GHL contact, under its email: the former player ("old"), then the same person registering again ("new"). */
async function register(database: D1Database, id: string) {
  const cookie = await signedIn(database, id, "player", "sam@example.test");
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,'sam@example.test',?,'{}','[]','approved',?)").bind(`s-${id}`, AT, AT, AT, CONTACT, id).run();
  return cookie;
}
const OLD = { id: "old", email: "sam@example.test", name: "Sam Player" };
const anonymise = async ({ database, files }: Portal, id = "old") => {
  await database.prepare("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES (?, ?, 'open', ?)").bind(`req-${id}`, id, AT).run();
  return anonymisePlayer({ database, files }, `req-${id}`, { id: "admin-a" });
};
const seedCv = (database: D1Database, status: string, fields: { file?: string; revision?: number; answers?: string; submission?: string } = {}) => database.batch([
  database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,'old','Sam Player','generated',?,?,?,?,?)").bind(CONTACT, status, fields.file ?? null, fields.file ? "cv.pdf" : null, AT, AT),
  database.prepare("INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,updated_at) VALUES (?,?,?,?,?,?,1,?)")
    .bind(CONTACT, fields.answers ?? "{}", fields.revision ?? 0, fields.submission ? fields.answers ?? "{}" : null, fields.submission ? fields.revision ?? 0 : null, fields.submission ?? null, AT),
]);
const cvRow = (database: D1Database) => database.prepare("SELECT player_account_id, player_name, status, file_key FROM player_cvs WHERE contact_id = ?").bind(CONTACT).first();
const answersRow = (database: D1Database) => database.prepare("SELECT answers, revision, submitted_answers FROM player_cv_answers WHERE contact_id = ?").bind(CONTACT).first();
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, cookie, ...extra });
const json = (method: string, path: string, cookie: string, body?: unknown) => new Request(`${ORIGIN}${path}`, { method, headers: headers(cookie, { "content-type": "application/json" }), body: body === undefined ? undefined : JSON.stringify(body) });
const load = async (cookie: string) => (await loadAnswers(new Request(`${ORIGIN}/api/player/cv/answers`, { headers: headers(cookie) }))).json() as Promise<{ answers: CvAnswers; revision: number; editable: boolean; notes?: unknown; intakeCv?: unknown }>;
const save = (cookie: string, answers: CvAnswers, revision: number) => saveAnswers(json("PUT", "/api/player/cv/answers", cookie, { answers, revision }));
const refused = (work: Promise<unknown>, message?: string) => assert.rejects(work, (error: { status?: number }) => error.status === 409, message);
const REMOVED = { player_account_id: "old", player_name: "Deleted player", file_key: null };

const PHOTO = `${"a".repeat(32)}.jpg`;
const complete = (answers: CvAnswers): CvAnswers => ({ ...answers, name: "Sam Player", position: "CB", photoFileId: PHOTO,
  aboutMe: "Strong in the air. Left-footed centre back who wins the first ball, steps into midfield with the ball and organises the back line. Comfortable in a back three or four. Looking for regular senior minutes at semi pro level in Europe.",
  contact: { ...answers.contact, email: "sam@example.test", phone: "+63 900 111 2222" },
  personal: { ...answers.personal, dob: "2001-01-02", pob: "Manila", passport: "Philippines", height: "1.82 m", weight: "76 kg", foot: "Right" }, clubs: [{ name: "FC One", country: "Philippines", years: "2022 to 2024" }], languages: [{ name: "English", level: "Native" }] });

/** A bucket whose `method` lets the anonymise finish first: the write was authorised before it and resumes after it. */
const pausedOn = (portal: Portal, method: "head" | "put") => {
  let paused = false;
  return new Proxy(portal.files, { get: (target, name) => {
    const own = Reflect.get(target, name) as unknown;
    if (name !== method || typeof own !== "function") return typeof own === "function" ? own.bind(target) : own;
    return async (...args: unknown[]) => {
      const before = method === "head" ? await (own as (...values: unknown[]) => unknown).apply(target, args) : undefined;
      if (!paused) { paused = true; await anonymise(portal); }
      return method === "head" ? before : (own as (...values: unknown[]) => unknown).apply(target, args);
    };
  } });
};

test("blocker 1: with the CV removed, no CV link of the GHL contact is in the staff detail, its JSON or the Edit form; a player who was not anonymised keeps it", async () => {
  await withPortal(async portal => {
    const { database } = portal, admin = await signedIn(database, "admin-a", "admin");
    await register(database, "old"); await seedCv(database, "form_sent");
    const read = async () => (await getPlayerDetail(CONFIG, database, CONTACT))!;
    const before = await read();
    assert.deepEqual([before.player.cvUrl, before.player.assetText?.cv, before.edit?.fields.find(field => field.key === "cf.cvf")?.value], [OLD_LINK, OLD_LINK, OLD_LINK]);
    await anonymise(portal);
    const after = await read();
    assert.equal(after.cv?.removed, true);
    assert.deepEqual([after.player.cvUrl, after.player.assetText?.cv], ["", ""]);
    assert.ok(!JSON.stringify(after).includes(OLD_LINK) && !JSON.stringify(after).includes("former.pdf"), "nowhere in the page's data, the Edit form and GHL Details included");
    const answer = await detailRoute(new Request(`${ORIGIN}/api/players/${CONTACT}`, { headers: headers(admin) }), { params: Promise.resolve({ id: CONTACT }) });
    assert.equal(answer.status, 200);
    assert.ok(!(await answer.text()).includes("former-player-cv"), "the JSON endpoint");
  });
});

for (const start of ["form_sent", "own_failed", "no CV yet"] as const) test(`blocker 2 (${start}): an autosave authorised before the anonymise and resumed after it writes nothing back`, async () => {
  await withPortal(async portal => {
    const { database, files } = portal, cookie = await register(database, "old"); await signedIn(database, "admin-a", "admin");
    if (start !== "no CV yet") await seedCv(database, start, { revision: start === "form_sent" ? 2 : 0 });
    const { answers, revision } = await load(cookie);
    await files.put(`cvs/${CONTACT}/answers-photo-${PHOTO}`, JPEG);
    await refused(saveOwnAnswers(CONFIG, database, pausedOn(portal, "head"), OLD, { answers: complete(answers), revision }));
    const row = await cvRow(database);
    if (start === "no CV yet") assert.equal(row, null); else assert.deepEqual(row, { ...REMOVED, status: start });
    assert.ok(!JSON.stringify(await answersRow(database)).includes("FC One"), "the erased draft stays erased");
    assert.equal((await cvSummary(database, CONTACT))?.removed, start === "no CV yet" ? undefined : true);
  });
});

test("blocker 2, the other player writes: Send to team, a photo and a prefill PDF resumed after the anonymise leave no answers, no move, no notice and no file", async () => {
  for (const write of ["submit", "photo", "pdf"] as const) await withPortal(async portal => {
    const { database, files } = portal, cookie = await register(database, "old"); await signedIn(database, "admin-a", "admin");
    await seedCv(database, "form_sent");
    await files.put(`cvs/${CONTACT}/answers-photo-${PHOTO}`, JPEG, { httpMetadata: { contentType: "image/jpeg" } });
    const { answers, revision } = await load(cookie);
    assert.equal((await save(cookie, complete(answers), revision)).status, 200);
    if (write === "submit") await refused(submitOwnAnswers(CONFIG, database, pausedOn(portal, "head"), OLD, { revision: revision + 1 }), write);
    if (write === "photo") await refused(storeOwnCvPhoto(CONFIG, database, pausedOn(portal, "put"), OLD, new Request(`${ORIGIN}/api/player/cv/photo`, { method: "POST", headers: { "content-type": "image/jpeg", "content-length": String(JPEG.byteLength) }, body: JPEG })), write);
    if (write === "pdf") await refused(importOwnCv(CONFIG, database, pausedOn(portal, "put"), OLD, new File([PDF], "cv.pdf", { type: "application/pdf" }), async () => ({ ok: true, rows: [] }) as never), write);
    assert.deepEqual(await cvRow(database), { ...REMOVED, status: "form_sent" }, write);
    assert.deepEqual([(await answersRow(database))?.answers, (await answersRow(database))?.submitted_answers], ["{}", null], write);
    assert.deepEqual((await files.list()).objects.map(object => object.key), [], `${write}: no file is left`);
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'cv_submitted'").first<{ n: number }>())?.n, 0, write);
  });
});

test("a file stored between the anonymise's file delete and its rows is swept after them: the upload was authorised, the anonymise still removes it", async () => {
  await withPortal(async portal => {
    const { database, files } = portal; await register(database, "old"); await signedIn(database, "admin-a", "admin"); await seedCv(database, "form_sent", { revision: 1 });
    const late = new Proxy(database, { get: (target, name) => {
      const own = Reflect.get(target, name) as unknown;
      if (typeof own !== "function") return own;
      if (name !== "batch") return own.bind(target);
      return async (statements: D1PreparedStatement[]) => {
        await files.put(`cvs/${CONTACT}/answers-photo-late.jpg`, JPEG); await files.put("cv-photos/00000001-0000-4000-8000-000000000000.jpg", JPEG);
        await target.prepare("UPDATE player_cv_answers SET public_photo_key = 'cv-photos/00000001-0000-4000-8000-000000000000.jpg' WHERE contact_id = ?").bind(CONTACT).run();
        return target.batch(statements);
      };
    } });
    await anonymise({ database: late, files });
    assert.deepEqual((await files.list()).objects.map(object => object.key), []);
  });
});

test("blocker 3: a refused first save changes nothing: a stale revision on a removed CV is a 409 and the CV still reads as removed under its former account", async () => {
  await withPortal(async portal => {
    const { database } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await seedCv(database, "form_sent", { revision: 3 }); await anonymise(portal);
    const cookie = await register(database, "new"), { answers } = await load(cookie);
    for (const revision of [2, 3, 7]) assert.equal((await save(cookie, { ...answers, position: "CB" }, revision)).status, 409, String(revision));
    assert.deepEqual(await cvRow(database), { ...REMOVED, status: "form_sent" });
    assert.deepEqual(await answersRow(database), { answers: "{}", revision: 3, submitted_answers: null });
    assert.equal((await cvSummary(database, CONTACT))?.removed, true);
    assert.equal((await getPlayerDetail(CONFIG, database, CONTACT))!.player.cvUrl, "", "Assets does not fall back to the old GHL link");
  });
});

for (const status of ["form_sent", "for_review", "approved"] as const) test(`blocker 4 (${status}): a player who registers again starts a new CV with none of the former player's GHL data, before and after the first save`, async () => {
  await withPortal(async portal => {
    const { database } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await seedCv(database, status, status === "form_sent" ? {} : { submission: "sub-old", revision: 4, file: `cv/${CONTACT}/${"0".repeat(32)}.pdf` });
    await database.prepare("INSERT INTO player_cv_update_requests(id,contact_id,account_id,note,status,created_at) VALUES ('u1',?,'old','Former note','open',?)").bind(CONTACT, AT).run();
    await anonymise(portal);
    const cookie = await register(database, "new"), form = await load(cookie);
    assert.deepEqual([form.revision, form.editable, form.answers.name, form.answers.contact.email], [0, true, "Sam Player", "sam@example.test"]);
    assert.deepEqual([form.answers.personal.dob, form.answers.personal.currentClub, form.answers.contact.phone, form.notes, form.intakeCv], ["", "", "", undefined, undefined], "not the former player's");
    assert.deepEqual(await importIntakeCv(CONFIG, database, portal.files, { id: "new", email: "sam@example.test", name: "Sam" }, { fetchImpl: async () => { throw new Error("the former player's PDF is not fetched"); } }), { facts: {}, found: [] });
    const own = await getOwnPlayerDetail(CONFIG, database, { id: "new", email: "sam@example.test", name: "Sam" });
    assert.ok(own.status === "ready" && own.detail.cv === null && own.detail.player.cvUrl === "", "their own page asks for a new CV");
    assert.equal((await save(cookie, form.answers, 0)).status, 200);
    assert.deepEqual(await cvRow(database), { player_account_id: "new", player_name: "Sam Player", status: "form_sent", file_key: null });
    assert.deepEqual({ ...await answersRow(database), answers: undefined }, { answers: undefined, revision: 1, submitted_answers: null });
    const again = await load(cookie);
    assert.deepEqual([again.answers.personal.dob, again.notes], ["", undefined]);
    assert.equal((await cvSummary(database, CONTACT))?.removed, undefined);
    assert.equal((await getPlayerDetail(CONFIG, database, CONTACT))!.player.cvUrl, "", "staff do not see the former player's link as this CV");
    assert.equal(await database.prepare("SELECT id FROM player_cv_update_requests").first(), null, "nor is the former request open on it");
  });
});

test("blocker 4, the other way in: Create CV with us on a removed CV starts it clean too", async () => {
  await withPortal(async portal => {
    const { database } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await seedCv(database, "own_failed", { revision: 5 }); await anonymise(portal);
    const cookie = await register(database, "new");
    assert.deepEqual(await (await choice(json("POST", "/api/player/cv/choice", cookie))).json(), { status: "form_sent" });
    assert.deepEqual(await cvRow(database), { player_account_id: "new", player_name: "Sam Player", status: "form_sent", file_key: null });
    const form = await load(cookie);
    assert.deepEqual([form.revision, form.answers.personal.dob], [0, ""]);
  });
});

test("blocker 5: a login link left on an anonymised account does not keep the next player's CV from their own anonymise", async () => {
  await withPortal(async portal => {
    const { database } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await database.batch([
      database.prepare("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('old', ?, 'admin-a')").bind(CONTACT),
      database.prepare("INSERT INTO player_contacts(contact_id, first_name, last_name, email, status, added_by, created_at, updated_at) VALUES (?, 'Sam', 'Player', 'sam@example.test', 'active', 'test', ?, ?)").bind(CONTACT, AT, AT),
    ]);
    await seedCv(database, "form_sent"); await anonymise(portal);
    const cookie = await register(database, "new");
    // The new registration's contact copy (payment-flow-contact.ts) holds their email again.
    await database.prepare("UPDATE player_contacts SET first_name = 'Sam', email = 'sam@example.test' WHERE contact_id = ?").bind(CONTACT).run();
    const { answers } = await load(cookie);
    assert.equal((await save(cookie, { ...complete(answers), photoFileId: null }, 0)).status, 200);
    assert.deepEqual((await anonymise(portal, "new")).keptContacts, []);
    assert.deepEqual(await cvRow(database), { player_account_id: "new", player_name: "Deleted player", status: "form_sent", file_key: null });
    assert.equal((await answersRow(database))?.answers, "{}");
  });
});

test("blocker 6: a PDF uploaded from a CV Review tab left open over the anonymise is refused: no file, no move, no email; so is every other staff write", async () => {
  await withPortal(async portal => {
    const { database, files } = portal, admin = await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await seedCv(database, "for_review", { submission: "sub-old", revision: 1 }); await anonymise(portal);
    const form = new FormData(); form.append("file", new File([PDF], "made.pdf", { type: "application/pdf" }));
    const probe = new Response(form), body = await probe.arrayBuffer();
    const answer = await reviewUpload(new Request(`${ORIGIN}/api/cv-review/${CONTACT}/file?submission=sub-old`, { method: "POST", headers: headers(admin, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }), { params: Promise.resolve({ id: CONTACT }) });
    assert.equal(answer.status, 409);
    assert.deepEqual(await cvRow(database), { ...REMOVED, status: "for_review" });
    assert.deepEqual([(await files.list()).objects.length, mails], [0, 0]);

    // Funds received later (a second registration on the contact) does not announce the removed answers to the admins.
    await fundsReceivedCvNotice(database, "s-old", AT).run();
    assert.equal((await database.prepare("SELECT COUNT(*) AS n FROM notifications WHERE kind = 'cv_submitted'").first<{ n: number }>())?.n, 0);

    // An open update request on an approved CV: neither a replacement nor a decline.
    await database.batch([
      database.prepare("UPDATE player_cvs SET status = 'approved' WHERE contact_id = ?").bind(CONTACT),
      database.prepare("INSERT INTO player_cv_update_requests(id,contact_id,account_id,note,status,created_at) VALUES ('u1',?,'old','Former note','open',?)").bind(CONTACT, AT),
    ]);
    await refused(replaceApprovedCv(database, files, async () => { throw new Error("no mail"); }, CONTACT, "admin-a", new File([PDF], "new.pdf", { type: "application/pdf" })));
    await refused(declineCvUpdate(database, CONTACT, "admin-a", { note: "No" }));
    assert.equal((await database.prepare("SELECT status FROM player_cv_update_requests WHERE id = 'u1'").first<{ status: string }>())?.status, "open");
  });
});

test("blocker 6, inside the batch: the anonymise lands while the staff PDF is being stored, or before a CV is attached for the first time", async () => {
  await withPortal(async portal => {
    const { database, files } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old");
    await seedCv(database, "for_review", { submission: "sub-old", revision: 1 });
    await refused(uploadCvAsAdmin(database, pausedOn(portal, "put"), async () => { throw new Error("no mail"); }, CONTACT, "admin-a", new File([PDF], "made.pdf", { type: "application/pdf" }), "sub-old", true));
    assert.deepEqual([await cvRow(database), (await files.list()).objects.length], [{ ...REMOVED, status: "for_review" }, 0]);
  });
  await withPortal(async portal => {
    const { database } = portal; await signedIn(database, "admin-a", "admin"); await register(database, "old"); await anonymise(portal);
    assert.equal(await createApprovedCv(database, { contactId: CONTACT, accountId: "old", name: "Sam Player", actorId: "admin-a", fileKey: `cv/${CONTACT}/${"1".repeat(32)}.pdf`, fileName: "cv.pdf", note: "Imported" }), false);
    assert.equal(await cvRow(database), null);
  });
});
