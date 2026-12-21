import assert from "node:assert/strict";
import test from "node:test";
import { loadPlan, offerExpired, planReview } from "../src/server/payment-flow";
import type { FlowDeps, PlanReview } from "../src/server/payment-flow";
import { loginAction } from "../src/server/login-link-route";
import { clearGoalsReview } from "../src/server/goals-review";
import { packResendRoute } from "../src/server/welcome-pack-route";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedWelcomePack } from "./welcome-pack-fixtures";

/*
 * Issue #671: one `offerExpired`, in the business time zone (BUSINESS_TIME_ZONE, here Asia/Manila, UTC+8), and every route that answers with a review agrees with it and with the page.
 * A date-only offer ends at midnight business time: at 23:30 on its date it is open, at 00:30 the next day it has expired (while it is still the same day in UTC).
 */
const ORIGIN = "https://portal.test", ZONE = "Asia/Manila", REAL_NOW = Math.floor(Date.now() / 3_600_000) * 3_600_000;
// The login link follows the real clock (Better Auth), so the offer's date is 12 days from today and the test clock is set around its end.
const EXPIRES_ON = new Date(REAL_NOW + 12 * 86_400_000).toISOString().slice(0, 10);
const AT_2330 = Date.parse(`${EXPIRES_ON}T15:30:00Z`), AT_0030 = Date.parse(`${EXPIRES_ON}T16:30:00Z`);
const AWAITING = seedSubmissionId("awaiting_payment"), PAID = seedSubmissionId("funds_received");
const APPROVER = { id: "jaden", role: "admin", status: "active" };
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
const quietly = async <T>(work: () => Promise<T>) => { const log = console.log, error = console.error, warn = console.warn; console.log = console.error = console.warn = () => undefined; try { return await work(); } finally { console.log = log; console.error = error; console.warn = warn; } };

async function setup(nowMs: number) {
  const opened = await openPortalDb(), { database } = opened, at = new Date(REAL_NOW).toISOString();
  await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
  for (const state of ["awaiting_payment", "funds_received"] as const) await run(database, seedPlayerSql(state, { passwordHash: "hash", now: at, offerExpiresOn: EXPIRES_ON }));
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer,is_funds_approver) VALUES ('jaden','Jaden','jaden@example.test','admin','active',1,1,1)"),
    database.prepare("UPDATE account SET status = 'invited' WHERE id = 'seed-pay-awaiting_payment'"),
    database.prepare("INSERT INTO player_goals(submission_id, move_key, purposes_json, regions_json, struggles_json, needs_review, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?)").bind(AWAITING, "abroad", "[]", "[]", "[]", at, at),
  ]);
  await seedWelcomePack(database, opened.files!);
  const flow: FlowDeps = { database, files: opened.files, mailer: async () => undefined, environment: "production", testRecipients: [], baseUrl: ORIGIN, zone: ZONE, now: () => nowMs, flowEnabled: async () => true };
  return { ...opened, flow };
}
const post = (path: string, body: unknown) => new Request(`${ORIGIN}/api/approvals/${path}`, { method: "POST", headers: { origin: ORIGIN, host: "portal.test", "content-type": "application/json" }, body: JSON.stringify(body) });
async function reviewOf(answer: Response): Promise<PlanReview> {
  const data = await answer.json() as { review?: PlanReview; error?: string };
  assert.ok(data.review, `the route answered a review (${answer.status} ${data.error ?? ""})`);
  return data.review;
}

test("issue #671: offerExpired ends a date-only offer at midnight in the business time zone; a timed offer at its exact deadline", () => {
  const plan = { status: "awaiting_payment", funds_received_at: null, offer_expires_on: "2026-11-30", offer_deadline_at: null };
  const at = (iso: string) => ({ zone: ZONE, nowMs: Date.parse(iso) });
  assert.equal(offerExpired(plan, at("2026-11-30T15:30:00Z")), false, "23:30 in Manila");
  assert.equal(offerExpired(plan, at("2026-11-30T15:59:00Z")), false, "23:59 in Manila");
  assert.equal(offerExpired(plan, at("2026-11-30T16:00:00Z")), true, "midnight in Manila");
  assert.equal(offerExpired(plan, at("2026-11-30T16:30:00Z")), true, "00:30 the next day in Manila, still November 30 in UTC");
  assert.equal(offerExpired({ ...plan, offer_deadline_at: "2026-11-30T23:00:00.000Z" }, at("2026-11-30T16:30:00Z")), false, "a timed offer ends at its own deadline");
  assert.equal(offerExpired({ ...plan, status: "funds_received", funds_received_at: "2026-11-20T00:00:00Z" }, at("2026-12-05T00:00:00Z")), false, "a paid offer never reads as expired");
});

for (const [time, nowMs, expired] of [["23:30", AT_2330, false], ["00:30", AT_0030, true]] as const) {
  test(`issue #671: at ${time} business time, the login link, goals review and Welcome Pack routes answer the same offerExpired as offerExpired and the page`, async () => {
    const { proxy, database, flow } = await setup(nowMs);
    try {
      const clock = { zone: ZONE, nowMs };
      const page = async (id: string) => (await planReview(database, id, { id: APPROVER.id, reviewer: true, approver: true, admin: true, welcomePack: true }, clock))!;
      const answers: [string, string, PlanReview][] = [
        ["login link", AWAITING, await reviewOf(await quietly(() => loginAction(post(`${AWAITING}/login`, { action: "resend_player" }), flow, APPROVER, AWAITING)))],
        ["goals review", AWAITING, await reviewOf(await quietly(() => clearGoalsReview(post(`${AWAITING}/goals-review`, {}), flow, APPROVER, AWAITING)))],
        ["Welcome Pack", PAID, await reviewOf(await quietly(() => packResendRoute(post(`${PAID}/welcome-pack/resend`, { recipient: "player" }), flow, APPROVER, PAID)))],
      ];
      for (const [route, id, review] of answers) {
        const plan = (await loadPlan(database, id))!;
        assert.equal(review.offerExpired, id === AWAITING ? expired : false, `${route}: ${id === AWAITING && expired ? "expired" : "open"} at ${time}`);
        assert.equal(review.offerExpired, (await page(id)).offerExpired, `${route}: the same answer as the page`);
        assert.equal(review.offerExpired, offerExpired(plan, clock), `${route}: the same answer as offerExpired`);
        assert.equal(review.approver, true, `${route}: the approver flag`);
      }
    } finally { await proxy.dispose(); }
  });
}
