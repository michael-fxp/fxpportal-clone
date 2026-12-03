import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { CV_NOT_APPROVED, cardPhotoPath, cardVideoPath, clubCardData, contactViaFxp, cvDownload, heightLabel, shareCardPath, shareCardUrl } from "../src/lib/club-card";
import type { CardPlan } from "../src/lib/club-card";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import type { CvAnswers } from "../src/lib/cv-answers";
import { regionOf } from "../src/lib/regions";
import { HIGHLIGHT_WAITING, PlayerClubCard, metaFacts } from "../src/components/player-club-card";
import { clubCard, publicCardPhotoKey, publicCardVideoKey, publicClubCard } from "../src/server/player-card";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

// The design-system sources compiled by tsx use the classic JSX runtime and look up a global React.
Object.assign(globalThis, { React });

/*
 * Issue #232: "How clubs see you". The card data, the markup of the player's card and of the public share page, and the public page's access rules.
 * Every fixture carries the player's own email, phone, WhatsApp, a reference and a guardian-like value, and the checks assert none of them reaches the output.
 */
const PHONE = "+44 7911 123456", EMAIL = "secret.player@example.test", REF_EMAIL = "coach.ref@example.test", REF_PHONE = "+1 555 0100";
const PHOTO = `${"a".repeat(32)}.jpg`;
function answers(overrides: Partial<CvAnswers> = {}): CvAnswers {
  const base = emptyCvAnswers();
  return {
    ...base, name: "Ana Striker", position: "ST",
    personal: { ...base.personal, dob: "2004-05-10", passport: "Brazil, Portugal", currentClub: "Santos B", height: "183", foot: "Left" },
    contact: { phone: PHONE, email: EMAIL },
    references: [{ name: "Coach Ref", role: "Coach", phone: REF_PHONE, email: REF_EMAIL }],
    photoFileId: PHOTO,
    ...overrides,
  };
}
const plan = (overrides: Partial<CardPlan> = {}): CardPlan => ({
  playing_level: "semi pro", target_country: "SE", profile_json: JSON.stringify({ nationality: "Brazilian", passports: "Brazil, Portugal" }),
  regions_json: JSON.stringify(["scandinavia", "uk_ireland"]), window1_level: "Low pro", ...overrides,
});
const TODAY = "2026-11-25";
const leaks = (text: string) => [PHONE, EMAIL, REF_EMAIL, REF_PHONE, "7911", "secret.player", "Coach Ref"].filter(value => text.includes(value));

test("issue #232: the card picks the football facts from the CV answers and the plan, and nothing from the contact block or references", () => {
  const card = clubCardData({ contactId: "c1", audience: "player", today: TODAY, answers: answers(), plan: plan(), mapping: regionOf, videoUrl: "/api/player/video/files/" + "b".repeat(32) + ".mp4" });
  assert.equal(card.name, "Ana Striker");
  assert.deepEqual(card.position, { code: "ST", name: "Striker" });
  assert.equal(card.age, 22);
  assert.equal(card.height, "183 cm");
  assert.equal(card.foot, "Left");
  assert.deepEqual(card.nationality, { name: "Brazil", code: "br" });
  assert.equal(card.photoUrl, `/api/player/cv/photo/${PHOTO}`, "the player's own card uses their own photo route");
  assert.deepEqual(card.now, { club: "Santos B", level: "Semi pro" });
  assert.deepEqual(card.target, { level: "Low pro", regions: ["Scandinavia", "UK and Ireland"] });
  assert.equal(card.passport.region, "EU");
  assert.deepEqual(card.passport.countries.map(country => country.code), ["br", "pt"]);
  assert.deepEqual(card.video, { kind: "file", src: "/api/player/video/files/" + "b".repeat(32) + ".mp4" });
  assert.deepEqual(leaks(JSON.stringify(card)), []);
});

test("issue #232: the public card uses the share page's own photo and video routes; an outside video link opens as a link", () => {
  const card = clubCardData({ contactId: "c 1", audience: "public", today: TODAY, answers: answers(), plan: plan(), videoUrl: "/api/player/video/files/" + "b".repeat(32) + ".mp4" });
  assert.equal(card.photoUrl, cardPhotoPath("c 1"));
  assert.equal(card.photoUrl, "/card/c%201/photo");
  assert.deepEqual(card.video, { kind: "file", src: cardVideoPath("c 1") });
  const linked = clubCardData({ contactId: "c1", audience: "public", today: TODAY, videoUrl: "https://youtu.be/abc" });
  assert.deepEqual(linked.video, { kind: "link", href: "https://youtu.be/abc" });
  assert.equal(clubCardData({ contactId: "c1", audience: "public", today: TODAY, videoUrl: "javascript:alert(1)" }).video, null, "only http(s) links");
});

test("issue #232: missing values fall back quietly; the target shows the target country's region when no regions are saved", () => {
  const empty = clubCardData({ contactId: "c1", audience: "player", today: TODAY });
  assert.deepEqual({ name: empty.name, position: empty.position, age: empty.age, height: empty.height, foot: empty.foot, nationality: empty.nationality, photo: empty.photoUrl, video: empty.video },
    { name: "", position: null, age: null, height: "", foot: "", nationality: null, photo: null, video: null });
  assert.deepEqual(empty.now, { club: "", level: "" });
  assert.deepEqual(empty.target, { level: "", regions: [] });
  assert.deepEqual(empty.passport, { region: "", countries: [] });
  const older = clubCardData({ contactId: "c1", audience: "player", today: TODAY, plan: plan({ regions_json: null, target_country: "de", window1_level: "not a tier" }), mapping: regionOf });
  assert.deepEqual(older.target, { level: "", regions: ["Central Europe"] });
  // The GHL profile and the CV record's name fill what the answers do not have.
  const profiled = clubCardData({ contactId: "c1", audience: "player", today: TODAY, profile: { name: "Ghl Name", positions: ["CM"], age: 19, passportCountry: ["Nigeria"] }, cvName: "Cv Name" });
  assert.equal(profiled.name, "Ghl Name");
  assert.deepEqual(profiled.position, { code: "CM", name: "Central Midfielder" });
  assert.equal(profiled.age, 19);
  assert.equal(profiled.passport.region, "Non-EU");
  assert.equal(clubCardData({ contactId: "c1", audience: "public", today: TODAY, cvName: "Cv Name" }).name, "Cv Name");
  assert.equal(heightLabel("1.83 m"), "1.83 m");
});

test("issue #232: Download CV is ready only for an approved CV, disabled with the reason before, and hidden with no CV", () => {
  assert.deepEqual(cvDownload(null), { state: "hidden" });
  assert.deepEqual(cvDownload({ status: "for_review" }), { state: "disabled", reason: CV_NOT_APPROVED });
  assert.deepEqual(cvDownload({ status: "ready_for_player" }), { state: "disabled", reason: "Your CV is not approved yet" });
  assert.deepEqual(cvDownload({ status: "approved" }), { state: "ready", href: "/api/player/cv/file?download=1" });
});

test("issue #232: the share link is /card/<contactId>; Contact via FXP goes to FXP's WhatsApp, else FXP's email, else nowhere (the club-facing card); issue #364: the player's own card goes to Messages", () => {
  assert.equal(shareCardPath("abc_123"), "/card/abc_123");
  assert.equal(shareCardUrl("https://portal.example.test/", "abc"), "https://portal.example.test/card/abc");
  const whatsapp = contactViaFxp({ whatsapp: "+44 7700 900000", contact: "help@fxp.example.test", audience: "public", playerName: "Ana Striker", cardUrl: "https://portal.example.test/card/abc" });
  assert.ok(whatsapp?.startsWith("https://wa.me/447700900000?text="));
  assert.match(decodeURIComponent(whatsapp!), /Ana Striker.*https:\/\/portal\.example\.test\/card\/abc/);
  const mail = contactViaFxp({ whatsapp: "not a number", contact: "Email help@fxp.example.test or call", audience: "public", playerName: "Ana", cardUrl: "/card/abc" });
  assert.ok(mail?.startsWith("mailto:help@fxp.example.test?subject="));
  assert.equal(contactViaFxp({ whatsapp: undefined, contact: "Call us", audience: "public", playerName: "Ana", cardUrl: "/card/abc" }), null);
  for (const contact of ["help@fxp.example.test", undefined]) {
    const own = contactViaFxp({ whatsapp: "+44 7700 900000", contact, audience: "player", playerName: "Ana Striker", cardUrl: "/card/abc" });
    assert.equal(own, "/player/messages", "the player's own card: portal Messages, never WhatsApp, no Hi FXP Support text");
  }
});

const SUPPORT = "https://wa.me/447700900000?text=hi", MESSAGES = "/player/messages";
test("issue #232: the player's card shows the facts, tiles, highlights and the three actions, with no player contact details", () => {
  const card = clubCardData({ contactId: "c1", audience: "player", today: TODAY, answers: answers(), plan: plan(), mapping: regionOf });
  const html = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: MESSAGES, download: cvDownload({ status: "approved" }), shareUrl: shareCardPath("c1") }));
  for (const text of ["How clubs see you", "Ana Striker", "Striker", "22", "183 cm", "Left", "Brazil", "Santos B", "Semi pro", "Low pro", "Scandinavia, UK and Ireland", "EU", "Contact via FXP", "Download CV", "Share card", HIGHLIGHT_WAITING])
    assert.ok(html.includes(text), `shows ${text}`);
  assert.ok(html.includes(`href="${MESSAGES}"`));
  assert.ok(html.includes('href="/api/player/cv/file?download=1"'));
  assert.deepEqual(leaks(html), []);
  assert.ok(!/mailto:|tel:/.test(html), "no mail or phone link of the player");
});

test("issue #232: an unapproved CV disables Download CV with the reason; missing values read Not recorded; no support number hides Contact via FXP", () => {
  const card = clubCardData({ contactId: "c1", audience: "player", today: TODAY });
  const html = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: null, download: cvDownload({ status: "for_review" }), shareUrl: "/card/c1" }));
  assert.match(html, /<button[^>]*disabled=""[^>]*>.*Download CV<\/button>/);
  assert.ok(html.includes(CV_NOT_APPROVED));
  // Issue #309: the player's trading card has one meta line of the facts that have a value (mockup frame 11), so a missing fact is left out there; each tile still reads Not recorded.
  assert.ok((html.match(/Not recorded/g) ?? []).length >= 3, "each missing tile");
  assert.ok(!html.includes("ds-trading-card__meta"), "no facts: no meta line");
  const shield = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "public", contactHref: null }));
  assert.ok((shield.match(/Not recorded/g) ?? []).length >= 8, "the public shield card: each missing fact and tile");
  assert.ok(!html.includes("Contact via FXP"));
  const none = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: null, download: cvDownload(null), shareUrl: "/card/c1" }));
  assert.ok(!none.includes("Download CV"), "no CV record: no Download CV");
});

test("issue #232: Share card follows Download CV: hidden with no CV record, disabled with the reason until approved, enabled when approved", () => {
  const card = clubCardData({ contactId: "c1", audience: "player", today: TODAY });
  const render = (cv: { status: string } | null) => renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: null, download: cvDownload(cv), shareUrl: shareCardPath("c1") }));
  const none = render(null);
  assert.ok(!none.includes("Share card"), "no CV record: no Share card");
  for (const status of ["for_review", "ready_for_player"]) {
    const waiting = render({ status });
    assert.match(waiting, /<button[^>]*disabled=""[^>]*aria-describedby="club-card-share-reason"[^>]*>.*?Share card<\/button>/, `${status}: Share card disabled`);
    assert.match(waiting, new RegExp(`<p id="club-card-share-reason" class="ds-club-card__reason">${CV_NOT_APPROVED}</p>`), `${status}: the reason under Share card`);
  }
  const approved = render({ status: "approved" });
  assert.match(approved, /<button type="button" class="[^"]*">(?:(?!<\/button>).)*Share card<\/button>/, "approved: Share card shown");
  assert.doesNotMatch(approved, /<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Share card<\/button>/, "approved: Share card enabled");
  assert.ok(!approved.includes("club-card-share-reason") && !approved.includes(CV_NOT_APPROVED));
});

test("issue #232: the public card has no Download CV, no Share card and no player contact details", () => {
  const card = clubCardData({ contactId: "c1", audience: "public", today: TODAY, answers: answers(), plan: plan(), videoUrl: "https://youtu.be/abc" });
  const html = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "public", contactHref: SUPPORT }));
  assert.ok(html.includes("Ana Striker") && html.includes("Contact via FXP") && html.includes("Watch highlights"));
  assert.ok(!html.includes("Download CV") && !html.includes("Share card") && !html.includes("/api/player/"));
  assert.ok(html.includes('src="/card/c1/photo"'));
  assert.deepEqual(leaks(html), []);
});

test("issue #232: the public card exists only for a contact with an approved CV; the photo and video routes follow the same rule", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await seedTestPriceList(database);
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    const state = "funds_received" as const, at = "2026-11-18T02:00:00Z";
    await run(seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(seedPlayerSql(state, { passwordHash: "hash", now: at, offerExpiresOn: "2026-11-27" }));
    const submission = seedSubmissionId(state), contactId = seedContactId(state), accountId = `seed-pay-${state}`;
    await database.prepare("UPDATE payment_plans SET playing_level = 'Semi pro', target_country = 'SE', profile_json = ? WHERE submission_id = ?").bind(JSON.stringify({ nationality: "Brazilian", passports: "Brazil" }), submission).run();
    await database.prepare("INSERT OR REPLACE INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?)")
      .bind(submission, "abroad", "[]", JSON.stringify(["asia"]), "[]", at, at).run();
    await database.prepare(`INSERT OR REPLACE INTO plan_pathway(submission_id, commitment, proven_spender, window1, window1_level, window1_why, window2_months, window2_level, window2_why, letter_version, one_window_minor, two_window_minor, created_at, updated_at)
      VALUES (?, 'undecided', 0, '2027-01', 'Low pro', 'w', 6, 'Mid pro', 'w', 'full', 100, 200, ?, ?)`).bind(submission, at, at).run();
    const stored = JSON.stringify(answers());
    await database.prepare("INSERT INTO player_cv_answers(contact_id, answers, revision, submitted_answers, submitted_revision, portal_flow, submitted_at, updated_at) VALUES (?,?,1,?,1,1,?,?)").bind(contactId, stored, stored, at, at).run();
    const cv = (status: string) => database.prepare("INSERT OR REPLACE INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(contactId, accountId, "Ana From Cv", "generated", status, `cvs/${contactId}/x.pdf`, "cv.pdf", at, at).run();
    const video = `/api/player/video/files/${"c".repeat(32)}.mp4`;
    await database.prepare("INSERT INTO player_videos (id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?, 'Ana', 'done', ?, ?)").bind(contactId, at, at).run();
    await database.prepare("INSERT INTO player_video_files (id, video_id, kind, url, file_key, created_at) VALUES ('f1', 'v1', 'final', ?, ?, ?)").bind(video, `videos/${contactId}/edits/${"c".repeat(32)}.mp4`, at).run();

    assert.equal(await publicClubCard(database, "../etc"), undefined, "not a contact id");
    assert.equal(await publicClubCard(database, "unknown-contact"), undefined, "unknown id");
    assert.equal(await publicClubCard(database, contactId), undefined, "no CV yet");
    await cv("for_review");
    assert.equal(await publicClubCard(database, contactId), undefined, "a CV that is not approved");
    assert.equal(await publicCardPhotoKey(database, contactId), undefined);
    assert.equal(await publicCardVideoKey(database, contactId), undefined);
    await cv("approved");
    const card = await publicClubCard(database, contactId);
    assert.ok(card);
    assert.equal(card.name, "Ana Striker");
    assert.deepEqual(card.target, { level: "Low pro", regions: ["Asia"] });
    assert.deepEqual(card.now, { club: "Santos B", level: "Semi pro" });
    assert.deepEqual(card.video, { kind: "file", src: cardVideoPath(contactId) });
    assert.deepEqual(leaks(JSON.stringify(card)), []);
    assert.equal(await publicCardPhotoKey(database, contactId), `cvs/${contactId}/answers-photo-${PHOTO}`);
    assert.equal(await publicCardVideoKey(database, contactId), `videos/${contactId}/edits/${"c".repeat(32)}.mp4`);
    assert.equal(await publicCardVideoKey(database, "unknown-contact"), undefined);

    // The player's own card reads their own registration only: another account's id finds no plan.
    const own = await clubCard(database, { contactId, audience: "player", accountId, now: Date.parse(`${TODAY}T10:00:00Z`) });
    assert.equal(own.target.level, "Low pro");
    const other = await clubCard(database, { contactId, audience: "player", accountId: "someone-else" });
    assert.deepEqual(other.target, { level: "", regions: [] });
  } finally { await proxy.dispose(); }
});

test("issue #309: the player's Profile is the mockup's trading card (tag, name, meta line, three tiles); Contact via FXP sits in the highlights line; the public card keeps the shield", () => {
  const card = clubCardData({ contactId: "c1", audience: "player", today: TODAY, answers: answers(), plan: plan(), mapping: regionOf });
  const html = renderToStaticMarkup(h(PlayerClubCard, { card, audience: "player", contactHref: MESSAGES, download: cvDownload({ status: "approved" }), shareUrl: shareCardPath("c1"), avatarSeed: "acc1" }));
  assert.match(html, /<section class="ds-club-card ds-club-card--trading" aria-label="How clubs see you">/);
  assert.ok(!html.includes("ds-shield-card"), "no shield on the player's own card");
  assert.match(html, /<span class="ds-trading-card__position" role="img" aria-label="Position: Striker" title="Striker">ST<\/span>/);
  assert.match(html, /<h1 class="ds-trading-card__name ds-display">Ana Striker<\/h1>/);
  assert.match(html, /<dl class="ds-trading-card__meta"><div><dt class="sr-only">Age<\/dt><dd>22<\/dd><\/div><div><dt class="sr-only">Height<\/dt><dd>183 cm<\/dd><\/div><div><dt class="sr-only">Preferred foot<\/dt><dd>Left foot<\/dd><\/div><div><dt class="sr-only">Nationality<\/dt><dd>Brazil<\/dd><\/div><\/dl>/);
  assert.match(html, /<li class="ds-club-tile" data-highlight="">[\s\S]*?Target/, "Target highlighted");
  assert.match(html, /Highlights<span class="ds-club-highlight__aside"><a class="club-card__contact" href="\/player\/messages"><svg[\s\S]*?<\/svg>Contact via FXP<\/a><\/span><\/h3>/);
  const actions = /<div class="ds-club-card__actions">([\s\S]*)<\/div><\/section>$/.exec(html)?.[1] ?? "";
  assert.ok(!actions.includes("Contact via FXP"), "two actions: Download CV and Share card");
  assert.equal((actions.match(/class="btn btn-primary/g) ?? []).length, 1, "Download CV is the one primary");
  assert.match(actions, /Download CV[\s\S]*Share card/);
  assert.ok(!html.includes("ds-avatar"), "the photo or the silhouette, not the drawn avatar");
  const pub = renderToStaticMarkup(h(PlayerClubCard, { card: clubCardData({ contactId: "c1", audience: "public", today: TODAY, answers: answers(), plan: plan() }), audience: "public", contactHref: SUPPORT }));
  assert.match(pub, /<section class="ds-club-card" aria-label="Player card"><p class="ds-club-card__eyebrow">Player card<\/p><div class="ds-club-card__hero">/, "the public /card page is unchanged: the shield");
  assert.match(pub, /<div class="ds-club-card__actions"><a class="btn btn-primary[^"]*" href="https:\/\/wa\.me/, "the public Contact via FXP stays the primary button");
});

test("issue #309: the meta line's foot reads as in the mockup", () => {
  const base = clubCardData({ contactId: "c1", audience: "player", today: TODAY });
  const foot = (value: string) => metaFacts({ ...base, foot: value }).find(fact => fact.label === "Preferred foot")?.value;
  assert.equal(foot("Right"), "Right foot");
  assert.equal(foot("Both"), "Both feet");
  assert.equal(foot("Left footed"), "Left footed");
  assert.equal(foot(""), "");
  assert.deepEqual(metaFacts(base).map(fact => fact.label), ["Age", "Height", "Preferred foot", "Nationality"]);
});
