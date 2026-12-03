"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRouter } from "@/lib/router";
import { Alert, Avatar, Button, ButtonGroup, ClubCard, ButtonGroupItem, buttonClass, Card, DetailColumns, DetailHeader, DetailHeaderMeta, Dropdown, EmptyState, FormField, Icon, FieldSheet, Item, Pagination, StatusBadge, Tabs, Timeline, Tooltip } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { cvReviewFile, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { IntakeCollection, IntakeValue } from "@/lib/intake-fields";
import { journeyProgress } from "@/lib/onboarding-progress";
import { OnboardingSteps } from "./onboarding-steps";
import { NOT_RECORDED, birthLabel, cardPosition, detailTab, detailTabs, eligibleCountries, eventDate, flagEmoji, pathwayLabel, positionLabel, programBadge, relativeTime } from "@/lib/player-detail";
import type { ActivityEvent, DetailAudience, DetailTab, PlayerDetail as Detail } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { ACTIVITY_TYPES, ACTIVITY_TYPE_LABEL, activityTime } from "@/lib/activity-log";
import { manilaTime } from "@/lib/player-sync";
import { VIDEO_STATUS_LABEL } from "@/lib/video";
import { useCrumbTitle } from "./crumb-title";
import { CvAdminSummary, CvCard } from "./cv-card";
import { PaymentsCard } from "./payments-card";
import { PlayerEditModal } from "./player-edit-modal";
import { PlayerPartnersEditor } from "./player-partners-editor";
import { PlayerVideoBoard } from "./player-video-board";
import { PLAYER_ID_LABEL, PLAYER_ID_PENDING } from "@/lib/player-id";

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
export function ActivityLog({ events, now, zone = "Asia/Manila", contactId }: { events: readonly ActivityEvent[]; now: number; zone?: string; contactId: string }) {
  const [type, setType] = useState(""), [page, setPage] = useState(1);
  const shown = type ? events.filter(event => event.type === type) : events;
  const pages = Math.max(1, Math.ceil(shown.length / ACTIVITY_PAGE)), current = Math.min(page, pages), self = `/players/${encodeURIComponent(contactId)}`;
  const items: TimelineItem[] = shown.slice((current - 1) * ACTIVITY_PAGE, current * ACTIVITY_PAGE).map(event => ({
    id: event.id, title: event.title, tone: event.tone, date: activityTime(event.at, zone), dateTime: event.at, time: relativeTime(event.at, now),
    ...(event.actor ? { actor: event.actor } : {}), ...(event.href && event.href !== self ? { href: event.href } : {}),
  }));
  return (
    <section aria-labelledby="player-activity-all" className="player-activity">
      <div className="player-activity__head">
        <h2 id="player-activity-all" className="section-title">Activity</h2>
        <FormField label="Type"><Dropdown name="activityType" options={ACTIVITY_TYPE_OPTIONS} value={type} onChange={value => { setType(value); setPage(1); }} /></FormField>
      </div>
      <Timeline items={items} label="All activity" empty={type ? "No activity of this type." : "No recent activity."} />
      {pages > 1 && <Pagination page={current} pages={pages} onPageChange={setPage} />}
    </section>
  );
}

/** A disabled header button with a tooltip saying why (plans 0068 and 0088; issue #266: Message needs the player's portal account). */
function Soon({ label, icon, why = "Coming soon" }: { label: string; icon: "paper-plane"; why?: string }) {
  return <Tooltip content={why}><ButtonGroupItem disabled icon={icon}>{label}</ButtonGroupItem></Tooltip>;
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
 */
export function PlayerDetailView({ detail, now, tab: asked, onTabChange, audience = "admin", onCvChanged, onRefreshed, avatarSeed, editing: editingAtStart = false, identity = true, messagesHref, zone, playerId }: { detail: Detail; now: number; tab: DetailTab; /** Issue #297: "00350", null (pending) or missing (the Shortlist is off: nothing shown). */ playerId?: string | null; onTabChange: (tab: DetailTab) => void; audience?: DetailAudience; onCvChanged?: () => void; onRefreshed?: () => void; avatarSeed?: string; editing?: boolean; /** Issue #266: the player's thread for the team; null or missing: no portal account. */ messagesHref?: string | null; /** Issue #232: false on Me, where the club card above leads; true shows the card's face (#384). The age, pathway and list line stays. */ identity?: boolean; /** BUSINESS_TIME_ZONE, for the Activity tab's times (issue #275). */ zone?: string }) {
  const { player } = detail, admin = audience === "admin", tab = detailTab(asked, audience);
  const [editing, setEditing] = useState(editingAtStart), [notice, setNotice] = useState<Notice>(null), [syncing, setSyncing] = useState(false);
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
  const country = player.passportCountry[0] ?? "", flag = country ? flagEmoji(country) : "";
  const primaryCountry = eligibleCountries(player.passportCountry)[0];
  // One part, joined with a bullet (plan 0088, acceptance 1); a missing position or age leaves the other alone, with no bullet.
  const headline = [player.positions.join(" / "), player.age === null ? "" : `Age ${player.age}`].filter(Boolean).join(" • ");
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
        avatar={avatarSeed ? { name: player.name, seed: avatarSeed, art: "player" } : undefined}
        meta={[
          // The status badge sits at the end of the position and age line, so the header keeps the reference's height.
          <>
            <DetailHeaderMeta>{headline || "Position and age not recorded"}</DetailHeaderMeta>
            {badge && <span className="player-detail__badge"><StatusBadge tone={badge.tone}>{badge.label}</StatusBadge></span>}
          </>,
          <>
            <DetailHeaderMeta>{flag ? <span className="player-flag" role="img" aria-label={country}>{flag}</span> : country ? <Icon name="flag" size={16} /> : null}{player.passportRegion || "Passport not recorded"}</DetailHeaderMeta>
            <DetailHeaderMeta>{pathwayLabel(player.window)} Pathway</DetailHeaderMeta>
            {playerId !== undefined && <DetailHeaderMeta><Icon name="membership" size={16} />{playerIdLine(playerId)}</DetailHeaderMeta>}
          </>,
        ]}
        actionsEnd={admin}
        actions={admin ? <ButtonGroup label="Player actions" stack>
          {messagesHref ? <ButtonGroupItem icon="paper-plane" onClick={() => window.location.assign(messagesHref)}>Message</ButtonGroupItem> : <Soon label="Message" icon="paper-plane" why="The player has no portal account yet" />}
          <ButtonGroupItem icon="edit" disabled={!detail.edit} onClick={() => setEditing(true)}>Edit</ButtonGroupItem>
          <ButtonGroupItem icon="refresh" loading={syncing} disabled={detail.portalOnly} onClick={() => void sync()}>Sync with GHL</ButtonGroupItem>
        </ButtonGroup> : undefined}
        actionsNote={admin ? (detail.portalOnly ? <>From the portal registration: not in GHL</> : <GhlCopied copiedAt={detail.copiedAt ?? null} />) : undefined}
      />}
      {/* Alerts go below the button that caused them: the sync and save results sit right under the header band. */}
      {admin && notice && <div className="player-detail__notice"><Alert tone={notice.tone}>{notice.text}</Alert></div>}
      {admin && editing && detail.edit && (
        <PlayerEditModal playerName={player.name} contactId={player.id} form={detail.edit} guardian={detail.guardian} onClose={() => setEditing(false)}
          onSaved={fields => { setEditing(false); setNotice({ tone: "success", text: `Saved: ${fields.join(", ")}.` }); onRefreshed?.(); }} />
      )}
      {admin && <OnboardingSteps progress={journeyProgress({ status: detail.registration?.status ?? null, link: detail.registration?.linkState ?? null, cv: detail.cv?.status ?? null, video: detail.video?.status ?? null, ghlVideo: !!player.videoUrl })} />}
      <Card className="player-detail__body">
        <Tabs variant="underline" tabs={tabsFor(audience)} active={tab} onChange={value => onTabChange(detailTab(value, audience))} id="player-tabs" panelId="player-panel" label="Player sections" />
        <div id="player-panel" role="tabpanel" aria-labelledby={`player-tabs-tab-${tab}`} className="player-detail__panel">
          {tab === "overview" && <Overview detail={detail} now={now} onTabChange={onTabChange} audience={audience} />}
          {tab === "intake" && <Intake collections={detail.intake ?? []} />}
          {tab === "assets" && <Assets detail={detail} />}
          {/* Plan 0091: the player's own Home has CV Upload and Video Highlights where its Assets tab was. */}
          {tab === "cv" && <section aria-labelledby="player-cv-title" className="player-assets"><h2 id="player-cv-title" className="sr-only">CV Upload</h2><CvCard cv={detail.cv} oldLink={player.cvUrl} publicLink={detail.cv?.status === "approved" ? (detail.cv.portalFlow ? hostedCvPage(player.id) : publicCvPage(detail.cv.version ?? 1, player.id)) : ""} onChanged={onCvChanged} /></section>}
          {tab === "video" && <PlayerVideoBoard />}
          {tab === "opportunities" && <Opportunities detail={detail} editable={admin && detail.player.list !== null} onSaved={onRefreshed} />}
          {tab === "activity" && (admin ? <ActivityLog events={detail.activity} now={now} zone={zone} contactId={player.id} /> : <section aria-labelledby="player-activity-all"><h2 id="player-activity-all" className="section-title">Activity</h2><Timeline items={timeline(detail.activity, now, !admin)} label="All activity" /></section>)}
          {tab === "social" && <ComingSoon title="Social Media" />}
          {tab === "payments" && <Payments detail={detail} audience={audience} />}
        </div>
      </Card>
    </div>
  );
}

type Notice = { tone: "success" | "error"; text: string } | null;

/** Admin only (plan 0084): when the profile was copied from GHL into the portal. Before the first sync it is read from GHL live, which the line says. */
function GhlCopied({ copiedAt }: { copiedAt: string | null }) {
  return copiedAt ? <>Copied from GHL <time dateTime={copiedAt}>{manilaTime(copiedAt, true)}</time></> : <>Read live from GHL</>;
}

/** The player's details, on the Overview and beside the receipt on Payments. */
function PlayerInformation({ detail, audience }: { detail: Detail; audience: DetailAudience }) {
  const { player, closer, payment, guardian } = detail;
  const rows: [string, ReactNode][] = [
    ["Date of Birth", orMissing(birthLabel(player.dateOfBirth, player.age, audience === "player"))],
    ["Position", orMissing(player.positions.map(positionLabel).join(", "))],
    ["Passport", orMissing(player.passportRegion)],
    // No source holds the current location yet (plan 0068).
    ["Current Location", missing],
    ["Pathway", pathwayLabel(player.window)],
    ["Payment Status", payment ? payment.label : <span className="player-info__empty">No payment record</span>],
    ["Assigned Staff", closer ? <span className="player-info__person"><Avatar name={closer.name} size="sm" tone={2} />{closer.name}</span> : missing],
    ["Target Markets", orMissing(player.preferredCountries.join(", "))],
    // Plan 0073: what the player saved in Settings, read only. The player manages it there, so it is not repeated on their own Home.
    ...(audience === "admin" ? [["Guardian", guardian ? `${guardian.name} (${guardian.relationship}), ${guardian.email}, ${guardian.phone}` : missing] as [string, ReactNode]] : []),
    // Plan 0091: the player has no Assets tab, so its two link rows end the player's own Player Information.
    ...(audience === "player" ? assetLinks(detail, false).map(([label, url, open]) => [label, linkOrMissing(url, open)] as [string, ReactNode]) : []),
  ];
  return (
    <section className="player-overview__info" aria-labelledby="player-info-title">
      <h2 id="player-info-title" className="section-title">Player Information</h2>
      <dl className="player-info">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

function Overview({ detail, now, onTabChange, audience }: { detail: Detail; now: number; onTabChange: (tab: DetailTab) => void; audience: DetailAudience }) {
  const { nextAction } = detail, done = nextAction.kind === "none", player = audience === "player";
  return (
    // Owner, 18 Nov: a player's My profile has no Next Action (the wizard on Home says what is next), so Player Information takes the full width.
    <div className={player ? "player-overview player-overview--single" : "player-overview"}>
      <PlayerInformation detail={detail} audience={audience} />
      {!player && <section className="player-overview__next" aria-labelledby="player-next-title">
        <h2 id="player-next-title" className="section-title">Next Action</h2>
        <div className={done ? "player-next is-done" : "player-next"}>
          <Item tone={done ? "success" : "warning"} icon={done ? "check-circle" : "clock"} title={nextAction.title} description={nextAction.description} />
          {nextAction.action?.href && <Link className={buttonClass({ className: "player-next__button" })} href={nextAction.action.href}>{nextAction.action.label} <Icon name="arrow-right" size={18} /></Link>}
          {nextAction.action?.tab && <Button type="button" className="player-next__button" onClick={() => onTabChange(nextAction.action!.tab!)}>{nextAction.action.label} <Icon name="arrow-right" size={18} /></Button>}
        </div>
      </section>}
      <section className="player-overview__activity" aria-labelledby="player-recent-title">
        <div className="player-overview__heading">
          <h2 id="player-recent-title" className="section-title">Recent Activity</h2>
          {detail.activity.length > RECENT_ACTIVITY && <Button type="button" variant="clear" size="small" onClick={() => onTabChange("activity")}>View all</Button>}
        </div>
        <Timeline items={timeline(detail.activity.slice(0, RECENT_ACTIVITY), now, audience === "player")} label="Recent activity" />
      </section>
    </div>
  );
}

const linkOrMissing = (url: string, open: string) => (url ? <a className="player-link" href={url} target="_blank" rel="noopener noreferrer">{open} <Icon name="external-link" size={16} /></a> : missing);
/**
 * The asset link rows: label, link, the link's words. The CV row is the admin's only (the player's CV is all in the CV card).
 * Plan 0075: for an admin an approved CV in D1 wins over the GHL link; until then the GHL link stays. Plan 0113: it opens the original (admins' file route), not the partner copy.
 * Plan 0076: GHL's video link wins; without one, a finished portal video's final link from D1 (`doneVideoUrl`). Nothing is written to GHL.
 */
function assetLinks(detail: Detail, withCv: boolean): [string, string, string][] {
  const { player, cv } = detail, cvLink = cv?.status === "approved" ? cvReviewFile(player.id) : player.cvUrl;
  return [...(withCv ? [["CV", cvLink, "Open CV"] as [string, string, string]] : []), ["Highlight video", player.videoUrl || detail.doneVideoUrl || "", "Open video"], ["Transfermarkt", player.tmUrl, "Open Transfermarkt"]];
}

/** The admin's Assets tab. The player's own Home has CV Upload and Video Highlights instead (plan 0091). */
function Assets({ detail }: { detail: Detail }) {
  const { cv, video } = detail;
  return (
    <section aria-labelledby="player-assets-title" className="player-assets">
      <h2 id="player-assets-title" className="section-title">Assets</h2>
      <dl className="player-info">{assetLinks(detail, true).map(([label, url, open]) => <div key={label}><dt>{label}</dt><dd>{linkOrMissing(url, open)}</dd></div>)}</dl>
      <CvAdminSummary cv={cv} />
      {/* Plan 0076: read only, for staff. The status and final link come from D1, at any status; the Highlight video row above takes a D1 link only once the video is done. */}
      {video && (
        <>
          <h3 className="section-title">Video workflow</h3>
          <dl className="player-info">
            <div><dt>Status</dt><dd>{VIDEO_STATUS_LABEL[video.status]}</dd></div>
            <div><dt>Final video</dt><dd>{video.finalUrl ? <a className="player-link" href={video.finalUrl} target="_blank" rel="noopener noreferrer">Open final video <Icon name="external-link" size={16} /></a> : missing}</dd></div>
          </dl>
        </>
      )}
    </section>
  );
}

const intakeValue = (value: IntakeValue): ReactNode =>
  value?.href ? <a className="player-link" href={value.href} target="_blank" rel="noopener noreferrer">{value.text} <Icon name="external-link" size={16} /></a> : value?.text;

const SHARED_KEYS = ["First Name", "Last Name", "Phone", "Email", "Instagram Handle"];
const WIDE_GROUPS = new Set(["Playing evaluation"]);

/**
 * Plan 0086: the football intake field map as a field sheet, one collection at a time (only those the server built for this audience).
 * The shared contact keys show once above the groups; long free-text groups span the sheet. Missing values read "Not recorded".
 */
function Intake({ collections }: { collections: readonly IntakeCollection[] }) {
  const rows = collections.flatMap(collection => collection.sections.flatMap(section => section.rows));
  const shared = SHARED_KEYS.map(label => ({ label, value: intakeValue(rows.find(row => row.label === label && row.value)?.value ?? null) }));
  const sheet = collections.map(collection => ({
    key: collection.key, title: collection.title, description: collection.subtitle.replace(/^\d+ fields · /, ""),
    groups: collection.sections.map(section => ({ title: section.title, wide: WIDE_GROUPS.has(section.title), rows: section.rows.filter(row => !SHARED_KEYS.includes(row.label)).map(row => ({ label: row.label, value: intakeValue(row.value) })) })).filter(group => group.rows.length),
  }));
  return (
    <section aria-labelledby="player-intake-title" className="player-intake">
      <h2 id="player-intake-title" className="sr-only">Intake</h2>
      <FieldSheet collections={sheet} shared={shared} emptyText={NOT_RECORDED} label="Intake collections" />
    </section>
  );
}

/** Issue #140: the player's partners from D1. An admin edits them here (a player on a Players list only), as on the Players table. */
function Opportunities({ detail, editable = false, onSaved }: { detail: Detail; editable?: boolean; onSaved?: () => void }) {
  const { partners } = detail.player, [editing, setEditing] = useState(false), [saved, setSaved] = useState<string[] | null>(null);
  const shown = saved ?? partners;
  return (
    <section aria-labelledby="player-partners-title">
      <h2 id="player-partners-title" className="section-title">Partner access</h2>
      {shown.length ? <ul className="ds-hub-chips player-partners">{shown.map(name => <li className="ds-hub-chip" key={name}>{name}</li>)}</ul> : <p className="muted">No partners recorded for this player.</p>}
      {editable && <Button variant="secondary" size="small" icon="edit" onClick={() => setEditing(true)}>Edit partners</Button>}
      {editing && <PlayerPartnersEditor contactId={detail.player.id} playerName={detail.player.name} onClose={() => setEditing(false)}
        onSaved={list => { setSaved(list.map(partner => partner.name)); setEditing(false); onSaved?.(); }} />}
    </section>
  );
}

function Payments({ detail, audience }: { detail: Detail; audience: DetailAudience }) {
  if (!detail.submission) return <section aria-labelledby="player-payments-title"><h2 id="player-payments-title" className="section-title">Payments</h2><p className="muted">No payment record in the portal. Players onboarded before the portal have no registration here.</p></section>;
  return <DetailColumns aside={<PaymentsCard id={detail.submission.id} variant="view" />}><PlayerInformation detail={detail} audience={audience} /></DetailColumns>;
}

function ComingSoon({ title }: { title: string }) {
  return <section aria-label={title}><EmptyState><Icon name="clock" size={22} /><p><strong>{title}</strong> is coming soon.</p></EmptyState></section>;
}

/** The page's client part: keeps the tab in `?tab=` (the browser's back button returns to the previous tab) and names the breadcrumb after the player. A player's own Home sets no title: the crumb stays Home. */
/** Issue #356: `?edit=1` (an Issues fix link) opens the Edit player modal at once, for an admin. */
export function PlayerDetail({ detail, now, audience = "admin", avatarSeed, identity = true, messagesHref, zone, playerId }: { detail: Detail; now: number; audience?: DetailAudience; avatarSeed?: string; identity?: boolean; messagesHref?: string | null; zone?: string; playerId?: string | null }) {
  const params = useSearchParams(), tab = detailTab(params.get("tab"), audience), router = useRouter();
  useCrumbTitle(audience === "admin" ? detail.player.name : "");
  function select(next: DetailTab) {
    if (next === tab) return;
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    window.history.pushState(null, "", `?${query}`);
  }
  return <PlayerDetailView detail={detail} now={now} tab={tab} onTabChange={select} audience={audience} editing={audience === "admin" && params.get("edit") === "1"} avatarSeed={avatarSeed} identity={identity} messagesHref={messagesHref} zone={zone} playerId={playerId} onCvChanged={() => router.refresh()} onRefreshed={() => router.refresh()} />;
}
