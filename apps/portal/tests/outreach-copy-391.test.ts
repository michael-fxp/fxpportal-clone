import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SPLIT_NOTE } from "../src/lib/letter-header";
import { CV_APPROVED_CLUBS_LINE_UNPAID } from "../src/lib/cv-mail";
import { VIDEO_READY_CLUBS_LINE_UNPAID } from "../src/lib/video-mail";
import { PLAN_NOT_PAID_MESSAGE, STAFF_PLAN_NOT_PAID_BODY } from "../src/lib/opportunities";
import { CV_CARD, CV_LOCKED } from "../src/components/unpaid-home";
import { ConfirmProvider } from "@fxp/design-system";
import { PaymentPlanReview } from "../src/components/payment-plan-review";
import { planReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #391 (R2 §6.2, owner decision 3 Dec 2026): club outreach starts once the CV and the highlight video are approved, not at payment. Copy only: the column
 * `club_outreach_started_at` still stores the fully paid date. Local D1, no network.
 */
Object.assign(globalThis, { React });

test("issue #391: the letter's split note, the unpaid Home CV line and the locked CV prompt say clubs come after CV and video approval", () => {
  // Issue #598 (R3.1 spec 4.7) reverses this for split plans: the first payment covers CV, profile and video, and club outreach starts only after full payment.
  assert.equal(SPLIT_NOTE, "Your first payment covers your CV, profile and highlight video. Club outreach starts only after full payment.");
  assert.equal(CV_LOCKED, "Goes live to clubs once your CV and video are approved");
  assert.equal(CV_CARD.about, "Your FXP CV and highlights reel, made with the team and sent to clubs once both are approved.");
});

test("issue #391: the staff payment review shows the fully paid date as Fully paid, not Club outreach started", async () => {
  const opened = await openPortalDb(), { database } = opened, at = "2026-11-01T00:00:00.000Z", id = seedSubmissionId("funds_received");
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('lore','Lore','lore@example.test','admin','active',1,1)").run();
    await run(seedSettingsSql(at));
    await run(seedPlayerSql("funds_received", { passwordHash: "hash", now: "2026-11-18T02:00:00.000Z", offerExpiresOn: "2026-11-25" }));
    await database.prepare("INSERT INTO payment_plan_extras(submission_id, club_outreach_started_at) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET club_outreach_started_at = excluded.club_outreach_started_at").bind(id, "2026-11-20T09:00:00.000Z").run();
    const review = (await planReview(database, id, { id: "lore", reviewer: true, approver: false, welcomePack: false }, { zone: "UTC", nowMs: Date.parse("2026-11-21T00:00:00Z") }))!;
    assert.equal(review.clubOutreachStartedAt, "2026-11-20T09:00:00.000Z", "the stored fully paid date reaches the review");
    // Issue #656: the date is a row of the closed Plan terms row; approval-review-dom-656 opens the row and reads its label and value. Closed, the page says nothing about club outreach.
    const text = renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentPlanReview, { initial: review, invoicing: false }))).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
    assert.doesNotMatch(text, /club outreach/i);
  } finally { await opened.proxy.dispose(); }
});

/*
 * The search the issue asks for, over every player-facing source (portal, design system, welcome-pdf), comments left out: nothing ties clubs or outreach to the payment.
 * The two "Clubs see your profile once your plan is fully paid." lines stay (they follow the Shortlist rule of #297: clubs see a player who is live and paid in full).
 */
const ROOTS = ["src", "../shared/design-system/src", "../welcome-pdf/src"];
// Issue #598 (R3.1 spec 4.7, reverses #391 for a plan that is not fully paid): the split lines of emails 20, 22 and the onboard reminder, the letter's note and the request lock's words.
const KEPT = [
  "Clubs see your profile once your plan is fully paid.", SPLIT_NOTE, PLAN_NOT_PAID_MESSAGE, STAFF_PLAN_NOT_PAID_BODY, CV_APPROVED_CLUBS_LINE_UNPAID, VIDEO_READY_CLUBS_LINE_UNPAID,
  "We start presenting you to clubs once your program is fully paid.",
];
const OLD_WORDING = [
  /club outreach start/i,
  /outreach starts?[^.\n"`]{0,40}(paid|payment)/i,
  // "clubs" (the clubs a player is presented to), not "club feedback": the portal preview's feature lines unlock at payment and stay.
  /\bclubs\b[^.\n"`]{0,60}(payment lands|your payment|fully paid)/i,
  /(payment lands|fully paid)[^.\n"`]{0,60}\bclubs\b/i,
];
const sources = (dir: string): string[] => readdirSync(dir).flatMap(name => {
  const path = join(dir, name);
  return statSync(path).isDirectory() ? sources(path) : /\.(tsx?|mjs)$/.test(name) ? [path] : [];
});
const withoutComments = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

test("issue #391: no player-facing string in the portal, design system or welcome-pdf ties club outreach to the payment", () => {
  const files = ROOTS.flatMap(root => sources(resolve(root)));
  assert.ok(files.length > 50, "the search found the sources");
  const hits = files.flatMap(file => {
    let code = withoutComments(readFileSync(file, "utf8"));
    for (const line of KEPT) code = code.split(line).join("");
    return OLD_WORDING.filter(pattern => pattern.test(code)).map(pattern => `${file}: ${pattern}`);
  });
  assert.deepEqual(hits, []);
});
