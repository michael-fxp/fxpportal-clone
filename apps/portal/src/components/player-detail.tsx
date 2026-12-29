"use client";
import { Fragment, useState } from "react";
import type { ReactNode } from "react";
import { NavLink } from "./nav-link";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Alert, Avatar, Button, ClubCard, buttonClass, Card, DetailHeader, DetailHeaderAction, DetailHeaderDot, DetailHeaderMeta, EmptyState, Icon, LinkText, findLinks, NextActionCard, ProgressStepsPopover, SectionCard, SectionCards, StatusBadge, Tabs, Timeline } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { cvReviewFile, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { IntakeCollection } from "@/lib/intake-fields";
import { journeyProgress } from "@/lib/onboarding-progress";
import { NEXT_ACTION_LOCKED, NOT_RECORDED, cardPosition, detailTab, detailTabs, eligibleCountries, eventDate, pathwayLabel, programBadge, relativeTime } from "@/lib/player-detail";
import type { ActivityEvent, DetailAudience, DetailTab, PlayerDetail as Detail } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { editTabFor } from "@/lib/player-edit";
import { sectionOf } from "@/lib/player-sections";
import { manilaTime } from "@/lib/player-sync";
import { VIDEO_STATUS_LABEL } from "@/lib/video";
import { GUIDE_STAFF_LABEL, filmingGuideText } from "@/lib/filming-guide";
import { useCrumbTitle } from "./crumb-title";
// Issue #538 (AC 7): the parts behind a click load on open (`next/dynamic`, see player-detail-parts.tsx); this file never imports them.
import { useDetailParts } from "./player-detail-parts";
import type { DetailParts as DetailPartsOf } from "./player-detail-parts";
import { PLAYER_ID_LABEL, PLAYER_ID_PENDING } from "@/lib/player-id";
import type { PlayerSlots, PlayerSummaries } from "./player-admin-slots";
import { STAFF_READINESS_TITLE } from "./staff-readiness";
import { BALANCE_PAID, BALANCE_UNKNOWN, dueText, euroText, ghlBalanceState, staffOwingLine } from "@/lib/ghl-balance";
import type { GhlBalance } from "@/lib/ghl-balance";
import { NO_CLIPS_YET, noClipsSince } from "@/lib/too-few-clips";

const playerIdLine = (id: string | null) => (id ? `${PLAYER_ID_LABEL} ${id}` : PLAYER_ID_PENDING);

/** How many events the Overview shows; the Activity tab shows all of them. */
export const RECENT_ACTIVITY = 5;
const tabsFor = (audience: DetailAudience) => detailTabs(audience).map(tab => ({ value: tab.value, label: tab.label }));

const missing = <span className="player-info__empty">{NOT_RECORDED}</span>;
const orMissing = (value: ReactNode) => (value === "" || value === null || value === undefined ? missing : value);
const timeline = (events: readonly ActivityEvent[], now: number, dmy = false): TimelineItem[] => events.map(event => ({ id: event.id, title: event.title, tone: event.tone, date: eventDate(event.at, undefined, dmy), dateTime: event.at, time: relativeTime(event.at, now) }));

/** A disabled icon-only header button with a tooltip saying why (plans 0068 and 0088; issue #266: Message needs the player's portal account; issue #414: icon only). */
function Soon({ label, icon, why = "Coming soon" }: { label: string; icon: "paper-plane"; why?: string }) {
  return <DetailHeaderAction label={label} icon={icon} tooltip={why} disabled />;
}

/**
 * Player Detail (plan 0068), admin only and read only: the header, six tabs and the Overview. `tab` and `onTabChange` come from `PlayerDetail`, which keeps the tab in `?tab=`;
 * this part has no router hooks, so the markup tests render it directly; `onCvChanged` is how the CV card asks for fresh data. `now` is the request time, so the relative times match between server and browser.
 * `audience="player"` is the player's My profile (plan 0073; the wizard took CV and video in issue #143): no back link, no Send Message or Edit, the player's profile tabs, a badge only when the player is in a list. The data was already made safe by `toPlayerView`.
 * Plan 0084: admins also get "Copied from GHL <time>" and Refresh from GHL; `onRefreshed` is how it asks for fresh data.
 * Plan 0088: the header band is back on top (it was removed on 9 Nov 2026): initials, the name as the h1, one "position • age" line, the flag with the passport region and the pathway, the badge.
 * My profile (`audience="player"`, issue #171 owner review) shows the same `PlayerIdentity` as the player shell: the avatar on the left, the name (the h1), every eligible-country flag
 * and the position with its mini pitch, from the same passport countries and positions; the age, pathway and list badge follow on one muted line, all in one player card.
 * For an admin the band's right edge holds Message (issue #266: opens the player's thread at `messagesHref`; disabled without a portal account), Edit (the Edit player modal; disabled for a portal-only player, which has no GHL contact to save to; the tooltip says why) and Sync with GHL, with "Copied from GHL <time>" under them.
 * Issue #394 (the Stitch layout, admins): one meta line under the name (pathway, where the record comes from, the Player ID) with the list chip under it; then on every tab the section cards
 * on the left and the Next Action card on the right (stacked below 768px, Next Action first). The open or closed cards are held here, above the tab panel, so they stay as they were
 * across tab changes. `slots` are the admin cards the server built (each only when its `can()` passes); `summaries` their section cards' status; `locked` adds the Next Action's locked note.
 * The Player Detail Stitch mockup (portal 0.118.0): the header is a surface card with the list chip beside the name, three separate outlined actions and the progress steps in a row
 * at its foot; the tabs are a folder tab on one card whose rows are the sections. On the Overview, Profile & Status holds Player Information (two columns) with the Next Action
 * card beside it; the other tabs keep the Next Action beside their sections.
 * Issue #413: the progress steps are a chip beside the name (`ProgressStepsPopover`) whose popover lists every stop, in place of the row at the card's foot.
 * Issue #250: on the Overview, a Window readiness card under Profile & Status (the player's score, rows, onboard-by and live time) when the server built its slot.
 * Issue #414 (the mockup): the meta line marks "Not in GHL" with a warning dot; Message and Edit are icon-only buttons with tooltips (Sync with GHL keeps its label); the Next Action
 * is one full-width banner under the header (and its alerts) on every tab, so the sections take the full width; Player Information is a label-over-value grid of up to four columns.
 */
export function PlayerDetailView({ detail, now, tab: asked, onTabChange, audience = "admin", onCvChanged, onRefreshed, avatarSeed, editing: editingAtStart = false, identity = true, messagesHref, zone, playerId, slots = {}, summaries = {}, locked = false, closedAtStart = OVERVIEW_CLOSED, activityHref }: { detail: Detail; /** Issue #538 (AC 7): where the staff activity feed is fetched when the Activity tab or the Recent Activity card opens; missing: `detail.activity` is shown. */ activityHref?: string; now: number; tab: DetailTab; /** Issue #297: "00350", null (pending) or missing (the Shortlist is off: nothing shown). */ playerId?: string | null; onTabChange: (tab: DetailTab) => void; audience?: DetailAudience; onCvChanged?: () => void; onRefreshed?: () => void; avatarSeed?: string; editing?: boolean; /** Issue #266: the player's thread for the team; null or missing: no portal account. */ messagesHref?: string | null; /** Issue #232: false on Me, where the club card above leads; true shows the card's face (#384). The age, pathway and list line stays. */ identity?: boolean; /** BUSINESS_TIME_ZONE, for the Activity tab's times (issue #275). */ zone?: string; /** Issue #394: the admin cards for the section cards, built on the server. */ slots?: PlayerSlots; summaries?: PlayerSummaries; /** Issue #394: the Next Action's locked note. */ locked?: boolean; /** The section cards closed at first (the Stitch container card: the Overview's cards after Profile & Status). */ closedAtStart?: readonly string[] }) {
  const { player } = detail, admin = audience === "admin", tab = detailTab(asked, audience), { PlayerEditModal, CvCard, PlayerVideoBoard } = useDetailParts();
  const [editing, setEditing] = useState(editingAtStart), [notice, setNotice] = useState<Notice>(null), [syncing, setSyncing] = useState(false);
  // Issue #394: the section cards a user closed, on any tab. Stitch container card (portal 0.118.0): on the Overview only Profile & Status starts open; every other card starts open.
  const [closed, setClosed] = useState<readonly string[]>(closedAtStart);
  async function sync() {
    setSyncing(true); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(player.id)}/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      if (!response.ok) throw new Error(await failureMessage(response, "The player could not be synced with GHL. Try again."));
      setNotice({ tone: "success", text: "Synced with GHL." });
      onRefreshed?.();
    } catch (failure) { setNotice({ tone: "error", text: failure instanceof Error ? failure.message : "The player could not be synced with GHL. Try again." }); }
    finally { setSyncing(false); }
  }
  const badge = admin || player.list ? programBadge(player) : null;
  const primaryCountry = eligibleCountries(player.passportCountry)[0];
  // Issue #394: one meta line, as in the Stitch reference. Position, age and passport are in Player Information. Issue #414: a warning dot before "Not in GHL".
  const idPart = playerId === undefined ? "" : ` · ${playerIdLine(playerId)}`;
  const metaLine = detail.portalOnly
    ? <span className="ds-detail-header__value">{`${pathwayLabel(player.window)} Pathway · Portal registration · `}<DetailHeaderDot tone="warning" />{`Not in GHL${idPart}`}</span>
    : `${pathwayLabel(player.window)} Pathway · GHL contact${idPart}`;
  return (
    <div className={admin ? "player-detail" : "player-detail ds-glass-backdrop"}>
      {!admin ? (
        <header className="player-detail__identity">
          {/* Issue #384: the club card's face when the full card could not be built (tag, portrait, name, meta line; no tiles, highlight or actions). */}
          {identity && <ClubCard face heading="How clubs see you" className="player-detail__card" nameAs="h1" name={player.name} position={cardPosition(player.positions)} emptyText={NOT_RECORDED}
            avatar={avatarSeed ? <Avatar name={player.name} seed={avatarSeed} art="player" className="ds-player-shell__journey-avatar" decorative /> : undefined}
            facts={[{ label: "Age", value: player.age === null ? "" : String(player.age) }, { label: "Nationality", value: primaryCountry?.name }]} />}
          <p className="player-detail__facts">
            {[player.age === null ? "" : `Age ${player.age}`, `${pathwayLabel(player.window)} Pathway`, playerId === undefined ? "" : playerIdLine(playerId)].filter(Boolean).join(" · ")}
            {badge && <span className="player-detail__badge"><StatusBadge tone={badge.tone}>{badge.label}</StatusBadge></span>}
          </p>
        </header>
      ) : <DetailHeader
        title={player.name}
        titleAside={<JourneyChip detail={detail} />}
        avatar={avatarSeed ? { name: player.name, seed: avatarSeed, art: "player" } : undefined}
        meta={[<DetailHeaderMeta key="meta">{metaLine}</DetailHeaderMeta>]}
        badges={(badge || detail.tooFewClipsAt) && <>
          {badge && <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge>}
          {/* Issue #822: on every tab, because the team contacts the player by hand. */}
          {detail.tooFewClipsAt && <StatusBadge tone="warning">{`${NO_CLIPS_YET} ${noClipsSince(detail.tooFewClipsAt, zone)}`}</StatusBadge>}
        </>}
        variant="card"
        actionsEnd={admin}
        actions={admin ? <div role="group" aria-label="Player actions" className="player-detail__actions">
          {messagesHref ? <DetailHeaderAction label="Message" icon="paper-plane" onClick={() => window.location.assign(messagesHref)} /> : <Soon label="Message" icon="paper-plane" why="The player has no portal account yet" />}
          <DetailHeaderAction label="Edit" icon="edit" tooltip={detail.edit ? undefined : "The player is not in GHL yet"} disabled={!detail.edit} onClick={() => setEditing(true)} />
          <Button type="button" variant="secondary" size="small" icon="refresh" loading={syncing} disabled={detail.portalOnly} onClick={() => void sync()}>Sync with GHL</Button>
        </div> : undefined}
        actionsNote={admin && !detail.portalOnly ? <GhlCopied copiedAt={detail.copiedAt ?? null} /> : undefined}
      />}
      {/* Alerts go below the button that caused them: the sync and save results sit right under the header band. */}
      {admin && notice && <div className="player-detail__notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {/* Issue #876: what matching lacks for a migrated player. A full load, not a client navigation: `?edit=1` opens Edit player only when the page starts. */}
      {admin && detail.matchGaps && <Alert tone="warning" title="Missing for opportunity matching">
        Roles that suit this player can stay hidden until these are set: {detail.matchGaps.map((gap, index) => <Fragment key={gap.code}>{index > 0 && ", "}<a className="link" href={gap.href}>{gap.label}</a></Fragment>)}.
      </Alert>}
      {/* Issue #414: the Next Action banner, full width under the header (and its alerts) on every staff tab. */}
      {admin && <NextAction detail={detail} locked={locked} onTabChange={onTabChange} />}
      {admin && editing && detail.edit && (
        <PlayerEditModal playerName={player.name} contactId={player.id} form={detail.edit} guardian={detail.guardian} initialTab={editTabFor(tab)} onClose={() => setEditing(false)} onPartlySaved={() => onRefreshed?.()}
          onSaved={fields => { setEditing(false); setNotice({ tone: "success", text: `Saved: ${fields.join(", ")}.` }); onRefreshed?.(); }} />
      )}
      {admin ? (
        // Issue #394: no outer card; each section is a card of its own.
        <div className="player-detail__body player-detail__body--sections">
          <Tabs variant="folder" tabs={tabsFor(audience)} active={tab} onChange={value => onTabChange(detailTab(value, audience))} id="player-tabs" panelId="player-panel" label="Player sections" />
          <div id="player-panel" role="tabpanel" aria-labelledby={`player-tabs-tab-${tab}`} className="player-detail__panel">
            <AdminSections tab={tab} detail={detail} now={now} zone={zone} slots={slots} summaries={summaries} onTabChange={onTabChange} closed={closed} onClosedChange={setClosed} activityHref={activityHref} />
          </div>
        </div>
      ) : (
        <Card className="player-detail__body">
          <Tabs variant="underline" tabs={tabsFor(audience)} active={tab} onChange={value => onTabChange(detailTab(value, audience))} id="player-tabs" panelId="player-panel" label="Player sections" />
          <div id="player-panel" role="tabpanel" aria-labelledby={`player-tabs-tab-${tab}`} className="player-detail__panel">
            {tab === "overview" && <Overview detail={detail} now={now} onTabChange={onTabChange} />}
            {/* Plan 0091: the player's own Home has CV Upload and Video Highlights where its Assets tab was. */}
            {tab === "cv" && <section aria-labelledby="player-cv-title" className="player-assets"><h2 id="player-cv-title" className="sr-only">CV Upload</h2><CvCard cv={detail.cv} oldLink={player.cvUrl} publicLink={detail.cv?.status === "approved" ? (detail.cv.portalFlow ? hostedCvPage(player.id) : publicCvPage(detail.cv.version ?? 1, player.id)) : ""} onChanged={onCvChanged} /></section>}
            {tab === "video" && <PlayerVideoBoard />}
            {tab === "activity" && <section aria-labelledby="player-activity-all"><h2 id="player-activity-all" className="section-title">Activity</h2><Timeline items={timeline(detail.activity, now, true)} label="All activity" /></section>}
          </div>
        </Card>
      )}
    </div>
  );
}

type Notice = { tone: "success" | "error"; text: string } | null;

/** Issue #413: the player journey as a chip beside the name; hover, focus or a click opens the list of every stop. Staff only; the player's own views keep their steps. */
function JourneyChip({ detail }: { detail: Detail }) {
  const progress = journeyProgress({ status: detail.registration?.status ?? null, link: detail.registration?.linkState ?? null, cv: detail.cv?.status ?? null, ...(detail.cv?.revisionBy ? { cvRevisionBy: detail.cv.revisionBy } : {}), video: detail.video?.status ?? null, ghlVideo: !!detail.player.videoUrl });
  return <ProgressStepsPopover steps={progress.steps} current={progress.current} states={progress.states} label="Onboarding progress" heading="Pathway" />;
}

/** Admin only (plan 0084): when the profile was copied from GHL into the portal. Before the first sync it is read from GHL live, which the line says. */
function GhlCopied({ copiedAt }: { copiedAt: string | null }) {
  return copiedAt ? <>Copied from GHL <time dateTime={copiedAt}>{manilaTime(copiedAt, true)}</time></> : <>Read live from GHL</>;
}

/** Issue #501: the staff Balance and Next due date rows. */
function balanceRows(balance: GhlBalance): [string, ReactNode][] {
  const state = ghlBalanceState(balance);
  const value = !state ? <span className="player-info__empty">{BALANCE_UNKNOWN}</span>
    : state.owingMinor > 0 ? <span className="player-info__owing">{staffOwingLine(state)}</span> : `${BALANCE_PAID} (${euroText(state.totalMinor)})`;
  return [["Balance", value], ["Next due date", state?.dueOn ? dueText(state.dueOn) : missing]];
}

/**
 * The rows the registry (lib/player-sections.ts) has no text for: drawn here. `undefined` leaves the row out (a Balance only a migrated player has).
 * Issue #501: the staff Balance and Next due date rows. Plan 0073: the Guardian is what the player saved in Settings, read only.
 */
const CUSTOM_ROWS: Record<string, (detail: Detail) => ReactNode | undefined> = {
  "Payment Status": ({ payment }) => (payment ? payment.label : <span className="player-info__empty">No payment record</span>),
  "Balance": ({ player }) => (player.balance ? balanceRows(player.balance)[0][1] : undefined),
  "Next due date": ({ player }) => (player.balance ? balanceRows(player.balance)[1][1] : undefined),
  "Assigned Staff": ({ closer }) => (closer ? <span className="player-info__person"><Avatar name={closer.name} size="sm" tone={2} />{closer.name}</span> : missing),
  "Guardian": ({ guardian }) => (guardian ? `${guardian.name} (${guardian.relationship}), ${guardian.email}, ${guardian.phone}` : missing),
};

/** The player's details, on the Overview and beside the receipt on Payments. Issue #394: `titled={false}` inside a section card, whose header is the title. */
function PlayerInformation({ detail, audience, titled = true, grid = false }: { detail: Detail; audience: DetailAudience; titled?: boolean; /** The mockup's label-over-value grid in Profile & Status (issue #414: up to four columns). */ grid?: boolean }) {
  // Issue #659: the rows, their order and who sees them come from the registry the Edit player modal reads too.
  const rows: [string, ReactNode][] = sectionOf("overview").rows.filter(row => !row.admin || audience === "admin").flatMap(row => {
    const value = row.text ? orMissing(row.text(detail, audience)) : CUSTOM_ROWS[row.label]?.(detail);
    return value === undefined ? [] : [[row.label, value] as [string, ReactNode]];
  });
  // Plan 0073: the player has no Assets tab, so its two link rows end the player's own Player Information.
  if (audience === "player") rows.push(...assetRows(detail, false));
  const list = <dl className={grid ? "player-info player-info--grid" : "player-info"}>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
  if (!titled) return list;
  return (
    <section className="player-overview__info" aria-labelledby="player-info-title">
      <h2 id="player-info-title" className="section-title">Player Information</h2>
      {list}
    </section>
  );
}

/** The player's own Overview (My profile): Player Information full width, then Recent Activity. Owner, 18 Nov: no Next Action; the wizard on Home says what is next. */
function Overview({ detail, now, onTabChange }: { detail: Detail; now: number; onTabChange: (tab: DetailTab) => void }) {
  return (
    <div className="player-overview player-overview--single">
      <PlayerInformation detail={detail} audience="player" />
      <section className="player-overview__activity" aria-labelledby="player-recent-title">
        <div className="player-overview__heading">
          <h2 id="player-recent-title" className="section-title">Recent Activity</h2>
          {detail.activity.length > RECENT_ACTIVITY && <Button type="button" variant="clear" size="small" onClick={() => onTabChange("activity")}>View all</Button>}
        </div>
        <Timeline items={timeline(detail.activity.slice(0, RECENT_ACTIVITY), now, true)} label="Recent activity" />
      </section>
    </div>
  );
}

/**
 * Issue #394: the staff Next Action, on every tab: `nextActionFor`'s task with its link or tab button, and the locked note while the player's work is not open yet.
 * Issue #414: one full-width banner under the header (the mockup), in place of the card beside the sections.
 */
function NextAction({ detail, locked, onTabChange }: { detail: Detail; locked: boolean; onTabChange: (tab: DetailTab) => void }) {
  const { nextAction } = detail, action = nextAction.action;
  const button = action?.href ? <NavLink className={buttonClass({ className: "player-next__button" })} href={action.href}>{action.label} <Icon name="arrow-right" size={18} /></NavLink>
    : action?.tab ? <Button type="button" className="player-next__button" onClick={() => onTabChange(action.tab!)}>{action.label} <Icon name="arrow-right" size={18} /></Button> : undefined;
  return <NextActionCard className="player-next" variant="banner" done={nextAction.kind === "none"} title={nextAction.title} description={nextAction.description} action={button} locked={locked ? NEXT_ACTION_LOCKED : undefined} />;
}

/** The Overview cards that start closed (the Stitch container card): Market & Opportunities, Management & Operations and Recent Activity. */
const OVERVIEW_CLOSED: readonly string[] = ["market", "management", "recent"];
type Section = { value: string; title: string; summary?: string; description: string; body: ReactNode };
const entries = (count: number) => (count === 1 ? "1 entry" : `${count} entries`);
const none = (text: string) => <p className="muted player-section__empty">{text}</p>;
/** The cards in a slot list, or a muted line when the server built none of them (no portal account, or a failed read). */
const cardsOr = (cards: ReactNode[], empty: string) => (cards.some(Boolean) ? <>{cards}</> : none(empty));

/**
 * Issue #394: the section cards of one staff tab, with the same data and actions the tab had before. Each card's `value` is its key in `closed`, so a card that shows on two tabs
 * (Player Information on Overview and Payments) is open or closed on both.
 */
function AdminSections({ tab, detail, now, zone, slots, summaries, onTabChange, closed, onClosedChange, activityHref }: {
  tab: DetailTab; detail: Detail; now: number; zone?: string; slots: PlayerSlots; summaries: PlayerSummaries; onTabChange: (tab: DetailTab) => void;
  closed: readonly string[]; onClosedChange: (closed: readonly string[]) => void; activityHref?: string;
}) {
  const { ActivityLog, GhlDetails, PaymentsCard, StaffActivity, StaffRecentActivity } = useDetailParts();
  const info: Section = { value: "info", title: "Player Information", description: "Details from GHL and the portal registration.", body: <PlayerInformation detail={detail} audience="admin" titled={false} /> };
  const sections: Section[] = tab === "overview" ? [
    // The mockup (issue #414): Player Information full width (up to four columns), then the stage card the admin sets. The Next Action is the banner above the tabs.
    { value: "profile", title: "Profile & Status", summary: summaries.stage, description: "The player's details and stage, which the player sees on their Home.", body: <>
      <div className="player-profile">
        <section className="player-profile__info" aria-labelledby="player-info-title">
          <h3 id="player-info-title" className="player-profile__title">Player Information</h3>
          <PlayerInformation detail={detail} audience="admin" titled={false} grid />
        </section>
      </div>
      {slots.stage ? <div className="player-section__card">{slots.stage}</div> : none(summaries.stage ?? "This player has no portal account yet, so there is no stage.")}
    </> },
    // Issue #250: the player's Window ready score, under Profile & Status (open at first), for a new-flow player only: no slot, no card.
    ...(slots.readiness ? [{ value: "readiness", title: STAFF_READINESS_TITLE, summary: summaries.readiness, description: "The score the player sees on their Home: the four parts, the onboard-by date and when the profile went live.",
      body: <div className="player-section__card">{slots.readiness}</div> }] : []),
    { value: "market", title: "Market & Opportunities", summary: summaries.requests, description: "What the player sees on their Market tab, their opportunity requests, Shortlist and windows.",
      body: cardsOr([slots.market, slots.requests, slots.shortlist, slots.windows, slots.nextWindow].map((card, index) => card && <div key={index} className="player-section__card">{card}</div>), "Nothing here yet: the player has no portal account.") },
    { value: "management", title: "Management & Operations", summary: summaries.holds, description: "Check-ins, profile holds, and assigned player manager.",
      // The Stitch container card: Check-ins and Manager side by side, Holds under them.
      body: slots.checkins || slots.manager || slots.pilot || slots.vsl || slots.referral || slots.holds ? <>
        {(slots.checkins || slots.manager || slots.pilot || slots.vsl || slots.referral) && <div className="player-ops">{[slots.checkins, slots.manager, slots.pilot, slots.vsl, slots.referral].map((card, index) => card && <div key={index} className="player-section__card">{card}</div>)}</div>}
        {slots.holds && <div className="player-section__card">{slots.holds}</div>}
      </> : none("Nothing here yet: the player has no portal account.") },
    // The Stitch container card: a "Latest events" line with View all (the Activity tab) above the compact feed.
    // Issue #538 (AC 7): with `activityHref` (the page), the events are fetched when the card opens (it starts closed).
    { value: "recent", title: "Recent Activity", summary: activityHref ? undefined : entries(detail.activity.length), description: "Latest portal, WhatsApp, and onboarding events.", body: activityHref
      ? <StaffRecentActivity href={activityHref} now={now} onViewAll={() => onTabChange("activity")} />
      : <>
        <div className="player-recent__bar">
          <span className="player-recent__label">Latest events</span>
          {detail.activity.length > 0 && <Button type="button" variant="clear" size="small" onClick={() => onTabChange("activity")}>View all <Icon name="arrow-right" size={16} /></Button>}
        </div>
        <Timeline items={timeline(detail.activity.slice(0, RECENT_ACTIVITY), now)} label="Recent activity" />
      </> },
  ] : tab === "ghl" ? [ghlSection(detail.intake ?? [], GhlDetails)]
    : tab === "assets" ? [
      { value: "assets", title: "Assets", description: "The CV, highlight video and Transfermarkt links, and where the CV is in its workflow.", body: <Assets detail={detail} zone={zone} /> },
      ...(detail.video ? [{ value: "video", title: "Video workflow", summary: VIDEO_STATUS_LABEL[detail.video.status], description: "The highlight video in the portal: its status and final link.", body: <VideoWorkflow video={detail.video} /> }] : []),
    ] : tab === "opportunities" ? [
      { value: "partners", title: "Partner access", summary: detail.player.partners.length ? `${detail.player.partners.length} partner${detail.player.partners.length === 1 ? "" : "s"}` : "No partners", description: "The partners recorded for this player.",
        body: <Opportunities detail={detail} /> },
    ] : tab === "activity" ? [
      { value: "activity", title: "Activity", summary: activityHref ? undefined : entries(detail.activity.length), description: "Every event from the portal, payments, CV, video and the account, newest first.",
        body: activityHref ? <StaffActivity href={activityHref} now={now} zone={zone} contactId={detail.player.id} /> : <ActivityLog events={detail.activity} now={now} zone={zone} contactId={detail.player.id} titled={false} /> },
    ] : tab === "social" ? [
      { value: "social", title: "Social Media", summary: "Coming soon", description: "The player's social media accounts.", body: <ComingSoon title="Social Media" /> },
    ] : tab === "payments" ? [
      { value: "payments", title: "Payments", summary: detail.payment?.label, description: "The program price, the payments recorded and what is left to pay.",
        body: detail.submission ? <div className="player-section__card"><PaymentsCard id={detail.submission.id} variant="view" /></div> : none("No payment record in the portal. Players onboarded before the portal have no registration here.") },
      info,
    ] : [];
  const keys = sections.map(section => section.value);
  return (
    <SectionCards variant="joined" value={keys.filter(key => !closed.includes(key))} onValueChange={open => onClosedChange([...closed.filter(key => !keys.includes(key)), ...keys.filter(key => !open.includes(key))])}>
      {sections.map(section => <SectionCard key={section.value} value={section.value} title={section.title} summary={section.summary} description={section.description}>{section.body}</SectionCard>)}
    </SectionCards>
  );
}

const linkOrMissing = (url: string, open: string) => (url ? <a className="player-link" href={url} target="_blank" rel="noopener noreferrer">{open} <Icon name="external-link" size={16} /></a> : missing);
/**
 * The asset link rows: label and value. The CV row is the admin's only (the player's CV is all in the CV card).
 * Plan 0075: for an admin an approved CV in D1 wins over the GHL link; until then the GHL link stays. Plan 0113: it opens the original (admins' file route), not the partner copy.
 * Issue #727: an anonymised player's CV says it was removed, with no link.
 * Plan 0076: GHL's video link wins; without one, a finished portal video's final link from D1 (`doneVideoUrl`). Nothing is written to GHL.
 * Issue #542: a GHL value shows as typed through `LinkText`, each link in it in place (`assetText`; `cvUrl`, `videoUrl` and `tmUrl` when it is not there).
 */
function assetRows(detail: Detail, withCv: boolean): [string, ReactNode][] {
  const { player, cv } = detail, typed = player.assetText;
  const text = (value: string | undefined, link: string) => (value ?? "").trim() || link;
  const shown = (value: string) => (value ? <LinkText text={value} /> : missing);
  const cvText = text(typed?.cv, player.cvUrl), video = text(typed?.video, player.videoUrl), tm = text(typed?.tm, player.tmUrl);
  const videoRow = !findLinks(video).length && detail.doneVideoUrl ? linkOrMissing(detail.doneVideoUrl, "Open video") : shown(video);
  const value: Record<string, ReactNode> = { "CV": detail.cvRemoved ? <span className="player-info__empty">CV removed</span> : cv?.status === "approved" ? linkOrMissing(cvReviewFile(player.id), "Open CV") : shown(cvText), "Highlight video": videoRow, "Transfermarkt": shown(tm) };
  return sectionOf("assets").rows.filter(row => withCv || row.label !== "CV").map(row => [row.label, value[row.label]]);
}

/** The admin's Assets tab: the link rows and the CV workflow, in the Assets section card (issue #394). The player's own Home has CV Upload and Video Highlights instead (plan 0091). */
function Assets({ detail, zone }: { detail: Detail; zone?: string }) {
  const { CvAdminSummary } = useDetailParts();
  return (
    <div className="player-assets">
      <dl className="player-info">{assetRows(detail, true).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {/* Issue #228: when the player watched the filming guide (staff only; the player's own view never carries it). */}
        {detail.filmingGuide && <div><dt>{GUIDE_STAFF_LABEL}</dt><dd>{filmingGuideText(detail.filmingGuide, zone)}</dd></div>}
      </dl>
      <CvAdminSummary cv={detail.cv} contactId={detail.player.id} removed={detail.cvRemoved} />
    </div>
  );
}

/** Plan 0076: read only, for staff, in its own section card (issue #394). The status and final link come from D1, at any status; the Highlight video row takes a D1 link only once the video is done. */
function VideoWorkflow({ video }: { video: NonNullable<Detail["video"]> }) {
  return (
    <dl className="player-info">
      <div><dt>Status</dt><dd>{VIDEO_STATUS_LABEL[video.status]}</dd></div>
      <div><dt>Final video</dt><dd>{video.finalUrl ? <a className="player-link" href={video.finalUrl} target="_blank" rel="noopener noreferrer">Open final video <Icon name="external-link" size={16} /></a> : missing}</dd></div>
    </dl>
  );
}

/**
 * Plan 0086: the football intake field map as a field sheet, one collection at a time (only those the server built for this audience).
 * The shared contact keys show once above the groups; long free-text groups span the sheet. Missing values read "Not recorded".
 * Issue #394: the tab is GHL Details, in one section card whose summary counts the recorded fields.
 */
function ghlSection(collections: readonly IntakeCollection[], GhlDetails: DetailPartsOf["GhlDetails"]): Section {
  const rows = collections.flatMap(collection => collection.sections.flatMap(section => section.rows)), recorded = rows.filter(row => row.value).length;
  return { value: "ghl", title: "GHL fields", summary: rows.length ? `${recorded} of ${rows.length} recorded` : undefined, description: "The player's fields as GoHighLevel has them, one collection at a time.", body: <GhlDetails collections={collections} /> };
}

/** Issue #140: the player's partners from D1. Issue #659: an admin edits them in the Edit player modal (the header's Edit, on its Opportunities tab), so there is no button here. */
function Opportunities({ detail }: { detail: Detail }) {
  const { partners } = detail.player;
  return (
    <div className="player-partners-panel">
      {partners.length ? <ul className="ds-hub-chips player-partners">{partners.map(name => <li className="ds-hub-chip" key={name}>{name}</li>)}</ul> : <p className="muted">No partners recorded for this player.</p>}
    </div>
  );
}

function ComingSoon({ title }: { title: string }) {
  return <section aria-label={title}><EmptyState><Icon name="clock" size={22} /><p><strong>{title}</strong> is coming soon.</p></EmptyState></section>;
}

/** The page's client part: keeps the tab in `?tab=` (the browser's back button returns to the previous tab) and names the breadcrumb after the player. A player's own Home sets no title: the crumb stays Home. */
/** Issue #356: `?edit=1` (an Issues fix link) opens the Edit player modal at once, for an admin. */
export function PlayerDetail({ detail, now, audience = "admin", avatarSeed, identity = true, messagesHref, zone, playerId, slots, summaries, locked, activityHref }: { detail: Detail; activityHref?: string; now: number; audience?: DetailAudience; avatarSeed?: string; identity?: boolean; messagesHref?: string | null; zone?: string; playerId?: string | null; /** Issue #394: the admin cards and their sections' summaries, built on the server, and the Next Action's locked note. */ slots?: PlayerSlots; summaries?: PlayerSummaries; locked?: boolean }) {
  const params = useSearchParams(), tab = detailTab(params.get("tab"), audience), router = useRouter();
  useCrumbTitle(audience === "admin" ? detail.player.name : "");
  function select(next: DetailTab) {
    if (next === tab) return;
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    window.history.pushState(null, "", `?${query}`);
  }
  // Issue #702: the bell notice of a first Shortlist form opens `?open=shortlist#shortlist`: the Market & Opportunities card starts open, so the Shortlist card is in view. Issue #862: `?open=requests` does the same for the opportunity requests.
  const closedAtStart = ["shortlist", "requests"].includes(params.get("open") ?? "") ? OVERVIEW_CLOSED.filter(key => key !== "market") : OVERVIEW_CLOSED;
  return <PlayerDetailView detail={detail} now={now} tab={tab} onTabChange={select} audience={audience} closedAtStart={closedAtStart} editing={audience === "admin" && params.get("edit") === "1"} avatarSeed={avatarSeed} identity={identity} messagesHref={messagesHref} zone={zone} playerId={playerId} slots={slots} summaries={summaries} locked={locked} activityHref={activityHref} onCvChanged={() => router.refresh()} onRefreshed={() => router.refresh()} />;
}
