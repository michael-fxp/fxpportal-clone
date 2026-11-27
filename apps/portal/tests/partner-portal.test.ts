import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PARTNER_PLAYER_FIELDS, partnerCvPath, partnerVideoPath } from "../src/lib/partner-portal";
import type { PartnerPlayer } from "../src/lib/partner-portal";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { PartnerHome } from "../src/components/partner-home";
import { PartnerPlayerView } from "../src/components/partner-player";
import { createPartner, setPlayerPartners, updatePartner } from "../src/server/partners";
import { listPartnerPlayers, partnerCvRoute, partnerFor, partnerPlayer, partnerPlayersRoute, partnerVideoRoute } from "../src/server/partner-portal";
import { applyMigrationFile, openPortalDb } from "./portal-db";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #268, slice B: a partner's own players (/partner), the contact-free CV and the final video. Every fixture plants fake contact values (email, phone,
 * WhatsApp, guardian, GHL contact id, file keys) and the checks assert none of them reaches the partner's HTML, props (the RSC payload) or any partner API answer.
 */
const ORIGIN = "https://portal.test", ADMIN = "admin-1", AT = "2026-11-27T10:00:00Z";
const EMAIL = "sentinel.player@leak.test", PHONE = "+44 7700 900123", WHATSAPP = "+351 912 000 777", GUARDIAN = "sentinel.guardian@leak.test";
const ANA = "SentinelContactAna01", BO = "SentinelContactBo02", CY = "SentinelContactCy03", DI = "SentinelContactDi04";
const CV_KEY = `cvs/${ANA}/original.pdf`, VIDEO_KEY = `videos/${ANA}/edits/${"c".repeat(32)}.mp4`, SHA = "a".repeat(64), PARTNER_KEY = `cv-redacted/${ANA}/0001-partner-${"b".repeat(16)}.pdf`;
const SENTINELS = [EMAIL, PHONE, WHATSAPP, GUARDIAN, ANA, BO, CY, DI, CV_KEY, VIDEO_KEY, PARTNER_KEY, "/cv/", "/card/", "contactId", "sentinel.", "leak.test"];
const leaks = (text: string) => SENTINELS.filter(value => text.includes(value));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };

async function world() {
  const opened = await openPortalDb(), { database, files } = opened;
  const run = (sql: string, ...values: unknown[]) => database.prepare(sql).bind(...values).run();
  const account = (id: string, role: string, email: string, status = "active") =>
    run("INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password,whatsapp) VALUES (?,?,?,1,?,?,0,0,?)", id, `Name ${id}`, email, role, status, WHATSAPP);
  await account(ADMIN, "admin", "ada@example.test");
  await account("partner-a", "partner", "scout.a@example.test");
  await account("partner-b", "partner", "scout.b@example.test");
  await account("staff-1", "staff", "staff@example.test");
  const deps = { database, now: () => Date.parse(AT) };
  const a = await createPartner(deps, ADMIN, { name: "Agency A" }), b = await createPartner(deps, ADMIN, { name: "Agency B" });
  await run("UPDATE partners SET account_id = 'partner-a' WHERE id = ?", a.id);
  await run("UPDATE partners SET account_id = 'partner-b' WHERE id = ?", b.id);
  for (const [contact, first] of [[ANA, "Ana"], [BO, "Bo"], [CY, "Cy"], [DI, "Di"]] as const) {
    await run("INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at) VALUES (?,?,?,?,'active',?,?,?,?)",
      contact, first, "Player", EMAIL, JSON.stringify({ phone: PHONE, email: EMAIL, whatsapp: WHATSAPP, guardianEmail: GUARDIAN }), ADMIN, AT, AT);
  }
  // Ana: CV answers full of contact values, an approved CV with a confirmed partner copy, and a finished final video.
  await account("player-ana", "player", EMAIL);
  const base = emptyCvAnswers();
  const answers = JSON.stringify({ ...base, name: "Ana Striker", position: "ST", personal: { ...base.personal, dob: "2004-05-10", passport: "Portugal", currentClub: "Santos B" }, contact: { phone: PHONE, email: EMAIL }, references: [{ name: "Coach", role: "Coach", phone: PHONE, email: GUARDIAN }] });
  await run("INSERT INTO player_cv_answers(contact_id, answers, revision, submitted_answers, submitted_revision, portal_flow, submitted_at, updated_at) VALUES (?,?,1,?,1,1,?,?)", ANA, answers, answers, AT, AT);
  await run("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,'player-ana','Ana Striker','generated','approved',?,'Ana sentinel.player@leak.test.pdf',?,?)", ANA, CV_KEY, AT, AT);
  await run("INSERT INTO cv_partner_copies(contact_id,version,confirmation_id,stem,partner_key,sha256,confirmed_by,confirmed_at) VALUES (?,1,'conf-1',?,?,?,?,?)", ANA, `cv-redacted/${ANA}/0001-${"d".repeat(16)}`, PARTNER_KEY, SHA, ADMIN, AT);
  await files.put(PARTNER_KEY, "%PDF-1.7 partner copy", { httpMetadata: { contentType: "application/pdf" }, customMetadata: { sha256: SHA } });
  await files.put(CV_KEY, `%PDF-1.7 original ${EMAIL} ${PHONE}`, { httpMetadata: { contentType: "application/pdf" } });
  await run("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?, 'Ana', 'done', ?, ?)", ANA, AT, AT);
  await run("INSERT INTO player_video_files (id, video_id, kind, url, file_key, created_at) VALUES ('f1', 'v1', 'final', ?, ?, ?)", `/api/player/video/files/${"c".repeat(32)}.mp4`, VIDEO_KEY, AT);
  await files.put(VIDEO_KEY, new Uint8Array(1000).fill(7), { httpMetadata: { contentType: "video/mp4" } });
  // Di asked to delete their account (issue #279): never shown.
  await account("player-di", "player", "di@example.test");
  await run("INSERT INTO player_account_contacts(account_id, contact_id, created_by) VALUES ('player-di', ?, ?)", DI, ADMIN);
  await run("INSERT INTO deletion_requests(id, account_id, status, requested_at) VALUES ('del-1', 'player-di', 'open', ?)", AT);
  // A: Ana, Bo and Di. B: Cy.
  for (const contact of [ANA, BO, DI]) await setPlayerPartners(deps, ADMIN, contact, { partnerIds: [a.id] });
  await setPlayerPartners(deps, ADMIN, CY, { partnerIds: [b.id] });
  const refOf = async (contact: string) => (await database.prepare("SELECT ref FROM player_partners WHERE contact_id = ?").bind(contact).first<{ ref: string }>())!.ref;
  const env = { DB: database, PORTAL_FILES: files };
  return { ...opened, run, deps, env, a, b, refOf };
}

const user = (id: string, role = "partner", extra: Record<string, unknown> = {}) => ({ id, role, status: "active", mustChangePassword: false, ...extra });
const get = (path: string, headers: Record<string, string> = {}) => new Request(`${ORIGIN}${path}`, { headers: { "sec-fetch-site": "same-origin", ...headers } });
const audits = async (database: D1Database, action: string) => (await database.prepare("SELECT actor_user_id, affected_user_id, metadata_json FROM audit_events WHERE action = ?").bind(action).all<{ actor_user_id: string; affected_user_id: string; metadata_json: string }>()).results;

test("migration 0081 gives every existing assignment its own random ref; new assignments get one too", async () => {
  const { proxy, database } = await openPortalDb("0080_partner_countries.sql");
  try {
    await database.batch([
      database.prepare("INSERT INTO partners (id, name, created_at, created_by, updated_at, updated_by) VALUES ('p1', 'Agency', 't', 'a', 't', 'a')"),
      ...["c1", "c2", "c3"].map(contact => database.prepare("INSERT INTO player_partners(contact_id, partner_id, assigned_by, assigned_at) VALUES (?, 'p1', 'a', 't')").bind(contact)),
    ]);
    await applyMigrationFile(database, "0081_player_partner_refs.sql");
    const refs = (await database.prepare("SELECT ref FROM player_partners").all<{ ref: string }>()).results.map(row => row.ref);
    assert.equal(refs.length, 3);
    assert.ok(refs.every(ref => /^[0-9a-f]{32}$/.test(ref)), "32 lower-case hex characters");
    assert.equal(new Set(refs).size, 3, "unique");
    await assert.rejects(database.prepare("UPDATE player_partners SET ref = (SELECT ref FROM player_partners WHERE contact_id = 'c1') WHERE contact_id = 'c2'").run(), /UNIQUE/, "the unique index holds");
  } finally { await proxy.dispose(); }
});

test("a partner sees every own assignment (with CV and video states) and nothing else: no other partner's player, no player with a deletion request", async () => {
  const { proxy, env, a, b, refOf } = await world();
  try {
    const players = await listPartnerPlayers(env, a.id);
    assert.deepEqual(players.map(player => [player.name, player.cv, player.video]), [["Ana Striker", true, true], ["Bo Player", false, false]]);
    for (const player of players) assert.deepEqual(Object.keys(player).sort(), [...PARTNER_PLAYER_FIELDS].sort(), "only the allow-listed fields");
    assert.deepEqual({ ...players[0], ref: "" }, { ref: "", name: "Ana Striker", position: "Striker", age: 22, passport: "EU", level: "", cv: true, video: true });
    assert.equal(players[0]!.ref, await refOf(ANA));
    assert.deepEqual((await listPartnerPlayers(env, b.id)).map(player => player.name), ["Cy Player"]);
    assert.equal(await partnerPlayer(env, a.id, await refOf(CY)), null, "another partner's ref");
    assert.equal(await partnerPlayer(env, a.id, await refOf(DI)), null, "a player with a deletion request");
    assert.equal(await partnerPlayer(env, a.id, ANA), null, "a raw contact id");
    assert.equal(await partnerPlayer(env, a.id, "f".repeat(32)), null, "an unknown ref");
    assert.equal((await partnerPlayer(env, a.id, await refOf(ANA)))?.name, "Ana Striker");
  } finally { await proxy.dispose(); }
});

test("no planted contact value reaches the partner pages' HTML, their props or any partner API answer", async () => {
  const { proxy, env, a, refOf } = await world();
  try {
    const players = await listPartnerPlayers(env, a.id);
    const ana = (await partnerPlayer(env, a.id, await refOf(ANA)))!, bo = (await partnerPlayer(env, a.id, await refOf(BO)))!;
    const props: { name: string; players?: PartnerPlayer[]; player?: PartnerPlayer }[] = [{ name: "Scout", players }, { name: "Scout", player: ana }, { name: "Scout", player: bo }];
    assert.deepEqual(leaks(JSON.stringify(props)), [], "the props the server pages pass to the client (the RSC payload)");
    const home = renderToStaticMarkup(h(PartnerHome, { name: "Scout", players }));
    const anaPage = renderToStaticMarkup(h(PartnerPlayerView, { name: "Scout", player: ana })), boPage = renderToStaticMarkup(h(PartnerPlayerView, { name: "Scout", player: bo }));
    for (const html of [home, anaPage, boPage]) assert.deepEqual(leaks(html), []);
    assert.match(home, /Ana Striker/); assert.match(home, /CV not available/); assert.match(home, /Video not ready/);
    assert.ok(home.includes(`/partner/players/${ana.ref}`));
    assert.ok(anaPage.includes(partnerVideoPath(ana.ref)), "the video plays from the partner route");
    assert.match(boPage, /not available yet/); assert.match(boPage, /not ready yet/);

    const list = await partnerPlayersRoute(get("/api/partner/players"), env, user("partner-a"));
    assert.equal(list.status, 200);
    assert.match(list.headers.get("cache-control") ?? "", /no-store/);
    assert.deepEqual(leaks(await list.text()), []);
    for (const response of [
      await partnerCvRoute(get(partnerCvPath(ana.ref)), env, user("partner-a"), ana.ref),
      await partnerCvRoute(get(partnerCvPath(bo.ref)), env, user("partner-a"), bo.ref),
      await partnerVideoRoute(get(partnerVideoPath(bo.ref)), env, user("partner-a"), bo.ref),
      await partnerCvRoute(get("/x"), env, user("partner-a"), ANA),
    ]) {
      assert.deepEqual(leaks(`${await response.text()} ${JSON.stringify([...response.headers])}`), []);
    }
  } finally { await proxy.dispose(); }
});

test("the CV route streams only the confirmed partner copy of the partner's own player, audited once per 10 minutes; anything else is 404, 503, 401 or 403", async () => {
  const { proxy, database, env, a, refOf } = await world();
  try {
    const ana = await refOf(ANA), bo = await refOf(BO), cy = await refOf(CY);
    const cv = (ref: string, who = user("partner-a"), request = get(partnerCvPath(ref))) => partnerCvRoute(request, env, who, ref);
    const ok = await cv(ana);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("content-type"), "application/pdf");
    assert.match(ok.headers.get("cache-control") ?? "", /private, no-store/);
    assert.equal(await ok.text(), "%PDF-1.7 partner copy", "the partner copy, never the original");
    assert.equal((await cv(ana)).status, 200);
    assert.deepEqual((await audits(database, "partner.cv_opened")).map(row => [row.actor_user_id, row.affected_user_id, JSON.parse(row.metadata_json)]), [["partner-a", "partner-a", { ref: ana }]], "one row per ref within 10 minutes");
    assert.equal((await cv(bo)).status, 503, "CV not available");
    assert.equal((await cv(cy)).status, 404, "another partner's player");
    assert.equal((await cv(ANA)).status, 404, "a raw contact id");
    assert.equal((await cv("f".repeat(32))).status, 404);
    assert.equal((await cv(cy, user("partner-b"))).status, 503, "partner B reaches its own player (no CV yet)... ");
    assert.equal((await cv(ana, user("partner-b"))).status, 404, "...but not A's");
    assert.equal((await cv(ana, null)).status, 401);
    assert.equal((await cv(ana, user("partner-a", "partner", { status: "disabled" }))).status, 401);
    assert.equal((await cv(ana, user("staff-1", "staff"))).status, 403);
    assert.equal((await cv(ana, user(ADMIN, "admin"))).status, 403, "the partner routes are for partners only");
    assert.equal((await cv(ana, user("partner-a"), get(partnerCvPath(ana), { "sec-fetch-site": "cross-site" }))).status, 403);
    await updatePartner({ database, now: () => Date.parse(AT) }, ADMIN, a.id, { archived: true });
    assert.equal(await partnerFor(database, "partner-a"), null);
    assert.equal((await cv(ana)).status, 403, "an archived partner gets nothing, even with a session left");
    assert.equal((await partnerPlayersRoute(get("/api/partner/players"), env, user("partner-a"))).status, 403);
  } finally { await proxy.dispose(); }
});

test("the video route streams the newest finished final video with Range, private and no-store; no video or another partner's ref is 404", async () => {
  const { proxy, database, env, refOf } = await world();
  try {
    const ana = await refOf(ANA), video = (ref: string, headers: Record<string, string> = {}, who = user("partner-a")) => partnerVideoRoute(get(partnerVideoPath(ref), headers), env, who, ref);
    const whole = await video(ana);
    assert.equal(whole.status, 200);
    assert.equal(whole.headers.get("content-type"), "video/mp4");
    assert.equal(whole.headers.get("accept-ranges"), "bytes");
    assert.match(whole.headers.get("cache-control") ?? "", /private, no-store/);
    assert.equal((await whole.arrayBuffer()).byteLength, 1000);
    const part = await video(ana, { range: "bytes=0-99" });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-range"), "bytes 0-99/1000");
    assert.equal((await part.arrayBuffer()).byteLength, 100);
    assert.equal((await audits(database, "partner.video_opened")).length, 1, "many range requests, one audit row");
    assert.equal((await video(await refOf(BO))).status, 404, "Video not ready");
    assert.equal((await video(await refOf(CY))).status, 404);
    assert.equal((await video(ANA)).status, 404);
    assert.equal((await video(ana, {}, user("partner-b"))).status, 404);
    assert.equal((await quietly(() => video(ana, {}, null))).status, 401);
  } finally { await proxy.dispose(); }
});
