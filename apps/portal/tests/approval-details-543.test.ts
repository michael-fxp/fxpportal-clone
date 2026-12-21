import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { planReview } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { ConfirmProvider } from "@fxp/design-system";
import { FUNDS_REVIEWERS_NOTE, PaymentPlanReview, planDetails, rateLabel } from "../src/components/payment-plan-review";
import { openPortalDb } from "./portal-db";

/*
 * Issue #543 (decision 5): the v2 review at /approvals/[id] has the same summary card as the legacy page, then its cards in three zones (Needs action, Payment plan, Player),
 * then the Activity history (the evidence log). The cards and their actions are the ones from before; only where they sit changed. Fictional seed data only.
 */
Object.assign(globalThis, { React });
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));

async function render(state: SeedState, reviewer: boolean) {
  const opened = await openPortalDb(), { database } = opened;
  try {
    await run(database, seedSettingsSql("2026-11-01T00:00:00Z"));
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-24T02:00:00.000Z", offerExpiresOn: "2026-11-30" }));
    const review = (await planReview(database, seedSubmissionId(state), { id: "lore", reviewer, approver: false }, { zone: "UTC", nowMs: Date.now() }))!;
    return { review, html: renderToStaticMarkup(createElement(ConfirmProvider, null, createElement(PaymentPlanReview, { initial: review, invoicing: false }))) };
  } finally { await opened.proxy.dispose(); }
}
/** The zone titles in page order. Issue #656: the Payment and Player titles are read by a screen reader only (the section nav names them on screen). */
const zones = (html: string) => [...html.matchAll(/<h2 id="[^"]+" class="ds-card-zone__title[^"]*">([^<]+)<\/h2>/g)].map(match => match[1]);
/** The markup between the start of one zone and the start of the next, found by the zone's anchor id (issue #656). */
const zoneSlice = (html: string, from: string, to?: string) => html.slice(html.indexOf(`id="${from}"`), to ? html.indexOf(`id="${to}"`) : undefined);

test("the summary card leads: the player's name as the one h1, the status badge, the pathway chip, the ⋯ menu, the key facts with the next action, then the details row; the old band and stepper are gone", async () => {
  const { review, html } = await render("awaiting_payment", true);
  assert.match(html, /^<div class="admin-grid plan-review approval-detail"><section class="form-card ds-record-summary"/);
  assert.equal(html.match(/<h1/g)?.length, 1);
  assert.match(html, new RegExp(`class="ds-record-summary__title">${review.playerName}</h1>`));
  assert.match(html, /<div class="ds-record-summary__chips"><span class="fxp-status[^"]*">Awaiting payment<\/span><button type="button" class="ds-steps-chip" aria-label="[^"]+ · \d\/6, onboarding progress step \d of 6"/, "the badge, then the ProgressStepsPopover chip");
  assert.match(html, /<div role="group" aria-label="Actions" class="ds-record-summary__actions"><span class="ds-action-menu-wrap"><button type="button" class="ds-action-trigger" aria-label="More actions"/, "a menu only, so no phone action bar");
  assert.deepEqual([...html.matchAll(/<dt>([^<]+)<\/dt>/g)].slice(0, 7).map(match => match[1]), ["Amount due now", "Offer expiry", "Next action", "Registration ID", "Package", "Email", review.payer.separate ? "Payer WhatsApp" : "WhatsApp"]);
  assert.doesNotMatch(html, /ds-detail-header|onboarding-steps/);
  assert.doesNotMatch(html, new RegExp(FUNDS_REVIEWERS_NOTE.replace(/[.()]/g, "\\$&")), "a funds reviewer gets no note");
});

test("the zones: Payment and Player always, Needs action only when a card waits (a proof to record); then the Activity history with its count and exports", async () => {
  const waiting = await render("awaiting_payment", true);
  assert.deepEqual(zones(waiting.html), ["Payment", "Player"]);
  const proof = await render("proof_uploaded", true);
  assert.deepEqual(zones(proof.html), ["Needs action", "Payment", "Player"]);
  const needs = zoneSlice(proof.html, "review-needs-action", "review-payment");
  assert.match(needs, /<h2>Proofs and payments<\/h2>/, "the proof waiting for Funds received leads");
  assert.match(needs, /Record payment/);
  const plan = zoneSlice(proof.html, "review-payment", "review-player");
  assert.match(plan, /ds-disclosure__title">Plan terms<\/span>[\s\S]*receipt-slip__title[^"]*"[^>]*>Payment plan<\/h3>/, "the plan table is inside the Plan terms row, open because a proof waits"); assert.match(plan, /ds-disclosure__title">Invoices<\/span>/, "Invoices sits in the plan card as one closed row");
  assert.doesNotMatch(plan, /Proofs and payments/);
  assert.match(zoneSlice(proof.html, "review-player", "review-activity"), /<h2>Logins<\/h2>/);
  assert.ok(waiting.html.indexOf("<h2>Proofs and payments</h2>") > waiting.html.indexOf('id="review-payment"'), "with nothing to record the card sits in Payment");
  const activity = proof.html.slice(proof.html.lastIndexOf('<div class="ds-card-header">'));
  assert.match(activity, new RegExp(`^<div class="ds-card-header"><div class="ds-card-header__title"><h2 class="section-title">Activity history</h2><span class="ds-card-header__count">${proof.review.events.length}</span></div><div class="ds-card-header__actions"><a [^>]*>Export CSV</a>`));
  assert.ok(proof.html.indexOf('id="review-player"') < proof.html.indexOf(">Activity history<"), "the Activity history is last");
  assert.doesNotMatch(proof.html, /Contact log|Evidence log<\/h2>/, "no contact log (PR #582) and no second title");
});

test("a viewer who is not a funds reviewer reads the one-line note and gets no Record payment; the locked rates keep 2 decimals (#557)", async () => {
  const { html } = await render("proof_uploaded", false);
  assert.match(html, new RegExp(`<p class="ds-record-summary__note">${FUNDS_REVIEWERS_NOTE.replace(/[.()]/g, "\\$&")}</p>`));
  assert.doesNotMatch(html, /Record payment|>Needs action</);
  assert.equal(rateLabel("0.839337"), "0.84");
});

test("planDetails: the payer's number is named when a parent pays, and empty values stay empty for the dash", () => {
  const base = { reference: "FXP-1A2B3C4D", package: "Pro", windows: "One Window", playerEmail: "", payer: { name: "Gina Guardian", email: "gina@example.test", whatsapp: "+44 7700 900123", separate: true } };
  const fields = planDetails(base);
  assert.deepEqual(fields.map(field => field.label), ["Registration ID", "Package", "Email", "Payer WhatsApp"]);
  assert.equal(fields[1]!.value, "Pro · One Window");
  assert.equal(fields[2]!.value, "");
  assert.match(renderToStaticMarkup(fields[3]!.value as never), /^<a href="tel:\+447700900123"><span class="fxp-figure">\+44 7700 900123<\/span><\/a>$/);
});
