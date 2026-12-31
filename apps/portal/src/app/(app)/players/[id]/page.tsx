import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { notFoundMetadata } from "@/lib/not-found";
import { Alert } from "@fxp/design-system";
import { PlayerDetail } from "@/components/player-detail";
import type { PlayerDetail as Detail } from "@/lib/player-detail";
import { db } from "@/server/db";
import { envValue } from "@/server/runtime-env";
import { GhlError, ghlConfig } from "@/server/ghl";
import { getPlayerDetail } from "@/server/player-detail";
import { adminStage } from "@/server/player-stage";
import { adminMarket } from "@/server/market";
import { adminPlayerRequests } from "@/server/opportunity-requests";
import { staffThreadHref } from "@/lib/messages";
import { can } from "@/lib/permissions";
import { adminWindows } from "@/server/player-windows";
import { adminNextWindow } from "@/server/next-window";
import { adminShortlist, playerIdFor } from "@/server/shortlist";
import { adminShortlistForm } from "@/server/shortlist-form";
import { adminCheckins } from "@/server/checkins";
import { todayIn } from "@/lib/payment-plan";
import { playerManager } from "@/server/player-manager";
import { isHeld } from "@/server/held-players";
import { nextActionLocked } from "@/lib/player-detail";
import { playerAdminSlots } from "@/components/player-admin-slots";
import { contactReadiness } from "@/server/staff-readiness";
import { launchPilotPicked } from "@/server/launch";
import { vslOnly } from "@/server/player-vsl";
import { adminReferral } from "@/server/referrals";
import { staffPage } from "@/server/staff-page";
import { sectionUser } from "@/server/app-gate";
import { contactPlayerPhoto } from "@/server/player-photo";

export const dynamic = "force-dynamic";

/**
 * One read per request, shared by the page and its title. A GHL failure is passed back, not thrown, so the page shows its error.
 * Issue #538 (PRD #535, AC 6 and 7): the profile is the D1 copy (a stale one refreshed after the response; GHL live only with no copy, in this page's own Suspense,
 * `loading.tsx`), and the activity feed is not read here: the Activity tab and the Recent Activity card fetch it when they open.
 */
const loadDetail = cache(async (id: string): Promise<{ detail?: Detail; failure: string }> => {
  try { return { detail: await getPlayerDetail(await ghlConfig(), await db(), id, { activity: false }), failure: "" }; }
  catch (error) {
    if (!(error instanceof GhlError)) console.error(JSON.stringify({ event: "player_detail_page_failed" }));
    return { failure: error instanceof GhlError ? error.message : "The player could not be loaded. Try again." };
  }
});

/** A missing player gets the not-found title (Next ignores `metadata` in a nested not-found.tsx). Same access as the page: the `(app)` gates (`sectionUser`), then the permission. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  if (!can(await sectionUser(), "players.detail")) return {};
  const { detail, failure } = await loadDetail((await params).id);
  return !detail && !failure ? notFoundMetadata : {};
}

/**
 * Player Detail (plan 0068): one player by GHL contact ID. Rendered on the server once; the tabs switch in the browser.
 * An unknown ID, or a contact of another type, is the not-found page. Read only: nothing is written to GHL or D1 and no email is sent.
 * Issue #274: admins see the whole page (`players.list`). Staff with the Recruitment or Creatives hub (`players.detail`) see the player's name and only the cards their hubs allow:
 * the stage and the opportunity requests (Recruitment), the Market (Creatives). They reach it from the Opportunities log and CV Review.
 * Issue #394: the admin cards are built here as slots (`playerAdminSlots`, each only when its `can()` and stage checks pass) and placed in the page's section cards;
 * staff with only `players.detail` keep their reduced view with the same cards as before.
 */
export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await staffPage("players.detail");
  const full = can(user, "players.list");
  const { detail, failure } = await loadDetail((await params).id);
  if (failure) return <div className="admin-grid"><h1 className="sr-only">Player</h1><Alert tone="error">{failure}</Alert></div>;
  if (!detail) notFound();
  // Issue #229: the player's status stage (admins set 2 to 5). A player with no portal account has none; a failed read hides the card.
  const contactId = (await params).id;
  const stage = await adminStage(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_stage_read_failed" })); return null; });
  // Issue #230: the player's Market (markets, club feedback, extra clips), admins only like the page. A failed read hides the section.
  const market = stage && can(user, "players.market") ? await adminMarket(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_market_read_failed" })); return null; }) : null;
  // Issue #231: the player's opportunity requests and the request pause. A failed read hides the section.
  const requests = stage && can(user, "opportunities.manage") ? await adminPlayerRequests(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_requests_read_failed" })); return null; }) : null;
  // Issue #141: the Double Window dates and the player's preferred next window, admins only, one block per eligible registration. None (or a failed read): no card.
  const windows = can(user, "players.windows") ? await adminWindows(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_windows_read_failed" })); return []; }) : [];
  // Issue #794: whether the player counts as placed for their next window, and their own price, admins only. No card when the contact may be a family member's, or on a failed read.
  const nextWindow = stage && can(user, "players.nextWindow") ? await adminNextWindow(await db(), stage.accountId, contactId).catch(() => { console.error(JSON.stringify({ event: "player_next_window_read_failed" })); return null; }) : null;
  const zone = (await envValue("BUSINESS_TIME_ZONE").catch(() => undefined)) || "Asia/Manila";
  // Issue #297: the Shortlist card (behind shortlist_v1) for anyone who may open the page; admins also check an unknown payment and record the sheet row. A failed read hides it.
  const shortlist = stage ? await adminShortlist({ database: await db(), zone }, contactId, detail.player.videoUrl ?? "").catch(() => { console.error(JSON.stringify({ event: "player_shortlist_read_failed" })); return null; }) : null;
  // Issue #702: the Shortlist form's answers (portal first, GHL's as the fallback), its log and the admin's Edit, on the same card. A failed read leaves the status line only.
  const shortlistForm = shortlist ? await adminShortlistForm(await db(), contactId, shortlist.accountId, detail.player, detail.cvRemoved).catch(() => { console.error(JSON.stringify({ event: "player_shortlist_form_read_failed" })); return null; }) : null;
  const playerId = full ? await playerIdFor(await db(), contactId) : undefined;
  // Issue #265: the Check-ins card (`checkins.manage`): cycles, answers and holds. A failed read hides it.
  const checkins = stage && can(user, "checkins.manage") ? await adminCheckins({ database: await db(), zone }, contactId).catch(() => { console.error(JSON.stringify({ event: "player_checkins_read_failed" })); return null; }) : null;
  // Issue #356: the Manager control (admins, a player in the list). A failed read hides it.
  const managed = full ? await playerManager(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_manager_read_failed" })); return null; }) : null;
  // Issue #250: the player's Window ready score (read only), admins on the full page. Old flow, no portal account or a failed read: no card.
  const readiness = full ? await contactReadiness(await db(), user, contactId, !!detail.player.videoUrl) : null;
  // Issue #503: the activation Pilot tick (admins). A failed read hides the card.
  const pilot = full ? await launchPilotPicked(await db(), contactId).then(picked => ({ picked }), () => { console.error(JSON.stringify({ event: "player_pilot_read_failed" })); return null; }) : null;
  // Issue #532: the VSL only mark (admins). A failed read hides the card.
  const vsl = full ? await vslOnly(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_vsl_read_failed" })); return null; }) : null;
  // Issue #795: who referred the player, admins only. A failed read hides the card.
  const referral = full ? await adminReferral(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_referral_read_failed" })); return null; }) : null;
  const { slots, summaries } = playerAdminSlots({ user, contactId, playerName: detail.player.name, today: todayIn(zone, Date.now()), stage, market, requests, shortlist, checkins, windows, nextWindow, managed, pilot, vslOnly: vsl, referral, readiness, zone, shortlistForm, level: detail.levels });
  const cards = stage && <div className="admin-grid">{slots.stage}{slots.market}{slots.requests}{slots.shortlist}{slots.checkins}{slots.holds}</div>;
  if (!full) return <div className="admin-grid"><h1>{detail.player.name}</h1>{cards || <Alert tone="info">This player has no portal account yet.</Alert>}</div>;
  // Issue #394: the Next Action's locked note while the player is held (#366) or the registration is not approved yet. A failed read leaves the note out.
  const held = await isHeld(await db(), contactId).catch(() => { console.error(JSON.stringify({ event: "player_held_read_failed" })); return false; });
  // Issue #906: the profile photo of this contact's own player in the header, else the initials. Not `stage.accountId`: on a shared contact that can be a sibling's (issue #722).
  const photo = await contactPlayerPhoto(await db(), contactId, detail.player.email);
  // Issue #266: Message opens the player's thread (a player with no portal account has none).
  return <PlayerDetail detail={detail} photo={photo ?? undefined} now={Date.now()} zone={zone} messagesHref={stage ? staffThreadHref(stage.accountId) : null} playerId={playerId} slots={slots} summaries={summaries} locked={nextActionLocked({ held, registration: detail.registration?.status })} activityHref={`/api/players/${encodeURIComponent(contactId)}/activity`} />;
}
