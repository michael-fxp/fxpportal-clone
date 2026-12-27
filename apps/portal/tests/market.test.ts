import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { marketTimeline } from "../src/lib/market";
import type { WizardStep } from "../src/lib/player-wizard";
import { PlayerMarketView } from "../src/components/player-market";
import { adminMarket, marketRoute, playerMarket, submitExtraClips } from "../src/server/market";
import { paidHome } from "../src/server/paid-home";
import { playerIsLive, stageRoute } from "../src/server/player-stage";
import { footageKeyFor } from "../src/server/video-files";
import { seedContactId, seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";
import { seedTestPriceList } from "./onboarding-fixtures";

Object.assign(globalThis, { React });

/*
 * Issue #230: the Market tab. The dated timeline, markets and feedback set by admins only (logged, feedback notifies), the split-plan rule, "One thing today" from feedback first,
 * extra clips as pending review items, and the Market only for a live player.
 */
async function seeded(state: SeedState) {
  const opened = await openPortalDb(), { database } = opened;
  await seedTestPriceList(database);
  const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  await run(seedSettingsSql("2026-11-01T00:00:00Z"));
  await run(seedPlayerSql(state, { passwordHash: "hash", now: "2026-11-18T02:00:00Z", offerExpiresOn: "2026-11-27" }));
  const submission = seedSubmissionId(state);
  const extras = (column: string, value: string) => database.prepare(`INSERT INTO payment_plan_extras(submission_id, ${column}) VALUES (?, ?) ON CONFLICT(submission_id) DO UPDATE SET ${column} = excluded.${column}`).bind(submission, value).run();
  return { ...opened, database, extras, submission, accountId: `seed-pay-${state}`, contactId: seedContactId(state) };
}

const ORIGIN = "http://localhost:3000";
const post = (path: string, body: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}${path}`, { method: "POST", headers: { origin, host: "localhost:3000", "content-type": "application/json" }, body: JSON.stringify(body) });
const admin = { id: "admin-1", role: "admin", status: "active", mustChangePassword: false };
const at = (iso: string) => ({ now: () => Date.parse(iso) });

test("timeline: each reached stage with its date, the current one Now, future ones without; a skipped stage has no date; split not fully paid shows stage 1 only", () => {
  const history = [{ stage: 2, set_at: "2026-12-04T09:00:00Z" }, { stage: 3, set_at: "2026-12-10T09:00:00Z" }, { stage: 2, set_at: "2026-12-01T09:00:00Z" }];
  const items = marketTimeline({ stage: 3, at: "2026-12-10T09:00:00Z" }, history, "2026-12-02T01:00:00Z", "Europe/London");
  assert.deepEqual(items.map(item => [item.name, item.state, item.date]), [
    ["Profile live", "done", "2 Dec"], ["Actively being presented", "done", "4 Dec"], ["In discussions", "current", "Now"], ["Offer stage", "future", ""], ["Signed", "future", ""],
  ]);
  assert.equal(marketTimeline({ stage: 4, at: null }, [{ stage: 4, set_at: "2026-12-10T00:00:00Z" }], "2026-12-02T01:00:00Z", "Europe/London")[2].date, "", "3 skipped: reached, no date");
  assert.deepEqual(marketTimeline({ stage: 3, at: null }, history, "2026-12-02T01:00:00Z", "Europe/London", true).map(item => [item.name, item.date]), [["Profile live", "Now"]]);
});

test("stage changes are dated history; the player's Market shows them, the markets and the feedback; a split plan not fully paid shows stage 1 and the line", async () => {
  const { proxy, database, extras, accountId, contactId } = await seeded("funds_received_split");
  try {
    await extras("profile_live_at", "2026-12-02T01:00:00Z");
    const split = await playerMarket(database, accountId, "Europe/London");
    assert.equal(split.title, "Profile live");
    assert.deepEqual(split.timeline.map(item => item.name), ["Profile live"]);
    assert.equal(split.unpaidLine, "Clubs see your profile once your plan is fully paid.");
    await extras("club_outreach_started_at", "2026-12-03T00:00:00Z");
    const stage = (stage: number, iso: string) => stageRoute(post(`/api/players/${contactId}/stage`, { stage }), { database, ...at(iso) }, admin, contactId);
    assert.equal((await stage(2, "2026-12-04T09:00:00Z")).status, 200);
    assert.equal((await stage(3, "2026-12-10T09:00:00Z")).status, 200);
    const market = await playerMarket(database, accountId, "Europe/London");
    assert.equal(market.title, "In discussions");
    assert.equal(market.unpaidLine, null);
    assert.deepEqual(market.timeline.map(item => item.date), ["2 Dec", "4 Dec", "Now", "", ""]);
    const html = renderToStaticMarkup(createElement(PlayerMarketView, { market }));
    assert.match(html, /<p class="ds-market-header__eyebrow">Your market<\/p><h1 class="ds-market-header__title ds-display">In discussions<\/h1>/); // issue #300: the display title
    assert.match(html, /Profile live<\/span><span class="ds-stage-timeline__date">2 Dec/);
    assert.match(html, /We add the markets we work for you here./, "no markets: a short line, not a blank space");
  } finally { await proxy.dispose(); }
});

test("markets and feedback: admin only; add, edit, remove; feedback notifies the player and leaves One thing today when resolved; each change logged", async () => {
  const { proxy, database, extras, submission, accountId, contactId } = await seeded("funds_received");
  try {
    await extras("profile_live_at", "2026-12-02T01:00:00Z");
    const deps = { database, ...at("2026-12-05T10:00:00Z") };
    const call = async (body: unknown, user: typeof admin | null = admin, origin = ORIGIN) => {
      const response = await marketRoute(post(`/api/players/${contactId}/market`, body, origin), deps, user, contactId);
      return { status: response.status, body: await response.json() as { id?: string; error?: string } };
    };
    const add = { op: "add_market", country: "se", levelTier: "Semi Pro" };
    assert.equal((await call(add, { ...admin, role: "staff" })).status, 403, "staff");
    // Issue #274: staff with the Creatives hub pass the gate (a bad level is then a 400); other hubs are refused.
    assert.equal((await call({ ...add, levelTier: "Galaxy" }, { ...admin, role: "staff", hubs: ["creatives"] } as typeof admin)).status, 400, "Creatives staff may edit the Market");
    assert.equal((await call(add, { ...admin, role: "staff", hubs: ["recruitment", "highlight_editors", "administration"] } as typeof admin)).status, 403, "staff without Creatives");
    assert.equal((await call(add, { ...admin, role: "player" })).status, 403, "the player");
    assert.equal((await call(add, null)).status, 401);
    assert.equal((await call(add, admin, "https://evil.test")).status, 403, "cross origin");
    assert.equal((await call({ ...add, levelTier: "Galaxy" })).status, 400);
    assert.equal((await call({ ...add, country: "XX" })).status, 400);
    const sweden = (await call(add)).body.id!, poland = (await call({ op: "add_market", country: "PL", levelTier: "Entry Pro" })).body.id!;
    assert.equal((await call({ op: "edit_market", id: sweden, country: "CZ", levelTier: "Semi Pro" })).status, 200);
    assert.equal((await call({ op: "remove_market", id: poland })).status, 200);
    assert.equal((await call({ op: "edit_market", id: "nope", country: "CZ", levelTier: "Semi Pro" })).status, 404);
    let market = await playerMarket(database, accountId, "Europe/London");
    assert.deepEqual(market.markets.map(row => [row.countryName, row.levelTier]), [["Czech Republic", "Semi Pro"]]);

    const feedback = (await call({ op: "add_feedback", body: "Good movement off the ball. Clubs want more clips of you finishing with your left.", kind: "video", action: "upload_extra_clips" })).body.id!;
    assert.equal((await call({ op: "add_feedback", body: "x".repeat(281), kind: "video" })).status, 400);
    const notices = await database.prepare("SELECT kind, title, href FROM notifications WHERE account_id = ? AND kind = 'club_feedback'").bind(accountId).all();
    assert.deepEqual(notices.results, [{ kind: "club_feedback", title: "New club feedback", href: "/player/market" }]);
    market = await playerMarket(database, accountId, "Europe/London");
    assert.deepEqual(market.feedback.map(card => [card.topic, card.action?.label, card.action?.href]), [["Video", "Upload extra clips", `/player/home?step=video&extra=${feedback}`]]);

    // One thing today: the feedback first, ahead of the player's next step; resolved, it falls back to the step.
    const step: WizardStep = { id: "cv", title: "CV information", phase: "action", state: "current" };
    const home = () => paidHome({ database, zone: "Europe/London", ...at("2026-12-05T10:00:00Z") }, { id: accountId, name: "Pay Funds" }, { positions: [], passports: [] }, [step]);
    assert.deepEqual((await home()).oneThing, { title: "Good movement off the ball. Clubs want more clips of you finishing with your left.", action: { label: "Upload extra clips", href: `/player/home?step=video&extra=${feedback}` } });
    assert.equal((await call({ op: "resolve_feedback", id: feedback })).status, 200);
    assert.deepEqual((await home()).oneThing, { title: "CV information", action: { label: "Continue", href: "/player/home?step=cv" } });
    assert.equal((await playerMarket(database, accountId, "Europe/London")).feedback[0].action, null, "resolved: no action button");

    const events = await database.prepare("SELECT kind, actor_user_id FROM plan_events WHERE submission_id = ? AND kind IN ('market_added','market_updated','market_removed','club_feedback_added','club_feedback_resolved') ORDER BY rowid").bind(submission).all<{ kind: string; actor_user_id: string }>();
    assert.deepEqual(events.results.map(row => row.kind), ["market_added", "market_added", "market_updated", "market_removed", "club_feedback_added", "club_feedback_resolved"]);
    assert.ok(events.results.every(row => row.actor_user_id === "admin-1"));
  } finally { await proxy.dispose(); }
});

test("extra clips: stored as pending review items in the player's folder, the feedback's action done; admins can open the file; another player's feedback refused", async () => {
  const { proxy, database, accountId, contactId } = await seeded("funds_received");
  try {
    const files = proxy.env.PORTAL_FILES, id = `${"a".repeat(32)}.mp4`;
    await files.put(`videos/${contactId}/${id}`, new Uint8Array([1, 2, 3]));
    const feedback = (await (await marketRoute(post(`/api/players/${contactId}/market`, { op: "add_feedback", body: "More left foot finishing.", kind: "video", action: "upload_extra_clips" }), { database }, admin, contactId)).json() as { id: string }).id;
    const own = { accountId, contactId }, deps = { database, files, ...at("2026-12-06T10:00:00Z") };
    await assert.rejects(submitExtraClips(deps, own, { feedbackId: "someone-else", clips: [{ url: "https://youtu.be/abc", title: "Left foot", linkKind: "single" }] }), /not found/);
    await assert.rejects(submitExtraClips(deps, own, { feedbackId: feedback, clips: [{ url: "https://youtu.be/abc" }] }), /single clip or a full video/);
    assert.deepEqual(await submitExtraClips(deps, own, { feedbackId: feedback, clips: [{ url: `/api/player/video/files/${id}`, title: "Left foot finish", durationSeconds: 12 }, { url: "https://youtu.be/abc", title: "Volley", linkKind: "single" }] }), { count: 2 });
    assert.deepEqual((await adminMarket(database, contactId))!.clips.map(clip => [clip.title, clip.linkKind]).sort(), [["", "single"], ["Left foot finish", null]], "issue #823: the admin sees what a link is; a single clip has no title");
    const rows = await database.prepare("SELECT status, file_key, feedback_id FROM player_extra_clips WHERE account_id = ? ORDER BY file_key IS NULL").bind(accountId).all();
    assert.deepEqual(rows.results, [{ status: "pending_review", file_key: `videos/${contactId}/${id}`, feedback_id: feedback }, { status: "pending_review", file_key: null, feedback_id: feedback }]);
    const card = (await playerMarket(database, accountId, "Europe/London")).feedback[0];
    assert.deepEqual([card.action, card.done], [null, "Sent. The team is reviewing it."], "the action is done");
    assert.equal(await footageKeyFor(database, { kind: "admin" }, id), `videos/${contactId}/${id}`);
    assert.equal(await footageKeyFor(database, { kind: "editor", id: "editor-1" }, id), undefined, "not for editors");
  } finally { await proxy.dispose(); }
});

test("the Market is only for a live player: a new-flow player before profile_live_at is not live, a failed or missing step list is not live", async () => {
  const { proxy, database, extras, accountId } = await seeded("funds_received");
  try {
    const newFlow: WizardStep[] = [{ id: "welcome", title: "Welcome", phase: "done", state: "done" }];
    assert.equal(await playerIsLive(database, accountId, newFlow), false);
    await extras("profile_live_at", "2026-12-02T01:00:00Z");
    assert.equal(await playerIsLive(database, accountId, newFlow), true);
    assert.equal(await playerIsLive(database, accountId, undefined), false, "no steps: not live");
  } finally { await proxy.dispose(); }
});
