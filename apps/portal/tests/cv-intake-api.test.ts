import assert from "node:assert/strict";
import test from "node:test";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { GET as loadAnswers, PUT as saveAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as importIntake } from "../src/app/api/player/cv/import-intake/route";
import { GET as videoCard } from "../src/app/api/player/video/route";
import { createAccountAuth } from "../src/server/account-auth";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { getOwnPlayerJourney } from "../src/server/player-detail";
import { ghlConfig } from "../src/server/ghl";
import { listUploadedCvs } from "../src/server/cv-import";
import type { CvAnswers } from "../src/lib/cv-answers";
import { openPortalDb, carryOverPasswords, TEST_SECRET } from "./portal-db";
import { textPdf } from "./cv-import-pdfs";

/*
 * Issue #334 (PR B) through the real route handlers, real sessions, a local D1 and R2. GHL is a read-only stub; the pre-call CV PDF is served by the same fake fetch, which
 * records every request (its URL, redirect mode and Authorization header), so the tests prove which hosts are asked, with which token, and that nothing else is.
 */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", STUB = "http://127.0.0.1:9", PASSWORD = "cv-intake-password-1";
const CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: STUB, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const GHL_FILE = "https://services.leadconnectorhq.com/documents/download/", STORAGE_FILE = "https://storage.googleapis.com/msgsndr/loc/media/";
const FIELDS = [
  { id: "pp", name: "Primary Position" }, { id: "QP5lJfuYXgq35z3dVK4a", name: "Passport Countries" }, { id: "club", name: "Current Club", fieldKey: "contact.current_club" },
  { id: "height", name: "Height (cm)" }, { id: "weight", name: "Weight (kg)" }, { id: "foot", name: "Preferred Foot" },
  { id: "icv", name: "Intake CV Upload", fieldKey: "contact.intake_cv_upload", dataType: "FILE_UPLOAD" }, { id: "avl", name: "Application Video Link", fieldKey: "contact.application_video_link" },
];

const contacts: Record<string, Record<string, unknown>> = {}, files: Record<string, Uint8Array | "throw"> = {};
const realFetch = globalThis.fetch, requests: { url: string; redirect?: string; authorization: string | null }[] = [];
test.before(() => {
  globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, redirect: init?.redirect, authorization: new Headers(init?.headers).get("authorization") });
    if (url in files) { const body = files[url]; if (body === "throw") throw new TypeError("redirect or network"); return new Response(body, { headers: { "content-type": "application/pdf" } }); }
    if (!url.startsWith(STUB)) throw new Error("Network is off in tests.");
    const path = url.slice(STUB.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: FIELDS });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function signedIn(database: D1Database, id: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,'player','active',1,?,0,0)").bind(id, id, `${id}@example.test`, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
type Seed = { values?: Record<string, unknown>; answers?: Record<string, unknown>; profile?: Record<string, unknown>; invoiceDetails?: boolean };
/** A player linked to their contact. With `profile` the registration is a new-flow one with a plan (the closer's profile) at Proof uploaded; else a Flow 1 approval with no plan. */
async function player(database: D1Database, id: string, seed: Seed = {}) {
  const cookie = await signedIn(database, id), at = "2026-09-01T10:00:00.000Z", flow2 = Boolean(seed.profile);
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, phone: "+1 555 0100", tags: [], customFields: Object.entries(seed.values ?? {}).map(([field, value]) => ({ id: field, value })) };
  await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id,flow_version) VALUES (?,?,?,?,?,?,?,'[]',?,?,?)`)
    .bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, JSON.stringify(seed.answers ?? {}), flow2 ? "proof_uploaded" : "approved", id, flow2 ? 2 : 1).run();
  if (flow2) {
    await database.prepare(`INSERT INTO payment_plans (submission_id, public_code, reference, package, windows, payment_option, bt_price_minor, standard_price_minor, saving_minor, offer_expires_on, country, settlement_currency, payer_name, payer_email, payer_whatsapp, terms_accepted_at, created_at, updated_at, profile_json)
      VALUES (?, ?, ?, 'one_window', '[]', 'full', 250000, 263000, 13000, '2026-12-31', 'PH', 'EUR', 'Parent Payer', 'parent@example.test', '+639999999999', ?, ?, ?, ?)`).bind(`s-${id}`, id.slice(0, 6).padEnd(6, "x").toUpperCase(), `REF-${id}`, at, at, at, JSON.stringify(seed.profile)).run();
    if (seed.invoiceDetails !== false) await database.prepare("INSERT INTO invoice_details(submission_id, account_id, legal_name, street, city, postcode, country, email, confirm_text, submitted_at) VALUES (?, ?, 'Payer', '1 St', 'Manila', '1000', 'PH', ?, 'x', ?)").bind(`s-${id}`, id, `${id}@example.test`, at).run();
  }
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const get = (path: string, cookie: string) => new Request(`${ORIGIN}${path}`, { headers: headers(cookie) });
const post = (path: string, cookie: string, extra: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { method: "POST", headers: headers(cookie, extra) });
const put = (cookie: string, body: unknown) => new Request(`${ORIGIN}/api/player/cv/answers`, { method: "PUT", headers: headers(cookie, { "content-type": "application/json" }), body: JSON.stringify(body) });
type Loaded = { answers: CvAnswers; revision: number; editable: boolean; unmapped?: { positions: string[]; passports: string[] }; intakeCv?: { fileName: string; key: string } };
const load = async (cookie: string) => (await (await loadAnswers(get("/api/player/cv/answers", cookie))).json()) as Loaded;
const intake = async (cookie: string) => { const response = await importIntake(post("/api/player/cv/import-intake", cookie)); return { status: response.status, body: await response.json() as { facts?: Record<string, unknown>; error?: string } }; };
/** A CV page with enough text to read (a near-empty page reads as a scan), plus the given rows. */
const cvPdf = (rows: string[][]) => textPdf([["Sample Player"], ["PROFILE"], ["A hard-working player who reads the game well and keeps the ball moving forward under pressure."], ...rows]);
const fileRequests = () => requests.filter(request => !request.url.startsWith(STUB));

async function withPortal(run: (portal: { database: D1Database; bucket: R2Bucket }) => Promise<void>) {
  const { proxy, database, files: bucket } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: bucket, ...ENV }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  requests.length = 0; resetFieldCache();
  try { await run({ database, bucket }); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}

const GHL_VALUES = {
  pp: ["Goalkeeper", "Wizard"], QP5lJfuYXgq35z3dVK4a: "Spain, Atlantis", club: "FC Real", height: 182, weight: 76, foot: ["Left", "Right"],
  icv: { "u-1": { url: `${GHL_FILE}ann?alt=media`, meta: { originalname: "Ann CV.pdf" } } }, avl: "https://youtu.be/ann-highlights",
};

test("criteria 15 to 19: the form prefills from the onboarding record, then GHL, with no extra GHL call and no PDF fetch; a saved draft never changes; a closed CV gets no warnings or PDF", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann", { values: GHL_VALUES, answers: { firstName: "Ann", lastName: "Lee", playerEmail: "ann@example.test", phoneCountry: "ph", whatsappNational: "9001112222" },
      profile: { positions: ["CB", "Striker"], passports: "Italy, Trinidad and Tobago", dateOfBirth: "2005-06-01", nationality: "Italian" } });
    requests.length = 0;
    const first = await load(ann);
    assert.equal(first.revision, 0); assert.equal(first.editable, true);
    assert.equal(first.answers.name, "Ann Lee"); assert.equal(first.answers.contact.email, "ann@example.test"); assert.equal(first.answers.contact.phone, "+639001112222", "the player's WhatsApp, never the payer's");
    assert.equal(first.answers.personal.dob, "2005-06-01"); assert.equal(first.answers.position, "CB, ST"); assert.equal(first.answers.personal.passport, "Italy, Trinidad and Tobago");
    assert.equal(first.answers.personal.currentClub, "FC Real"); assert.equal(first.answers.personal.height, "182 cm"); assert.equal(first.answers.personal.weight, "76 kg"); assert.equal(first.answers.personal.foot, "Both");
    assert.equal(first.unmapped, undefined, "the record's positions and passports skip GHL, so no GHL warnings");
    assert.equal(first.intakeCv?.fileName, "Ann CV.pdf"); assert.match(first.intakeCv?.key ?? "", /^[0-9a-f]{16}$/);
    assert.doesNotMatch(JSON.stringify(first), /leadconnectorhq|alt=media/, "the file link never reaches the browser");
    assert.deepEqual(fileRequests(), [], "no PDF fetch on load");
    assert.ok(requests.every(request => /\/contacts\/c-ann|\/locations\//.test(request.url)), "only the contact and its field list, as before");

    // A Flow 1 player with no plan: GHL fills, and what does not map comes back.
    const bob = await player(database, "bob", { values: { ...GHL_VALUES, club: "Free agent", icv: "" } });
    const bobFirst = await load(bob);
    assert.equal(bobFirst.answers.name, "Player bob"); assert.equal(bobFirst.answers.position, "GK"); assert.equal(bobFirst.answers.personal.passport, "Spain");
    assert.equal(bobFirst.answers.personal.currentClub, "", "Free agent is blank");
    assert.deepEqual(bobFirst.unmapped, { positions: ["Wizard"], passports: ["Atlantis"] }); assert.equal(bobFirst.intakeCv, undefined);
    // Create CV with us stores the same prefill (one builder), at revision 0; the form still gets the fresh prefill and its warnings.
    assert.equal((await choice(post("/api/player/cv/choice", bob))).status, 200);
    const stored = await database.prepare("SELECT answers, revision FROM player_cv_answers WHERE contact_id = 'c-bob'").first<{ answers: string; revision: number }>();
    assert.equal(stored?.revision, 0); assert.deepEqual(JSON.parse(stored!.answers), bobFirst.answers);
    assert.deepEqual((await load(bob)).unmapped, bobFirst.unmapped);
    // The player details page counts the CV sections from the same prefill.
    const journey = await getOwnPlayerJourney(await ghlConfig(), database, { id: "bob", email: "bob@example.test", name: "bob" });
    assert.ok(journey.cvSections, "the CV is still the player's to send");
    // A saved draft (revision 1 or more) is never changed: GHL changes are not applied and no warnings come back.
    const saved = await saveAnswers(put(bob, { answers: { ...bobFirst.answers, position: "ST", personal: { ...bobFirst.answers.personal, height: "190 cm" } }, revision: 0 }));
    assert.equal(saved.status, 200);
    contacts["c-bob"].customFields = [{ id: "height", value: 170 }, { id: "pp", value: "Centre back" }];
    resetFieldCache();
    const after = await load(bob);
    assert.equal(after.revision, 1); assert.equal(after.answers.position, "ST"); assert.equal(after.answers.personal.height, "190 cm");
    assert.equal(after.unmapped, undefined); assert.equal(after.intakeCv, undefined);

    // A closed CV (with the team) never returns warnings or the PDF.
    const cat = await player(database, "cat", { values: GHL_VALUES });
    await database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES ('c-cat','cat','Player cat','generated','for_review',?,?)").bind("2026-09-02T00:00:00.000Z", "2026-09-02T00:00:00.000Z").run();
    const closed = await load(cat);
    assert.equal(closed.editable, false); assert.equal(closed.unmapped, undefined); assert.equal(closed.intakeCv, undefined);
  });
});

test("criteria 20 and 22: the import checks origin, session, rate limit and work gate; reads only the contact's file from an allowed host, without redirects; keeps one copy for admins", async () => {
  await withPortal(async ({ database, bucket }) => {
    const ann = await player(database, "ann", { values: GHL_VALUES, profile: { positions: ["CB"] } });
    files[`${GHL_FILE}ann?alt=media`] = await cvPdf([["Date of birth: 14/03/2005"], ["Current club: Old FC"], ["Height: 1.84 m"]]);
    assert.equal((await importIntake(post("/api/player/cv/import-intake", ann, { origin: "https://evil.example" }))).status, 403, "same origin first");
    assert.equal((await importIntake(post("/api/player/cv/import-intake", ""))).status, 401, "then a player session");
    requests.length = 0;
    const read = await intake(ann);
    assert.equal(read.status, 200);
    assert.deepEqual(read.body.facts, { dob: "2005-03-14", currentClub: "Old FC", height: "184 cm" });
    const fetched = fileRequests();
    assert.equal(fetched.length, 1); assert.equal(fetched[0].url, `${GHL_FILE}ann?alt=media`); assert.equal(fetched[0].redirect, "error", "no redirects");
    assert.equal(fetched[0].authorization, "Bearer test-token", "GHL's own API host gets the GHL token");
    // Decision 10: one copy, kept once per file, listed for admins as the pre-call CV.
    assert.equal((await intake(ann)).status, 200);
    const kept = await listUploadedCvs(bucket, "c-ann");
    assert.equal(kept.length, 1, "the same file is kept once"); assert.equal(kept[0].fileName, "Ann CV.pdf"); assert.equal(kept[0].source, "intake");
    const object = await bucket.head(kept[0].key);
    assert.equal(object?.customMetadata?.source, "intake"); assert.match(object?.customMetadata?.intakeKey ?? "", /^[0-9a-f]{16}$/); assert.equal(object?.customMetadata?.accountId, "ann");

    // A storage host gets no token; a host off the list, a non-PDF or a failed fetch give no facts and no error.
    const eve = await player(database, "eve", { values: { icv: `${STORAGE_FILE}eve-cv.pdf` } });
    files[`${STORAGE_FILE}eve-cv.pdf`] = await cvPdf([["Preferred foot: Left"]]);
    requests.length = 0;
    assert.deepEqual((await intake(eve)).body.facts, { foot: "Left" });
    assert.equal(fileRequests()[0].authorization, null, "never the GHL token to a storage host");
    const fay = await player(database, "fay", { values: { icv: "https://evil.example.com/fay-cv.pdf" } });
    requests.length = 0;
    assert.deepEqual(await intake(fay), { status: 200, body: { facts: {}, found: [] } });
    assert.deepEqual(fileRequests(), [], "a host off the list is never asked");
    const gus = await player(database, "gus", { values: { icv: `${STORAGE_FILE}gus.pdf` } });
    files[`${STORAGE_FILE}gus.pdf`] = new TextEncoder().encode("<html>not a pdf</html>");
    assert.deepEqual((await intake(gus)).body.facts, {});
    assert.deepEqual(await listUploadedCvs(bucket, "c-gus"), [], "a file that is not a PDF is not kept");
    const hal = await player(database, "hal", { values: { icv: `${STORAGE_FILE}hal.pdf` } });
    files[`${STORAGE_FILE}hal.pdf`] = "throw";
    assert.deepEqual((await intake(hal)).body.facts, {});

    // A form already saved gets no facts and no fetch; a closed form is 409.
    const loaded = await load(ann);
    assert.equal((await saveAnswers(put(ann, { answers: loaded.answers, revision: 0 }))).status, 200);
    requests.length = 0;
    assert.deepEqual(await intake(ann), { status: 200, body: { facts: {}, found: [] } });
    assert.deepEqual(fileRequests(), []);
    await database.prepare("UPDATE player_cvs SET status = 'for_review' WHERE contact_id = 'c-ann'").run();
    assert.equal((await intake(ann)).status, 409);

    // The work gate (#366): a new-flow player without the invoice details is refused before any GHL read.
    const ivy = await player(database, "ivy", { values: GHL_VALUES, profile: {}, invoiceDetails: false });
    requests.length = 0;
    assert.equal((await intake(ivy)).status, 403);
    assert.deepEqual(requests, [], "nothing is read for a closed work gate");

    // 20 an hour per account, counted before the contact is read.
    const jon = await player(database, "jon");
    const statuses: number[] = [];
    for (let at = 0; at < 21; at++) statuses.push((await intake(jon)).status);
    assert.equal(statuses.filter(code => code === 200).length, 20); assert.equal(statuses.at(-1), 429);
  });
});

test("criterion 21: an explicit Free agent on GHL keeps the club blank whatever the PDF says; a blank GHL club takes the PDF's", async () => {
  await withPortal(async ({ database }) => {
    const kim = await player(database, "kim", { values: { club: "Free agent", icv: `${STORAGE_FILE}kim.pdf` } });
    files[`${STORAGE_FILE}kim.pdf`] = await cvPdf([["Current club: Old FC"]]);
    assert.deepEqual((await intake(kim)).body.facts, {});
    const lee = await player(database, "lee", { values: { icv: `${STORAGE_FILE}lee.pdf` } });
    files[`${STORAGE_FILE}lee.pdf`] = await cvPdf([["Current club: Active FC"]]);
    assert.deepEqual((await intake(lee)).body.facts, { currentClub: "Active FC" });
  });
});

test("criterion 28: the footage step gets the application video link only when it is a good clip link, from the contact already read", async () => {
  await withPortal(async ({ database }) => {
    const ann = await player(database, "ann", { values: GHL_VALUES });
    requests.length = 0;
    const card = await (await videoCard(get("/api/player/video", ann))).json() as { state: string; applicationVideo?: string };
    assert.equal(card.state, "form"); assert.equal(card.applicationVideo, "https://youtu.be/ann-highlights");
    assert.ok(requests.every(request => /\/contacts\/c-ann|\/locations\//.test(request.url)), "no extra GHL call");
    const bad = await player(database, "bad", { values: { avl: "my video on facebook" } });
    assert.equal(((await (await videoCard(get("/api/player/video", bad))).json()) as { applicationVideo?: string }).applicationVideo, undefined);
  });
});
