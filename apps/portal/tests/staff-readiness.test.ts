import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { EagerPlayerDetailView as PlayerDetailView } from "./player-detail-eager-parts";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import { StaffReadinessCard, StaffReadinessSummary, staffReadinessSummary } from "../src/components/staff-readiness";
import { playerWizardInput } from "../src/lib/player-wizard";
import type { PlayerDetail } from "../src/lib/player-detail";
import { readinessScore } from "../src/lib/readiness";
import type { GhlConfig } from "../src/server/ghl";
import { getOwnPlayerDetail } from "../src/server/player-detail";
import { seedContactId, seedEmail, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { canSeeReadiness, contactReadiness, submissionReadiness } from "../src/server/staff-readiness";
import type { StaffReadiness, StaffViewer } from "../src/server/staff-readiness";
import { openPortalDb } from "./portal-db";

/*
 * Issue #250: the player's Window ready score on the staff pages (admin Player Detail and /approvals/[id]). The staff number is the player's Home number for the same plan, read
 * only (no live claim is stored), for admins and the closer who onboarded the player only; an old-flow player shows nothing new. Local D1, fixed times, no network: GHL refuses.
 */
Object.assign(globalThis, { React });
const AT = "2026-11-25T10:00:00.000Z";
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const error = console.error; console.error = () => undefined; try { return await work(); } finally { console.error = error; } };
const NO_GHL = { token: "t", locationId: "l", contactType: "customer", fetchImpl: (() => { throw new Error("GHL is not called in this test"); }) as typeof fetch } as GhlConfig;

const ADMIN: StaffViewer = { id: "admin-1", role: "admin", status: "active" };
const OWNER: StaffViewer = { id: "closer-1", role: "closer", status: "active" };
const OTHER: StaffViewer = { id: "closer-2", role: "closer", status: "active" };
const STAFF: StaffViewer = { id: "staff-1", role: "staff", hubs: ["recruitment", "creatives"], status: "active" };

async function seeded(states: SeedState[]) {
  const opened = await openPortalDb(), { database } = opened;
  await run(database, seedSettingsSql(AT));
  await database.batch(["admin-1:admin", "closer-1:closer", "closer-2:closer"].map(pair => {
    const [id, role] = pair.split(":");
    return database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES (?, ?, ?, 1, ?, 'active', 0, 0)").bind(id, id, `${id}@example.test`, role);
  }));
  for (const state of states) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: AT, offerExpiresOn: "2026-11-27", closerEmail: "closer-1@example.test" }));
  return opened;
}

/** The player's own Home score: the same reads and input as /player/home (`getOwnPlayerDetail`, then `playerWizardInput`). */
async function homeScore(database: D1Database, state: SeedState) {
  const own = await getOwnPlayerDetail(NO_GHL, database, { id: `seed-pay-${state}`, email: seedEmail(state), name: "Pay" });
  assert.equal(own.status, "ready");
  return readinessScore(playerWizardInput(own.status === "ready" ? own.detail : undefined));
}

test("the staff score is the player's Home score for the same plan, at every step to 100, on both staff pages; reading it stores nothing", async () => {
  const s = await seeded(["funds_received", "proof_uploaded"]);
  try {
    const database = s.database, state = "funds_received" as const, contact = seedContactId(state), submission = seedSubmissionId(state), account = `seed-pay-${state}`;
    const check = async (expected: number) => {
      const home = await homeScore(database, state), byApproval = await submissionReadiness(database, ADMIN, submission), byContact = await contactReadiness(database, ADMIN, contact, false);
      assert.equal(home?.score, expected);
      assert.deepEqual(byApproval?.readiness, home, "/approvals/[id]: the same score and rows");
      assert.deepEqual(byContact?.readiness, home, "Player Detail: the same score and rows");
      return byApproval!;
    };
    const first = await check(40);
    assert.deepEqual(first.readiness.rows.map(row => [row.id, row.state]), [["payment", "done"], ["details", "todo"], ["cv", "todo"], ["video", "todo"]]);
    assert.equal(first.onboardBy, "Fri 27 Nov", "the onboard-by date from readinessPlan");
    assert.equal(first.liveAt, null);
    await database.prepare("INSERT INTO player_tasks(submission_id, account_id, task, completed_at) VALUES (?, ?, 'confirm_details', ?)").bind(submission, account, AT).run();
    await check(60);
    await database.prepare("INSERT INTO player_cvs(contact_id, player_account_id, player_name, source, status, created_at, updated_at) VALUES (?, ?, 'Pay', 'own', 'for_review', ?, ?)").bind(contact, account, AT, AT).run();
    assert.equal((await check(60)).readiness.rows.find(row => row.id === "cv")?.state, "team", "a CV with the team");
    await database.prepare("UPDATE player_cvs SET status = 'approved', approved_at = ? WHERE contact_id = ?").bind(AT, contact).run();
    await check(80);
    await database.prepare("INSERT INTO player_videos(id, ghl_contact_id, player_name, status, created_at, updated_at) VALUES ('v1', ?, 'Pay', 'done', ?, ?)").bind(contact, AT, AT).run();
    const full = await check(100);
    // Read only: the staff view at 100 neither stores the live time nor claims the player's "You are live" screen.
    const extras = await database.prepare("SELECT profile_live_at, live_seen_at FROM payment_plan_extras WHERE submission_id = ?").bind(submission).first<{ profile_live_at: string | null; live_seen_at: string | null }>();
    assert.equal(extras?.profile_live_at ?? null, null);
    assert.equal(extras?.live_seen_at ?? null, null);
    assert.equal(full.liveAt, null);
    await database.prepare("INSERT INTO payment_plan_extras(submission_id, profile_live_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET profile_live_at = excluded.profile_live_at").bind(submission, AT).run();
    assert.equal((await submissionReadiness(database, ADMIN, submission))?.liveAt, AT, "the live time once set");
    // A payment still being checked: the 40 is with the team, on the player's Home and for staff.
    const proof = await homeScore(database, "proof_uploaded");
    assert.equal(proof?.score, 0);
    assert.deepEqual((await submissionReadiness(database, ADMIN, seedSubmissionId("proof_uploaded")))?.readiness, proof);
  } finally { await s.proxy.dispose(); }
});

test("access: admins and the closer who onboarded the player see it; another closer, staff, an inactive admin or one on the default password do not", async () => {
  const s = await seeded(["funds_received"]);
  try {
    const database = s.database, submission = seedSubmissionId("funds_received"), contact = seedContactId("funds_received");
    for (const [user, seen] of [[ADMIN, true], [OWNER, true], [OTHER, false], [STAFF, false], [{ ...ADMIN, status: "disabled" }, false], [{ ...ADMIN, mustChangePassword: true }, false], [null, false]] as const) {
      assert.equal(!!(await submissionReadiness(database, user, submission)), seen, `approvals: ${JSON.stringify(user)}`);
      assert.equal(!!(await contactReadiness(database, user, contact, false)), seen, `player detail read: ${JSON.stringify(user)}`);
    }
    assert.equal(canSeeReadiness(OWNER, null), false, "a registration with no closer is the admins' only");
    // Player Detail shows the card on the full page only (admins): staff with players.detail and a closer get no slot even when handed a reading.
    const view = (await submissionReadiness(database, ADMIN, submission))!;
    const data = { contactId: contact, playerName: "Pay", today: "2026-11-25", stage: null, market: null, requests: null, shortlist: null, checkins: null, windows: [], managed: null, readiness: view, zone: "UTC" };
    assert.equal((playerAdminSlots({ user: ADMIN, ...data }).slots.readiness as ReactElement).type, StaffReadinessSummary);
    assert.equal(playerAdminSlots({ user: ADMIN, ...data }).summaries.readiness, "40 of 100");
    assert.equal(playerAdminSlots({ user: STAFF, ...data }).slots.readiness, undefined);
    assert.equal(playerAdminSlots({ user: OWNER, ...data }).slots.readiness, undefined);
  } finally { await s.proxy.dispose(); }
});

test("an old-flow player, a registration that is not the player's newest and an unknown id show nothing new", async () => {
  const s = await seeded(["funds_received"]);
  try {
    const database = s.database;
    await database.batch([
      database.prepare("INSERT INTO account (id, name, email, emailVerified, role, status, password_reset_required, must_change_password) VALUES ('old-1', 'Old Flow', 'old@example.test', 1, 'player', 'active', 0, 0)"),
      database.prepare(`INSERT INTO onboarding_submissions (id, created_at, submitted_at, updated_at, player_email, answers_json, files_json, status, version, submitted_by_email, submitted_by_user_id, player_account_id, ghl_contact_id, flow_version)
        VALUES ('old-sub', ?, ?, ?, 'old@example.test', '{}', '[]', 'approved', 1, 'seed', 'closer-1', 'old-1', 'skipped-old-1', 1)`).bind(AT, AT, AT),
    ]);
    assert.equal(await submissionReadiness(database, ADMIN, "old-sub"), null);
    assert.equal(await contactReadiness(database, ADMIN, "skipped-old-1", false), null);
    // The player's newest registration is the one scored; an older one shows nothing.
    await database.prepare("UPDATE onboarding_submissions SET submitted_at = '2026-01-01T00:00:00.000Z', player_account_id = 'seed-pay-funds_received' WHERE id = 'old-sub'").run();
    assert.ok(await submissionReadiness(database, ADMIN, seedSubmissionId("funds_received")));
    await database.prepare("UPDATE onboarding_submissions SET submitted_at = '2027-01-01T00:00:00.000Z' WHERE id = 'old-sub'").run();
    assert.equal(await quietly(() => submissionReadiness(database, ADMIN, seedSubmissionId("funds_received"))), null, "an older registration of the player");
    assert.equal(await submissionReadiness(database, ADMIN, "nope"), null);
    assert.equal(await contactReadiness(database, ADMIN, "skipped-nobody", false), null);
  } finally { await s.proxy.dispose(); }
});

const VIEW: StaffReadiness = {
  readiness: { score: 60, rows: [
    { id: "payment", title: "Agreement and payment", points: 40, state: "done", step: "onboarding" },
    { id: "details", title: "Player details", points: 20, state: "done", step: "details" },
    { id: "cv", title: "Your CV", points: 20, state: "team", step: "cv" },
    { id: "video", title: "Highlights video", points: 20, state: "todo", step: "video" },
  ] },
  onboardBy: "Fri 27 Nov", liveAt: null,
};

test("the staff markup: score ring, the four rows in the team's words with their state, onboard-by, and the live time once set", () => {
  const html = renderToStaticMarkup(createElement(StaffReadinessCard, { view: VIEW, zone: "UTC" }));
  assert.match(html, /class="ds-review-block__title">Window readiness<\/h2><span class="fxp-status fxp-status--neutral">60 of 100<\/span>/);
  assert.match(html, /aria-label="Window ready, 60 of 100"/);
  assert.deepEqual([...html.matchAll(/ds-readiness-summary__label">([^<]+)</g)].map(match => match[1]), ["Agreement and payment", "Player details", "CV", "Highlights video"]);
  assert.deepEqual([...html.matchAll(/fxp-status--\w+">(Done|With the team|To do)</g)].map(match => match[1]), ["Done", "Done", "With the team", "To do"]);
  assert.match(html, /<dt>Onboard by<\/dt><dd>Fri 27 Nov<\/dd>/);
  assert.doesNotMatch(html, /Live since/);
  const live = { ...VIEW, readiness: { ...VIEW.readiness, score: 100 }, liveAt: "2026-12-02T14:05:00.000Z" };
  assert.equal(staffReadinessSummary(live), "Live");
  assert.match(renderToStaticMarkup(createElement(StaffReadinessCard, { view: live, zone: "UTC" })), /<dt>Live since<\/dt><dd><time dateTime="2026-12-02T14:05:00.000Z">02\/12\/2026 14:05<\/time><\/dd>/);
});

const DETAIL: PlayerDetail = {
  player: { id: "c1", name: "James T.", window: "Single", passportRegion: "", passportCountry: [], positions: [], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", age: null, preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: null, email: "", phone: "", programStatus: "", list: "active" },
  submission: null, closer: null, payment: null, pause: null, guardian: null, cv: null, activity: [],
  nextAction: { kind: "none", title: "No pending action", description: "Nothing needs your attention for this player." },
};

test("Player Detail: the Window readiness card sits under Profile & Status on the Overview, open at first, only when the server built its slot", () => {
  const titles = (markup: string) => [...markup.matchAll(/<span class="ds-section-card__title">([^<]+)<\/span>/g)].map(match => match[1].replace(/&amp;/g, "&"));
  const render = (slots: object, summaries: object = {}) => renderToStaticMarkup(createElement(PlayerDetailView, { detail: DETAIL, now: Date.parse(AT), tab: "overview", onTabChange: () => undefined, slots, summaries }));
  const withCard = render({ readiness: createElement(StaffReadinessSummary, { view: VIEW, zone: "UTC" }) }, { readiness: "60 of 100" });
  assert.deepEqual(titles(withCard), ["Profile & Status", "Window readiness", "Market & Opportunities", "Management & Operations", "Recent Activity"]);
  assert.match(withCard, /<span class="ds-section-card__title">Window readiness<\/span><span class="ds-section-card__summary">60 of 100<\/span>/);
  assert.match(withCard, /aria-label="Window ready, 60 of 100"/, "open at first: the body is in the markup");
  assert.deepEqual(titles(render({})), ["Profile & Status", "Market & Opportunities", "Management & Operations", "Recent Activity"], "old flow or no access: no card");
});

test("the staff reader never writes and never calls the live claim; the pages pass it only to the viewers the review already allows", () => {
  const reader = readFileSync("src/server/staff-readiness.ts", "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(reader, /claimLive|claimYoureIn|\b(INSERT|UPDATE|DELETE)\b|\.run\(|\.batch\(/);
  const approvals = readFileSync("src/app/(app)/approvals/[id]/page.tsx", "utf8");
  assert.match(approvals, /const readiness = review \? await submissionReadiness\(database, user, id\) : null;/);
  assert.match(approvals, /readiness=\{readiness \? <StaffReadinessCard view=\{readiness\} zone=\{zone\} \/> : undefined\}/);
  const page = readFileSync("src/app/(app)/players/[id]/page.tsx", "utf8");
  assert.match(page, /const readiness = full \? await contactReadiness\(await db\(\), user, contactId, !!detail\.player\.videoUrl\) : null;/);
});
