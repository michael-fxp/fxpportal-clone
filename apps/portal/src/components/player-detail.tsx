"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { NavLink } from "./nav-link";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Alert, Avatar, Button, ClubCard, buttonClass, Card, DetailHeader, DetailHeaderAction, DetailHeaderDot, DetailHeaderMeta, Dropdown, EmptyState, FormField, Icon, FieldSheet, LinkText, findLinks, NextActionCard, Pagination, ProgressStepsPopover, SectionCard, SectionCards, StatusBadge, Tabs, Timeline } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { cvReviewFile, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { IntakeCollection, IntakeValue } from "@/lib/intake-fields";
import { journeyProgress } from "@/lib/onboarding-progress";
import { NEXT_ACTION_LOCKED, NOT_RECORDED, birthLabel, cardPosition, detailTab, detailTabs, eligibleCountries, eventDate, pathwayLabel, positionLabel, programBadge, relativeTime } from "@/lib/player-detail";
import type { ActivityEvent, DetailAudience, DetailTab, PlayerDetail as Detail } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABEL, activityTime } from "@/lib/activity-log";
import { manilaTime } from "@/lib/player-sync";
import { VIDEO_STATUS_LABEL } from "@/lib/video";
import { GUIDE_STAFF_LABEL, filmingGuideText } from "@/lib/filming-guide";
import { useCrumbTitle } from "./crumb-title";
import { CvAdminSummary, CvCard } from "./cv-card";
import { PaymentsCard } from "./payments-card";
import { PlayerEditModal } from "./player-edit-modal";
import { PlayerPartnersEditor } from "./player-partners-editor";
import { PlayerVideoBoard } from "./player-video-board";
import { PLAYER_ID_LABEL, PLAYER_ID_PENDING } from "@/lib/player-id";
import type { PlayerSlots, PlayerSummaries } from "./player-admin-slots";
import { STAFF_READINESS_TITLE } from "./staff-readiness";
import { BALANCE_PAID, BALANCE_UNKNOWN, dueText, euroText, ghlBalanceState, staffOwingLine } from "@/lib/ghl-balance";
import type { GhlBalance } from "@/lib/ghl-balance";

const playerIdLine = (id: string | null) => (id ? `${PLAYER_ID_LABEL} ${id}` : PLAYER_ID_PENDING);

/** How many events the Overview shows; the Activity tab shows all of them. */
export const RECENT_ACTIVITY = 5;
const tabsFor = (audience: DetailAudience) => detailTabs(audience).map(tab => ({ value: tab.value, label: tab.label }));

const missing = <span className="player-info__empty">{NOT_RECORDED}</span>;
const orMissing = (value: ReactNode) => (value === "" || value === null || value === undefined ? missing : value);
const timeline = (events: readonly ActivityEvent[], now: number, dmy = false): TimelineItem[] => events.map(event => ({ id: event.id, title: event.title, tone: event.tone, date: eventDate(event.at, undefined, dmy), dateTime: event.at, time: relativeTime(event.at, now) }));

/** How many events one page of the staff Activity tab shows (issue #275). */
export const ACTIVITY_PAGE = 20;
const ACTIVITY_TYPE_OPTIONS = [{ value: "", label: "All types" }, ...ACTIVITY_TYPES.map(type => ({ value: type, label: ACTIVITY_TYPE_LABEL[type] }))];

/**
 * The staff Activity tab (issue #275): every source in one list, newest first, with the time (DD/MM/YYYY HH:mm in the business time zone), who did it and a link to the
 * related page; filtered by type and paged. A link back to this same player page is left out. The player's own view keeps the plain timeline.
 */
export function ActivityLog({ events, now, zone = "Asia/Manila", contactId, titled = true }: { events: readonly ActivityEvent[]; now: number; zone?: string; contactId: string; /** Issue #394: false inside the Activity section card, whose header is the title. */ titled?: boolean }) {
  const [type, setType] = useState(""), [page, setPage] = useState(1);
  const shown = type ? events.filter(event => event.type === type) : events;
  const pages = Math.max(1, Math.ceil(shown.length / ACTIVITY_PAGE)), current = Math.min(page, pages), self = `/players/${encodeURIComponent(contactId)}`;
  const items: TimelineItem[] = shown.slice((current - 1) * ACTIVITY_PAGE, current * ACTIVITY_PAGE).map(event => ({
    id: event.id, title: event.title, tone: event.tone, date: activityTime(event.at, zone), dateTime: event.at, time: relativeTime(event.at, now),
    ...(event.actor ? { actor: event.actor } : {}), ...(event.href && event.href !== self ? { href: event.href } : {}),
  }));
  const body = (
    <>
      <div className={titled ? "player-activity__head" : "player-activity__head player-activity__head--filter"}>
        {titled && <h2 id="player-activity-all" className="section-title">Activity</h2>}
        <FormField label="Type"><Dropdown name="activityType" options={ACTIVITY_TYPE_OPTIONS} value={type} onChange={value => { setType(value); setPage(1); }} /></FormField>
      </div>
      <Timeline items={items} label="All activity" empty={type ? "No activity of this type." : "No recent activity."} />
      {pages > 1 && <Pagination page={current} pages={pages} onPageChange={setPage} />}
    </>
  );
  return titled ? <section aria-labelledby="player-activity-all" className="player-activity">{body}</section> : <div className="player-activity">{body}</div>;
}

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
 * For an admin the band's right edge holds Message (issue #266: opens the player's thread at `messagesHref`; disabled without a portal account), Edit (the Edit player modal) and Sync with GHL, with "Copied from GHL <time>" under them.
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
export function PlayerDetailView({ detail, now, tab: asked, onTabChange, audience = "admin", onCvChanged, onRefreshed, avatarSeed, editing: editingAtStart = false, identity = true, messagesHref, zone, playerId, slots = {}, summaries = {}, locked = false, closedAtStart = OVERVIEW_CLOSED }: { detail: Detail; now: number; tab: DetailTab; /** Issue #297: "00350", null (pending) or missing (the Shortlist is off: nothing shown). */ playerId?: string | null; onTabChange: (tab: DetailTab) => void; audience?: DetailAudience; onCvChanged?: () => void; onRefreshed?: () => void; avatarSeed?: string; editing?: boolean; /** Issue #266: the player's thread for the team; null or missing: no portal account. */ messagesHref?: string | null; /** Issue #232: false on Me, where the club card above leads; true shows the card's face (#384). The age, pathway and list line stays. */ identity?: boolean; /** BUSINESS_TIME_ZONE, for the Activity tab's times (issue #275). */ zone?: string; /** Issue #394: the admin cards for the section cards, built on the server. */ slots?: PlayerSlots; summaries?: PlayerSummaries; /** Issue #394: the Next Action's locked note. */ locked?: boolean; /** The section cards closed at first (the Stitch container card: the Overview's cards after Profile & Status). */ closedAtStart?: readonly string[] }) {
  const { player } = detail, admin = audience === "admin", tab = detailTab(asked, audience);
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
        badges={badge ? <StatusBadge tone={badge.tone}>{badge.label}</StatusBadge> : undefined}
        variant="card"
        actionsEnd={admin}
        actions={admin ? <div role="group" aria-label="Player actions" className="player-detail__actions">
          {messagesHref ? <DetailHeaderAction label="Message" icon="paper-plane" onClick={() => window.location.assign(messagesHref)} /> : <Soon label="Message" icon="paper-plane" why="The player has no portal account yet" />}
          <DetailHeaderAction label="Edit" icon="edit" disabled={!detail.edit} onClick={() => setEditing(true)} />
          <Button type="button" variant="secondary" size="small" icon="refresh" loading={syncing} disabled={detail.portalOnly} onClick={() => void sync()}>Sync with GHL</Button>
        </div> : undefined}
        actionsNote={admin && !detail.portalOnly ? <GhlCopied copiedAt={detail.copiedAt ?? null} /> : undefined}
      />}
      {/* Alerts go below the button that caused them: the sync and save results sit right under the header band. */}
      {admin && notice && <div className="player-detail__notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {/* Issue #414: the Next Action banner, full width under the header (and its alerts) on every staff tab. */}
      {admin && <NextAction detail={detail} locked={locked} onTabChange={onTabChange} />}
      {admin && editing && detail.edit && (
        <PlayerEditModal playerName={player.name} contactId={player.id} form={detail.edit} guardian={detail.guardian} onClose={() => setEditing(false)}
          onSaved={fields => { setEditing(false); setNotice({ tone: "success", text: `Saved: ${fields.join(", ")}.` }); onRefreshed?.(); }} />
      )}
      {admin ? (
        // Issue #394: no outer card; each section is a card of its own.
        <div className="player-detail__body player-detail__body--sections">
          <Tabs variant="folder" tabs={tabsFor(audience)} active={tab} onChange={value => onTabChange(detailTab(value, audience))} id="player-tabs" panelId="player-panel" label="Player sections" />
          <div id="player-panel" role="tabpanel" aria-labelledby={`player-tabs-tab-${tab}`} className="player-detail__panel">
            <AdminSections tab={tab} detail={detail} now={now} zone={zone} slots={slots} summaries={summaries} onTabChange={onTabChange} onRefreshed={onRefreshed} closed={closed} onClosedChange={setClosed} />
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
  const progress = journeyProgress({ status: detail.registration?.status ?? null, link: detail.registration?.linkState ?? null, cv: detail.cv?.status ?? null, video: detail.video?.status ?? null, ghlVideo: !!detail.player.videoUrl });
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

/** The player's details, on the Overview and beside the receipt on Payments. Issue #394: `titled={false}` inside a section card, whose header is the title. */
function PlayerInformation({ detail, audience, titled = true, grid = false }: { detail: Detail; audience: DetailAudience; titled?: boolean; /** The mockup's label-over-value grid in Profile & Status (issue #414: up to four columns). */ grid?: boolean }) {
  const { player, closer, payment, guardian } = detail;
  const rows: [string, ReactNode][] = [
    ["Date of Birth", orMissing(birthLabel(player.dateOfBirth, player.age, audience === "player"))],
    ["Position", orMissing(player.positions.map(positionLabel).join(", "))],
    ["Passport", orMissing(player.passportRegion)],
    // No source holds the current location yet (plan 0068).
    ["Current Location", missing],
    ["Pathway", pathwayLabel(player.window)],
    ["Payment Status", payment ? payment.label : <span className="player-info__empty">No payment record</span>],
    // Issue #501: the balance from GHL (FXP Total Price, Total Amount Paid, FXP Next Due Date), staff only. Empty fields: "Balance unknown" (treated as paid) for staff to fill.
    // Only a migrated player carries `balance` (server/player-detail.ts); a new-flow player shows their plan's Payment Status alone, as before #501.
    ...(audience === "admin" && player.balance ? balanceRows(player.balance) : []),
    ["Assigned Staff", closer ? <span className="player-info__person"><Avatar name={closer.name} size="sm" tone={2} />{closer.name}</span> : missing],
    ["Target Markets", orMissing(player.preferredCountries.join(", "))],
    // Plan 0073: what the player saved in Settings, read only. The player manages it there, so it is not repeated on their own Home.
    ...(audience === "admin" ? [["Guardian", guardian ? `${guardian.name} (${guardian.relationship}), ${guardian.email}, ${guardian.phone}` : missing] as [string, ReactNode]] : []),
    // Plan 0091: the player has no Assets tab, so its two link rows end the player's own Player Information.
    ...(audience === "player" ? assetRows(detail, false) : []),
  ];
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
function AdminSections({ tab, detail, now, zone, slots, summaries, onTabChange, onRefreshed, closed, onClosedChange }: {
  tab: DetailTab; detail: Detail; now: number; zone?: string; slots: PlayerSlots; summaries: PlayerSummaries; onTabChange: (tab: DetailTab) => void; onRefreshed?: () => void;
  closed: readonly string[]; onClosedChange: (closed: readonly string[]) => void;
}) {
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
      body: cardsOr([slots.market, slots.requests, slots.shortlist, slots.windows].map((card, index) => card && <div key={index} className="player-section__card">{card}</div>), "Nothing here yet: the player has no portal account.") },
    { value: "management", title: "Management & Operations", summary: summaries.holds, description: "Check-ins, profile holds, and assigned player manager.",
      // The Stitch container card: Check-ins and Manager side by side, Holds under them.
      body: slots.checkins || slots.manager || slots.pilot || slots.vsl || slots.holds ? <>
        {(slots.checkins || slots.manager || slots.pilot || slots.vsl) && <div className="player-ops">{[slots.checkins, slots.manager, slots.pilot, slots.vsl].map((card, index) => card && <div key={index} className="player-section__card">{card}</div>)}</div>}
        {slots.holds && <div className="player-section__card">{slots.holds}</div>}
      </> : none("Nothing here yet: the player has no portal account.") },
    // The Stitch container card: a "Latest events" line with View all (the Activity tab) above the compact feed.
    { value: "recent", title: "Recent Activity", summary: entries(detail.activity.length), description: "Latest portal, WhatsApp, and onboarding events.", body: <>
      <div className="player-recent__bar">
        <span className="player-recent__label">Latest events</span>
        {detail.activity.length > 0 && <Button type="button" variant="clear" size="small" onClick={() => onTabChange("activity")}>View all <Icon name="arrow-right" size={16} /></Button>}
      </div>
      <Timeline items={timeline(detail.activity.slice(0, RECENT_ACTIVITY), now)} label="Recent activity" />
    </> },
  ] : tab === "ghl" ? [ghlSection(detail.intake ?? [])]
    : tab === "assets" ? [
      { value: "assets", title: "Assets", description: "The CV, highlight video and Transfermarkt links, and where the CV is in its workflow.", body: <Assets detail={detail} zone={zone} /> },
      ...(detail.video ? [{ value: "video", title: "Video workflow", summary: VIDEO_STATUS_LABEL[detail.video.status], description: "The highlight video in the portal: its status and final link.", body: <VideoWorkflow video={detail.video} /> }] : []),
    ] : tab === "opportunities" ? [
      { value: "partners", title: "Partner access", summary: detail.player.partners.length ? `${detail.player.partners.length} partner${detail.player.partners.length === 1 ? "" : "s"}` : "No partners", description: "The partners recorded for this player.",
        body: <Opportunities detail={detail} editable={detail.player.list !== null} onSaved={onRefreshed} /> },
    ] : tab === "activity" ? [
      { value: "activity", title: "Activity", summary: entries(detail.activity.length), description: "Every event from the portal, payments, CV, video and the account, newest first.", body: <ActivityLog events={detail.activity} now={now} zone={zone} contactId={detail.player.id} titled={false} /> },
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
 * Plan 0076: GHL's video link wins; without one, a finished portal video's final link from D1 (`doneVideoUrl`). Nothing is written to GHL.
 * Issue #542: a GHL value shows as typed through `LinkText`, each link in it in place (`assetText`; `cvUrl`, `videoUrl` and `tmUrl` when it is not there).
 */
function assetRows(detail: Detail, withCv: boolean): [string, ReactNode][] {
  const { player, cv } = detail, typed = player.assetText;
  const text = (value: string | undefined, link: string) => (value ?? "").trim() || link;
  const shown = (value: string) => (value ? <LinkText text={value} /> : missing);
  const cvText = text(typed?.cv, player.cvUrl), video = text(typed?.video, player.videoUrl), tm = text(typed?.tm, player.tmUrl);
  const videoRow = !findLinks(video).length && detail.doneVideoUrl ? linkOrMissing(detail.doneVideoUrl, "Open video") : shown(video);
  return [...(withCv ? [["CV", cv?.status === "approved" ? linkOrMissing(cvReviewFile(player.id), "Open CV") : shown(cvText)] as [string, ReactNode]] : []), ["Highlight video", videoRow], ["Transfermarkt", shown(tm)]];
}

/** The admin's Assets tab: the link rows and the CV workflow, in the Assets section card (issue #394). The player's own Home has CV Upload and Video Highlights instead (plan 0091). */
function Assets({ detail, zone }: { detail: Detail; zone?: string }) {
  return (
    <div className="player-assets">
      <dl className="player-info">{assetRows(detail, true).map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        {/* Issue #228: when the player watched the filming guide (staff only; the player's own view never carries it). */}
        {detail.filmingGuide && <div><dt>{GUIDE_STAFF_LABEL}</dt><dd>{filmingGuideText(detail.filmingGuide, zone)}</dd></div>}
      </dl>
      <CvAdminSummary cv={detail.cv} contactId={detail.player.id} />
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

/** A file opens by its name; any other value is its text, with each link in it shown in place (issue #542). */
const intakeValue = (value: IntakeValue): ReactNode =>
  value?.href ? <a className="player-link" href={value.href} target="_blank" rel="noopener noreferrer">{value.text} <Icon name="external-link" size={16} /></a> : value?.text ? <LinkText text={value.text} /> : value?.text;

const SHARED_KEYS = ["First Name", "Last Name", "Phone", "Email", "Instagram Handle"];
const WIDE_GROUPS = new Set(["Playing evaluation"]);

/**
 * Plan 0086: the football intake field map as a field sheet, one collection at a time (only those the server built for this audience).
 * The shared contact keys show once above the groups; long free-text groups span the sheet. Missing values read "Not recorded".
 * Issue #394: the tab is GHL Details, in one section card whose summary counts the recorded fields.
 */
function ghlSection(collections: readonly IntakeCollection[]): Section {
  const rows = collections.flatMap(collection => collection.sections.flatMap(section => section.rows)), recorded = rows.filter(row => row.value).length;
  return { value: "ghl", title: "GHL fields", summary: rows.length ? `${recorded} of ${rows.length} recorded` : undefined, description: "The player's fields as GoHighLevel has them, one collection at a time.", body: <GhlDetails collections={collections} /> };
}

function GhlDetails({ collections }: { collections: readonly IntakeCollection[] }) {
  const rows = collections.flatMap(collection => collection.sections.flatMap(section => section.rows));
  const shared = SHARED_KEYS.map(label => ({ label, value: intakeValue(rows.find(row => row.label === label && row.value)?.value ?? null) }));
  const sheet = collections.map(collection => ({
    key: collection.key, title: collection.title, description: collection.subtitle.replace(/^\d+ fields · /, ""),
    groups: collection.sections.map(section => ({ title: section.title, wide: WIDE_GROUPS.has(section.title), rows: section.rows.filter(row => !SHARED_KEYS.includes(row.label)).map(row => ({ label: row.label, value: intakeValue(row.value) })) })).filter(group => group.rows.length),
  }));
  return (
    <section aria-labelledby="player-intake-title" className="player-intake">
      <h3 id="player-intake-title" className="sr-only">GHL Details</h3>
      <FieldSheet collections={sheet} shared={shared} emptyText={NOT_RECORDED} label="GHL Details collections" />
    </section>
  );
}

/** Issue #140: the player's partners from D1. An admin edits them here (a player on a Players list only), as on the Players table. */
function Opportunities({ detail, editable = false, onSaved }: { detail: Detail; editable?: boolean; onSaved?: () => void }) {
  const { partners } = detail.player, [editing, setEditing] = useState(false), [saved, setSaved] = useState<string[] | null>(null);
  const shown = saved ?? partners;
  return (
    <div className="player-partners-panel">
      {shown.length ? <ul className="ds-hub-chips player-partners">{shown.map(name => <li className="ds-hub-chip" key={name}>{name}</li>)}</ul> : <p className="muted">No partners recorded for this player.</p>}
      {editable && <Button variant="secondary" size="small" icon="edit" onClick={() => setEditing(true)}>Edit partners</Button>}
      {editing && <PlayerPartnersEditor contactId={detail.player.id} playerName={detail.player.name} onClose={() => setEditing(false)}
        onSaved={list => { setSaved(list.map(partner => partner.name)); setEditing(false); onSaved?.(); }} />}
    </div>
  );
}

function ComingSoon({ title }: { title: string }) {
  return <section aria-label={title}><EmptyState><Icon name="clock" size={22} /><p><strong>{title}</strong> is coming soon.</p></EmptyState></section>;
}

/** The page's client part: keeps the tab in `?tab=` (the browser's back button returns to the previous tab) and names the breadcrumb after the player. A player's own Home sets no title: the crumb stays Home. */
/** Issue #356: `?edit=1` (an Issues fix link) opens the Edit player modal at once, for an admin. */
export function PlayerDetail({ detail, now, audience = "admin", avatarSeed, identity = true, messagesHref, zone, playerId, slots, summaries, locked }: { detail: Detail; now: number; audience?: DetailAudience; avatarSeed?: string; identity?: boolean; messagesHref?: string | null; zone?: string; playerId?: string | null; /** Issue #394: the admin cards and their sections' summaries, built on the server, and the Next Action's locked note. */ slots?: PlayerSlots; summaries?: PlayerSummaries; locked?: boolean }) {
  const params = useSearchParams(), tab = detailTab(params.get("tab"), audience), router = useRouter();
  useCrumbTitle(audience === "admin" ? detail.player.name : "");
  function select(next: DetailTab) {
    if (next === tab) return;
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    window.history.pushState(null, "", `?${query}`);
  }
  return <PlayerDetailView detail={detail} now={now} tab={tab} onTabChange={select} audience={audience} editing={audience === "admin" && params.get("edit") === "1"} avatarSeed={avatarSeed} identity={identity} messagesHref={messagesHref} zone={zone} playerId={playerId} slots={slots} summaries={summaries} locked={locked} onCvChanged={() => router.refresh()} onRefreshed={() => router.refresh()} />;
}
