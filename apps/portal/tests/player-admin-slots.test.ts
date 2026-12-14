import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import * as React from "react";
import type { ReactElement } from "react";
import { CheckinsAdminCard } from "../src/components/checkins-admin-card";
import { MarketAdminCard } from "../src/components/market-admin-card";
import { OpportunityRequestsAdminCard } from "../src/components/opportunity-requests-admin-card";
import { playerAdminSlots } from "../src/components/player-admin-slots";
import type { PlayerSlots } from "../src/components/player-admin-slots";
import { PlayerManagerCard } from "../src/components/player-manager-picker";
import { PlayerStageCard } from "../src/components/player-stage-card";
import { ShortlistAdminCard } from "../src/components/shortlist-admin-card";
import { WindowsAdminCard } from "../src/components/windows-admin-card";
import { nextActionLocked } from "../src/lib/player-detail";
import type { PermissionUser } from "../src/lib/permissions";

/*
 * Issue #394: the player page builds its admin cards as slots for the section cards. Each slot must be built under the same `can()` and stage checks the page used when it rendered
 * the cards under the tabs, so an admin and staff with only `players.detail` (the Recruitment and Creatives hubs) get the same cards as before. No card is gained.
 */
Object.assign(globalThis, { React });

const stage = { accountId: "a1", stage: { stage: 1 as const, at: null }, blocked: null };
const data = {
  contactId: "c1", playerName: "James T.", today: "2026-12-04", stage,
  market: { accountId: "a1" } as never, requests: { requests: [], pause: { paused: false }, mismatches: 0, locked: null, lockReason: null } as never, shortlist: {} as never,
  checkins: { accountId: "a1", row: null, cycles: [], holds: [{ active: true }, { active: false }], finalNotices: [] } as never,
  windows: [{ submissionId: "s1" }] as never, managed: { manager: null },
};
const kinds = (slots: PlayerSlots) => Object.entries(slots).filter(([, node]) => node).map(([key]) => key);
const admin: PermissionUser = { role: "admin" }, recruitment: PermissionUser = { role: "staff", hubs: ["recruitment"] }, creatives: PermissionUser = { role: "staff", hubs: ["creatives"] };

test("an admin gets every card, each the same component the page rendered before, with the same props", () => {
  const { slots } = playerAdminSlots({ user: admin, ...data });
  assert.deepEqual(kinds(slots), ["stage", "market", "requests", "shortlist", "checkins", "holds", "windows", "manager"]);
  const type = (node: unknown) => (node as ReactElement).type;
  assert.equal(type(slots.stage), PlayerStageCard); assert.equal(type(slots.market), MarketAdminCard); assert.equal(type(slots.requests), OpportunityRequestsAdminCard);
  assert.equal(type(slots.shortlist), ShortlistAdminCard); assert.equal(type(slots.windows), WindowsAdminCard); assert.equal(type(slots.checkins), CheckinsAdminCard); assert.equal(type(slots.holds), CheckinsAdminCard); assert.equal(type(slots.manager), PlayerManagerCard);
  assert.equal((slots.shortlist as ReactElement<{ manage: boolean }>).props.manage, true, "admins manage the Shortlist");
});

test("staff with only players.detail get their hubs' cards only, as before: Recruitment the stage, requests, Shortlist and check-ins; Creatives the Market and Shortlist; never Windows or the Manager", () => {
  const forRecruitment = playerAdminSlots({ user: recruitment, ...data }).slots;
  assert.deepEqual(kinds(forRecruitment), ["stage", "requests", "shortlist", "checkins", "holds"]);
  assert.equal((forRecruitment.shortlist as ReactElement<{ manage: boolean }>).props.manage, false, "staff do not manage the Shortlist");
  assert.deepEqual(kinds(playerAdminSlots({ user: creatives, ...data }).slots), ["market", "shortlist"]);
  assert.deepEqual(kinds(playerAdminSlots({ user: { role: "closer" }, ...data }).slots), ["shortlist"], "the page refuses a closer first (players.detail); the slots add no card even so");
});

test("no portal account (no stage): only the admin's Windows and Manager, which never needed one; a failed read (null) leaves its card out", () => {
  assert.deepEqual(kinds(playerAdminSlots({ user: admin, ...data, stage: null }).slots), ["windows", "manager"]);
  assert.deepEqual(kinds(playerAdminSlots({ user: recruitment, ...data, stage: null }).slots), []);
  assert.deepEqual(kinds(playerAdminSlots({ user: admin, ...data, market: null, requests: null, shortlist: null, checkins: null, windows: [], managed: null }).slots), ["stage"]);
});

test("the section summaries: the stage of five (Profile not live while blocked), the request state, the active holds", () => {
  const { summaries } = playerAdminSlots({ user: admin, ...data });
  assert.deepEqual(summaries, { stage: "Stage 1 of 5: Profile live", requests: "Requests open", holds: "1 active hold" });
  assert.equal(playerAdminSlots({ user: admin, ...data, stage: { ...stage, blocked: "The player's profile is not live yet." } }).summaries.stage, "Stage 1 of 5: Profile not live");
  assert.equal(playerAdminSlots({ user: admin, ...data, stage: { ...stage, stage: { stage: 3, at: null } } }).summaries.stage, "Stage 3 of 5: In discussions");
  assert.equal(playerAdminSlots({ user: admin, ...data, requests: { ...(data.requests as object), pause: { paused: true } } as never }).summaries.requests, "Requests paused");
  assert.equal(playerAdminSlots({ user: admin, ...data, requests: { ...(data.requests as object), locked: "Requests locked: payment overdue" } as never }).summaries.requests, "Requests locked");
  assert.equal(playerAdminSlots({ user: admin, ...data, checkins: { ...(data.checkins as object), holds: [] } as never }).summaries.holds, "No holds");
  assert.equal(playerAdminSlots({ user: admin, ...data, checkins: { ...(data.checkins as object), holds: [{ active: true }, { active: true }] } as never }).summaries.holds, "2 active holds");
  assert.deepEqual(playerAdminSlots({ user: creatives, ...data }).summaries, { stage: "Stage 1 of 5: Profile live" }, "no requests or check-ins card, no summary for them");
});

test("the page builds the cards through the slots, keeps the reduced view for players.detail, and passes the slots, summaries and locked note to PlayerDetail", () => {
  const page = readFileSync("src/app/(app)/players/[id]/page.tsx", "utf8");
  assert.match(page, /const \{ slots, summaries \} = playerAdminSlots\(\{ user, contactId,/);
  assert.match(page, /const cards = stage && <div className="admin-grid">\{slots\.stage\}\{slots\.market\}\{slots\.requests\}\{slots\.shortlist\}\{slots\.checkins\}\{slots\.holds\}<\/div>;/);
  assert.match(page, /<PlayerDetail [^>]*slots=\{slots\} summaries=\{summaries\} locked=\{nextActionLocked\(\{ held, registration: detail\.registration\?\.status \}\)\} activityHref=\{`\/api\/players\/\$\{encodeURIComponent\(contactId\)\}\/activity`\} \/>/, "issue #538: and the activity feed's address");
  assert.doesNotMatch(page, /<(PlayerStageCard|MarketAdminCard|OpportunityRequestsAdminCard|ShortlistAdminCard|CheckinsAdminCard|WindowsAdminCard|PlayerManagerCard)\b/, "no card is rendered outside the slots any more");
});

test("issue #414: the header and Next Action banner change only the layout: the page still passes Message's thread (portal account only), the slots and the locked note, and the view places the banner once, outside the section cards", () => {
  const page = readFileSync("src/app/(app)/players/[id]/page.tsx", "utf8");
  assert.match(page, /<PlayerDetail [^>]*messagesHref=\{stage \? staffThreadHref\(stage\.accountId\) : null\}/, "Message opens the thread only with a portal account");
  const view = readFileSync("src/components/player-detail.tsx", "utf8");
  assert.equal(view.match(/<NextAction /g)?.length, 1, "one Next Action, the banner");
  assert.match(view, /\{admin && <NextAction detail=\{detail\} locked=\{locked\} onTabChange=\{onTabChange\} \/>\}/, "staff only, with the locked note and the tab change");
  assert.match(view, /<NextActionCard className="player-next" variant="banner"/);
  assert.doesNotMatch(view, /player-layout__aside|player-profile__next/, "no second copy beside the sections or inside Profile & Status");
  assert.match(view, /\{slots\.stage \? <div className="player-section__card">\{slots\.stage\}<\/div>/, "the stage slot stays in Profile & Status");
});

test("the locked note: held, or a registration not approved yet (either flow); not once approved or funds received, not on hold, not without a registration", () => {
  for (const status of ["pending_review", "awaiting_payment", "changes_requested", "proof_uploaded", "card_requested", "card_link_sent"] as const) assert.equal(nextActionLocked({ held: false, registration: status }), true, status);
  for (const status of ["approved", "funds_received", "rejected", null, undefined] as const) assert.equal(nextActionLocked({ held: false, registration: status }), false, String(status));
  assert.equal(nextActionLocked({ held: true, registration: "approved" }), true, "held wins");
  assert.equal(nextActionLocked({ held: true, registration: null }), true);
});
