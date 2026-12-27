import assert from "node:assert/strict";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import test from "node:test";
import { ThemeProvider } from "@fxp/design-system";
import { GET as loadAnswers } from "../src/app/api/player/cv/answers/route";
import { POST as choice } from "../src/app/api/player/cv/choice/route";
import { POST as importIntake } from "../src/app/api/player/cv/import-intake/route";
import { POST as upload } from "../src/app/api/player/cv/upload/route";
import { PUT as saveSwitch } from "../src/app/api/settings/cv-ai/route";
import { cvAiStatus } from "../src/components/cv-ai-card";
import { SettingsView } from "../src/components/settings-view";
import { createAccountAuth } from "../src/server/account-auth";
import { cvAi } from "../src/server/cv-ai-runtime";
import { managesCvAi, readCvAi } from "../src/server/cv-ai-setting";
import { resetFieldCache } from "../src/server/ghl";
import { hashPassword } from "../src/server/password";
import { imagePdf, pdfFile, textPdf } from "./cv-import-pdfs";
import { TEST_SECRET, carryOverPasswords, openPortalDb } from "./portal-db";

Object.assign(globalThis, { React });

/* Issue #817 through the real route handlers, real sessions and a local D1 and R2. `env.AI` is a stub that records its calls; GHL and the pre-call PDF are a fake fetch. */
const ORIGIN = "https://portal.test", LOCAL = "http://localhost:3000", GHL = "http://127.0.0.1:9", PASSWORD = "cv-ai-password-1", CONTEXT = Symbol.for("__cloudflare-context__");
const ENV = { APP_URL: LOCAL, GHL_PRIVATE_TOKEN: "test-token", GHL_LOCATION_ID: "loc", GHL_API_BASE: GHL, APP_ENV: "production", BETTER_AUTH_SECRET: TEST_SECRET, RESEND_API_KEY: "test-key", RESEND_MAIL_FROM: "portal@example.test" };
const FILE = "https://storage.googleapis.com/msgsndr/loc/media/cv.pdf";
const FIELDS = [{ id: "club", name: "Current Club", fieldKey: "contact.current_club" }, { id: "icv", name: "Intake CV Upload", fieldKey: "contact.intake_cv_upload", dataType: "FILE_UPLOAD" }];
/** The rules read the foot; the rest is in words only the model reads. */
const CV = [["Muestra Player"], ["Preferred foot: Right"], ["Mide un metro ochenta y dos, juega en el CD Muestra desde 2023 y nacio en Sevilla"]];
const ANSWERS = { height: { type: "text", value: "1.82 m" }, foot: { type: "enum", value: "Left" }, currentClub: { type: "text", value: "CD Muestra" }, aboutMe: { type: "text", value: "Injected" }, clubs: { type: "list", value: [{ name: "CD Muestra", country: "Spain", years: "2023 - present" }] } };

const contacts: Record<string, unknown> = {};
let cvBytes: Uint8Array<ArrayBuffer>, calls: { model: string; input: { state: string; fields: Record<string, unknown> } }[] = [], fail = false;
const AI = { run: async (model: string, input: unknown) => { calls.push({ model, input } as (typeof calls)[number]); if (fail) throw new Error("model down: Muestra"); return { model: "clairic-27b", answers: ANSWERS, truncated: false, usage: { input_tokens: 1, output_tokens: 0 } }; } };
const realFetch = globalThis.fetch;
test.before(async () => {
  cvBytes = new Uint8Array(await textPdf(CV));
  globalThis.fetch = (async (input: unknown) => {
    const url = String(input);
    if (url === FILE) return new Response(cvBytes, { headers: { "content-type": "application/pdf" } });
    if (!url.startsWith(GHL)) throw new Error("Network is off in tests.");
    const path = url.slice(GHL.length);
    if (path.startsWith("/locations/")) return Response.json({ customFields: FIELDS });
    const contact = contacts[decodeURIComponent(path.replace("/contacts/", ""))];
    return contact ? Response.json({ contact }) : new Response("missing", { status: 400 });
  }) as typeof fetch;
});
test.after(() => { globalThis.fetch = realFetch; });

async function withPortal(run: (database: D1Database) => Promise<void>, env: Record<string, unknown> = { AI }) {
  const { proxy, database, files } = await openPortalDb(), global = globalThis as unknown as Record<symbol, unknown>, previous = global[CONTEXT];
  global[CONTEXT] = { env: { DB: database, PORTAL_FILES: files, ...ENV, ...env }, cf: {}, ctx: { waitUntil: () => undefined, passThroughOnException: () => undefined } };
  calls = []; fail = false; resetFieldCache();
  try { await run(database); } finally { global[CONTEXT] = previous; await proxy.dispose(); }
}
async function signedIn(database: D1Database, id: string, role: string) {
  await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,password_hash,password_reset_required,must_change_password) VALUES (?,?,?,?,'active',1,?,0,0)").bind(id, id, `${id}@example.test`, role, await hashPassword(PASSWORD)).run();
  await carryOverPasswords(database);
  const login = await createAccountAuth(database, { APP_URL: LOCAL }).handler(new Request(`${LOCAL}/api/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin: LOCAL }, body: JSON.stringify({ email: `${id}@example.test`, password: PASSWORD }) }));
  assert.equal(login.status, 200, `${id} signs in`);
  return login.headers.get("set-cookie")!.split(";")[0];
}
async function player(database: D1Database, id: string, values: Record<string, unknown> = {}) {
  const cookie = await signedIn(database, id, "player"), at = "2026-09-01T10:00:00.000Z";
  contacts[`c-${id}`] = { id: `c-${id}`, type: "customer", contactName: `Player ${id}`, email: `${id}@example.test`, tags: [], customFields: Object.entries({ icv: FILE, ...values }).map(([field, value]) => ({ id: field, value })) };
  await database.prepare("INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (?,?,?,?,?,?,'{}','[]','approved',?)").bind(`s-${id}`, at, at, at, `${id}@example.test`, `c-${id}`, id).run();
  return cookie;
}
const headers = (cookie: string, extra: Record<string, string> = {}) => ({ host: "portal.test", origin: ORIGIN, ...(cookie ? { cookie } : {}), ...extra });
const change = (cookie: string, body: unknown, extra: Record<string, string> = {}) => saveSwitch(new Request(`${ORIGIN}/api/settings/cv-ai`, { method: "PUT", headers: headers(cookie, { "content-type": "application/json", ...extra }), body: JSON.stringify(body) }));
const turnOn = (database: D1Database) => database.prepare("INSERT INTO portal_settings(key, value, updated_at, updated_by) VALUES ('cv_ai','on','2026-12-27T00:00:00Z','x')").run();
async function send(cookie: string, file: File) {
  const form = new FormData(); form.append("file", file);
  const probe = new Response(form), body = await probe.arrayBuffer();
  const response = await upload(new Request(`${ORIGIN}/api/player/cv/upload`, { method: "POST", headers: headers(cookie, { "content-type": probe.headers.get("content-type")!, "content-length": String(body.byteLength) }), body }));
  return { status: response.status, body: await response.json() as { facts?: Record<string, unknown>; found?: string[]; error?: string } };
}
/** As the form sends it when it opens (no body), or with the body the button sends. */
const intake = async (cookie: string, body?: string) => (await (await importIntake(new Request(`${ORIGIN}/api/player/cv/import-intake`, { method: "POST", headers: headers(cookie, body ? { "content-type": "application/json" } : {}), body }))).json()) as { facts: Record<string, unknown>; aiOffer?: string[]; fromAi?: string[] };
const ASKED = '{"ai":true}';
const logs = async <T>(work: () => Promise<T>) => { const lines: string[] = [], { log, error } = console; console.log = console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); }; try { return { result: await work(), lines }; } finally { Object.assign(console, { log, error }); } };

test("AC1, AC2, AC4, AC9, AC10: the upload and the pre-call import read by the rules alone while off, add the model's facts while on, and fall back to the rules on an error", async () => {
  await withPortal(async database => {
    const ann = await player(database, "ann");
    assert.deepEqual((await send(ann, pdfFile(cvBytes))).body, { facts: { foot: "Right" }, found: ["foot"] });
    assert.deepEqual(await intake(ann), { facts: { foot: "Right" }, found: ["foot"] });
    assert.deepEqual((await intake(ann, ASKED)).facts, { foot: "Right" });
    assert.equal(calls.length, 0, "off: no call");
    await turnOn(database);
    const filled = { foot: "Right", height: "182 cm", currentClub: "CD Muestra", clubs: [{ name: "CD Muestra", country: "Spain", years: "2023 to present" }] };
    const read = await logs(() => send(ann, pdfFile(cvBytes)));
    assert.deepEqual(read.result.body, { facts: filled, found: ["currentClub", "height", "foot", "clubs"], fromAi: ["currentClub", "height", "clubs"] });
    assert.deepEqual(await intake(ann, ASKED), read.result.body);
    assert.equal(calls.length, 2); assert.match(calls[0].input.state, /Mide un metro/); assert.equal("foot" in calls[0].input.fields, false);
    assert.doesNotMatch(JSON.stringify(calls), /ann@example|c-ann|"ann"/, "no account, contact or email goes with the text");
    fail = true;
    const down = await logs(() => send(ann, pdfFile(cvBytes)));
    assert.deepEqual(down.result, { status: 200, body: { facts: { foot: "Right" }, found: ["foot"] } });
    assert.doesNotMatch([...read.lines, ...down.lines].join("\n"), /Muestra|182|metro/);
  });
});

test("finding 1: the pre-call read the form makes by itself never calls the model; only the button's body does", async () => {
  await withPortal(async database => {
    const eva = await player(database, "eva"); await turnOn(database);
    for (const body of [undefined, "", "null", "{}", '{"ai":false}', '{"ai":"true"}', '{"ai":true,"url":"https://evil.example/cv.pdf"}', "not json"]) {
      const { facts, fromAi, aiOffer } = await intake(eva, body);
      assert.deepEqual(facts, { foot: "Right" }, `rules only: ${body}`); assert.equal(fromAi, undefined);
      assert.deepEqual(aiOffer, ["dob", "passport", "currentClub", "height", "weight", "clubs"], "it says what is still blank");
    }
    assert.equal(calls.length, 0, "nothing was sent before the person asked");
    assert.equal((await intake(eva, ASKED)).facts.height, "182 cm"); assert.equal(calls.length, 1);
    // An answer typed and autosaved since the form opened does not take the button away.
    await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, updated_at) VALUES ('c-eva','{}',1,'2026-12-27')").run();
    assert.deepEqual((await intake(eva)).facts, {}); assert.equal((await intake(eva, ASKED)).facts.height, "182 cm"); assert.equal(calls.length, 2);
  });
  await withPortal(async database => {
    const eva = await player(database, "eva"); await turnOn(database);
    assert.equal((await intake(eva)).aiOffer, undefined, "no binding, nothing to offer");
  }, { AI: undefined });
});

test("AC10 and AC11: a scan is refused with no call, and nothing the model read is stored until the player saves", async () => {
  await withPortal(async database => {
    const bea = await player(database, "bea"); await turnOn(database);
    assert.equal((await choice(new Request(`${ORIGIN}/api/player/cv/choice`, { method: "POST", headers: headers(bea) }))).status, 200);
    assert.equal((await logs(async () => send(bea, pdfFile(await imagePdf())))).result.status, 422); assert.equal(calls.length, 0);
    const tables = (await database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name NOT LIKE 'd1_%'").all<{ name: string }>()).results;
    const holding = async () => { const found: string[] = []; for (const { name } of tables) { const { results } = await database.prepare(`SELECT * FROM "${name}"`).all(); if (/CD Muestra|182 cm/.test(JSON.stringify(results))) found.push(name); } return found; };
    assert.equal((await send(bea, pdfFile(cvBytes))).body.facts?.height, "182 cm"); await intake(bea, ASKED);
    assert.equal(calls.length, 2);
    assert.deepEqual(await holding(), [], "no table holds a fact the model read");
    const form = await (await loadAnswers(new Request(`${ORIGIN}/api/player/cv/answers`, { headers: headers(bea) }))).json() as { answers: { personal: { height: string } }; revision: number };
    assert.equal(form.answers.personal.height, ""); assert.equal(form.revision, 0);
  });
});

test("AC12: a player recorded as a free agent keeps a blank current club on both paths, also with AI on", async () => {
  await withPortal(async database => {
    const kim = await player(database, "kim", { club: "Free agent" }); await turnOn(database);
    for (const facts of [(await send(kim, pdfFile(cvBytes))).body.facts!, (await intake(kim, ASKED)).facts]) { assert.equal("currentClub" in facts, false); assert.equal(facts.height, "182 cm"); }
    assert.equal((await intake(kim)).aiOffer?.includes("currentClub"), false, "and not offered");
    assert.equal(calls.length, 2); for (const call of calls) assert.equal("currentClub" in call.input.fields, false, "not even asked for");
  });
});

test("AC7: off by default; the server refuses signed out, player, closer, partner, staff and another origin; an admin turns it on and off, each change audited", async () => {
  await withPortal(async database => {
    assert.deepEqual(await readCvAi(database), { on: false, since: null, byName: null });
    assert.equal((await change("", { enabled: true })).status, 401);
    for (const role of ["player", "closer", "partner", "staff", "parent"]) assert.ok([401, 403].includes((await change(await signedIn(database, `x-${role}`, role), { enabled: true })).status), role);
    const admin = await signedIn(database, "ana", "admin");
    assert.equal((await change(admin, { enabled: true }, { origin: "https://evil.test" })).status, 403);
    for (const body of [{ enabled: "yes" }, { enabled: true, more: 1 }, null]) assert.equal((await change(admin, body)).status, 400);
    assert.equal(await database.prepare("SELECT COUNT(*) AS n FROM portal_settings WHERE key = 'cv_ai'").first("n"), 0, "nothing was stored");
    const on = await (await change(admin, { enabled: true })).json() as { cvAi: { on: boolean; byName: string } };
    assert.equal(on.cvAi.on, true); assert.equal(on.cvAi.byName, "ana");
    assert.equal(((await (await change(admin, { enabled: false })).json()) as { cvAi: { on: boolean } }).cvAi.on, false);
    assert.deepEqual((await database.prepare("SELECT action FROM audit_events WHERE action LIKE 'cv_ai.%' ORDER BY rowid").all<{ action: string }>()).results.map(row => row.action), ["cv_ai.on", "cv_ai.off"]);
  });
  assert.equal(managesCvAi({ role: "admin", status: "active", mustChangePassword: true }), false, "not before the default password is changed");
});

test("the card shows in Settings for an admin only, off, with the privacy reminder", () => {
  const off = { on: false, since: null, byName: null };
  assert.equal(cvAiStatus(off), "Off. CVs are read by fixed rules only.");
  assert.match(cvAiStatus({ on: true, since: "2026-12-27T09:00:00Z", byName: "Ana" }, "UTC"), /^On\..* Changed .* by Ana\.$/);
  const view = (cvAi: typeof off | null) => renderToStaticMarkup(React.createElement(ThemeProvider, { initialPreference: "dark" }, React.createElement(SettingsView, { sound: null, payment: null, approver: false, packs: null, ghlSync: null, cvAi, initialOpen: ["cv-ai"] })));
  assert.match(view(off), /AI reading of CVs/); assert.match(view(off), /OFF/); assert.match(view(off), /Update the privacy policy before you turn this on/);
  assert.doesNotMatch(view(null), /AI reading of CVs/);
});

test("the binding: used where it exists; a local run may name a loopback stub, and staging and production never read that name", async () => {
  await withPortal(async () => { assert.equal(await cvAi(), AI); });
  const named = async (env: Record<string, unknown>) => { let found: unknown; await withPortal(async () => { found = await cvAi(); }, env); return Boolean(found); };
  const stub = "http://127.0.0.1:4700";
  assert.equal(await named({ APP_ENV: "local" }), false, "no binding and no stub: the rules alone");
  assert.equal(await named({ APP_ENV: "local", CV_AI_LOCAL_ORIGIN: stub }), true);
  assert.equal(await named({ APP_ENV: "local", CV_AI_LOCAL_ORIGIN: "https://evil.example" }), false);
  for (const APP_ENV of ["staging", "production"]) assert.equal(await named({ APP_ENV, CV_AI_LOCAL_ORIGIN: stub }), false, APP_ENV);
});
