import type { ReactNode } from "react";
import { can } from "@/lib/permissions";
import type { PermissionUser } from "@/lib/permissions";
import { STAGE_TOTAL, migratedLiveLine, stageName } from "@/lib/player-stage";
import { shortlistNoticeHref } from "@/lib/shortlist-form";
import type { AdminStage } from "@/server/player-stage";
import type { AdminMarket } from "@/server/market";
import type { AdminPlayerRequests } from "@/server/opportunity-requests";
import type { AdminShortlist } from "@/server/shortlist";
import type { AdminShortlistForm } from "@/server/shortlist-form";
import type { AdminCheckins } from "@/server/checkins";
import type { AdminWindowBlock } from "@/lib/player-windows";
import type { PlayerManager } from "@/lib/players";
import type { PlayerLevels } from "@/lib/player-detail";
import { CheckinsAdminCard } from "./checkins-admin-card";
import { MarketAdminCard } from "./market-admin-card";
import { OpportunityRequestsAdminCard } from "./opportunity-requests-admin-card";
import { PlayerManagerCard } from "./player-manager-picker";
import { LaunchPilotCard } from "./launch-pilot-card";
import { ReferredByCard } from "./referred-by-card";
import type { AdminReferral } from "@/server/referrals";
import { VslOnlyCard } from "./vsl-only-card";
import { PlayerStageCard } from "./player-stage-card";
import { ShortlistAdminCard } from "./shortlist-admin-card";
import { WindowsAdminCard } from "./windows-admin-card";
import { NextWindowAdminCard } from "./next-window-admin-card";
import type { AdminNextWindow } from "@/server/next-window";
import { StaffReadinessSummary, staffReadinessSummary } from "./staff-readiness";
import type { StaffReadiness } from "@/server/staff-readiness";

/** Issue #394: the admin cards the server builds for the player page, each in the section card it belongs to. A missing slot is a card this user may not see, or one with no data. */
export type PlayerSlots = { stage?: ReactNode; market?: ReactNode; requests?: ReactNode; shortlist?: ReactNode; windows?: ReactNode; /** Issue #794: placed and the next-window price (admins). */ nextWindow?: ReactNode; checkins?: ReactNode; manager?: ReactNode; /** Issue #503: the activation Pilot tick (admins). */ pilot?: ReactNode; /** Issue #532: the VSL only mark and its Remove action (admins, a marked player). */ vsl?: ReactNode; /** Issue #795: who referred the player (admins, a referred player). */ referral?: ReactNode; /** Issue #250: the Window ready score (admins, a new-flow player). */ readiness?: ReactNode; /** The Check-ins card's holds, as their own card (the Stitch mockup's Management & Operations). */ holds?: ReactNode };
/** The section cards' status summaries, from the same reads: "Stage 1 of 5: Profile live", "Requests open", "No holds". Missing: nothing to say. */
export type PlayerSummaries = { stage?: string; requests?: string; holds?: string; /** Issue #250: "60 of 100" or "Live". */ readiness?: string };

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/**
 * The page's admin cards as slots (issue #394), with the same checks the page had when it rendered them under the tabs: a card is built only when its `can()` passes
 * and, for the cards that need a portal account, when the player has a stage (`adminStage`). A failed read is null here, which leaves its card out, as before.
 * Windows and the Manager are for the full page (`players.list`) only. Staff with only `players.detail` get the same cards as before, in their reduced view.
 */
export function playerAdminSlots(input: {
  user: PermissionUser; contactId: string; playerName: string; today: string;
  stage: AdminStage | null; market: AdminMarket | null; requests: AdminPlayerRequests | null; shortlist: AdminShortlist | null; checkins: AdminCheckins | null;
  /** Issue #794: null or missing (no portal account, or a failed read): no card. Admins only. */ nextWindow?: AdminNextWindow | null;
  windows: readonly AdminWindowBlock[]; managed: { manager: PlayerManager | null } | null;
  /** Issue #503: whether the player is ticked for the activation Pilot; null or missing (a failed read): no card. Full page only. */ pilot?: { picked: boolean } | null;
  /** Issue #532: whether the player has the VSL only mark; false, null or missing: no card. Full page only. */ vslOnly?: boolean | null;
  /** Issue #795: who referred the player; null or missing (nobody, or a failed read): no card. Full page only. */ referral?: AdminReferral | null;
  /** Issue #250: `contactReadiness` (already checked for this user); null or missing: no card. */ readiness?: StaffReadiness | null; /** BUSINESS_TIME_ZONE, for the live time. */ zone?: string;
  /** Issue #702: the Shortlist form's part of the Shortlist card; null or missing (a failed read): the card shows the status line only. */ shortlistForm?: AdminShortlistForm | null;
  /** Issue #763: the Shortlist card's Level dropdown (admins); missing: the player has no GHL contact to save to. */ level?: PlayerLevels;
}): { slots: PlayerSlots; summaries: PlayerSummaries } {
  const { user, contactId, stage } = input, full = can(user, "players.list");
  const market = stage && can(user, "players.market") ? input.market : null;
  const requests = stage && can(user, "opportunities.manage") ? input.requests : null;
  const checkins = stage && can(user, "checkins.manage") ? input.checkins : null;
  const shortlist = stage ? input.shortlist : null;
  const windows = full && can(user, "players.windows") ? input.windows : [];
  const managed = full ? input.managed : null;
  // Issue #250: the full page only (admins); the server read already applied the approvals rule (admins and the closer who onboarded the player).
  const readiness = full ? input.readiness ?? null : null;
  // Issue #487: a migrated existing player's flag and date, on the status card and its summary (staff pages only).
  const migrated = stage?.migratedLiveAt ? migratedLiveLine(stage.migratedLiveAt, input.zone ?? "Asia/Manila") : null;
  // Issue #764: where an admin sets the level after a match refused for it: the Shortlist card's dropdown (#763), else Edit player. A portal-only player has no level to set.
  const levelHref = !full || !input.level ? undefined : shortlist ? shortlistNoticeHref(contactId) : `/players/${encodeURIComponent(contactId)}?edit=1`;
  const slots: PlayerSlots = {
    ...(stage && can(user, "players.stage") ? { stage: <PlayerStageCard contactId={contactId} stage={stage.stage} blocked={stage.blocked} migrated={migrated} /> } : {}),
    ...(market ? { market: <MarketAdminCard contactId={contactId} market={market} /> } : {}),
    // Issue #593: the card also shows the guarantee, Match to player, the declines and the presentation log. The decision on a decline is for `flags.manage` (admins).
    ...(requests ? { requests: <OpportunityRequestsAdminCard contactId={contactId} data={requests} canDecide={can(user, "flags.manage")} zone={input.zone} levelHref={levelHref} /> } : {}),
    ...(shortlist ? { shortlist: <ShortlistAdminCard contactId={contactId} data={shortlist} manage={full} form={input.shortlistForm} level={full ? input.level : undefined} /> } : {}),
    ...(checkins ? { checkins: <CheckinsAdminCard data={checkins} today={input.today} part="checkins" />, holds: <CheckinsAdminCard data={checkins} today={input.today} part="holds" /> } : {}),
    ...(windows.length > 0 ? { windows: <WindowsAdminCard contactId={contactId} blocks={[...windows]} /> } : {}),
    ...(full && can(user, "players.nextWindow") && input.nextWindow ? { nextWindow: <NextWindowAdminCard contactId={contactId} current={input.nextWindow} /> } : {}),
    ...(readiness ? { readiness: <StaffReadinessSummary view={readiness} zone={input.zone} /> } : {}),
    ...(full && input.vslOnly ? { vsl: <VslOnlyCard contactId={contactId} playerName={input.playerName} /> } : {}),
    ...(full && input.pilot ? { pilot: <LaunchPilotCard contactId={contactId} playerName={input.playerName} picked={input.pilot.picked} /> } : {}),
    ...(full && input.referral ? { referral: <ReferredByCard referral={input.referral} zone={input.zone} /> } : {}),
    ...(managed ? { manager: <PlayerManagerCard contactId={contactId} playerName={input.playerName} manager={managed.manager} /> } : {}),
  };
  const active = checkins ? checkins.holds.filter(hold => hold.active).length : 0;
  const summaries: PlayerSummaries = {
    ...(stage ? { stage: `Stage ${stage.stage.stage} of ${STAGE_TOTAL}: ${stage.blocked ? "Profile not live" : stageName(stage.stage.stage)}${migrated ? ` · ${migrated}` : ""}` } : {}),
    ...(requests ? { requests: requests.locked ? "Requests locked" : requests.pause.paused ? "Requests paused" : "Requests open" } : {}),
    ...(readiness ? { readiness: staffReadinessSummary(readiness) } : {}),
    ...(checkins ? { holds: active ? `${plural(active, "active hold")}` : "No holds" } : {}),
  };
  return { slots, summaries };
}
