"use client";
import type { ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Avatar, Button, buttonClass, Card, DetailColumns, DetailHeader, DetailHeaderMeta, EmptyState, Icon, Item, StatusBadge, Tabs, Timeline, Tooltip } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { cvReviewFile } from "@/lib/cv";
import { NOT_RECORDED, birthLabel, detailTab, detailTabs, eventDate, flagEmoji, pathwayLabel, positionLabel, programBadge, relativeTime } from "@/lib/player-detail";
import type { ActivityEvent, DetailAudience, DetailTab, PlayerDetail as Detail } from "@/lib/player-detail";
import { VIDEO_STATUS_LABEL } from "@/lib/video";
import { useCrumbTitle } from "./crumb-title";
import { CvAdminSummary, CvCard } from "./cv-card";
import { PaymentsCard } from "./payments-card";
import { PlayerVideoCard } from "./player-video-card";

/** How many events the Overview shows; the Activity tab shows all of them. */
export const RECENT_ACTIVITY = 5;
const tabsFor = (audience: DetailAudience) => detailTabs(audience).map(tab => ({ value: tab.value, label: tab.label }));

const missing = <span className="player-info__empty">{NOT_RECORDED}</span>;
const orMissing = (value: ReactNode) => (value === "" || value === null || value === undefined ? missing : value);
const timeline = (events: readonly ActivityEvent[], now: number): TimelineItem[] => events.map(event => ({ id: event.id, title: event.title, tone: event.tone, date: eventDate(event.at), dateTime: event.at, time: relativeTime(event.at, now) }));

/** A disabled header button with a "Coming soon" tooltip (plan 0068: Send Message and Edit are not built yet). */
function Soon({ label, icon, iconOnly = false }: { label: string; icon: "paper-plane" | "edit"; iconOnly?: boolean }) {
  return <Tooltip content="Coming soon"><Button type="button" variant="secondary" disabled aria-label={iconOnly ? `${label} (coming soon)` : undefined} icon={icon}>{iconOnly ? null : `${label}`}</Button></Tooltip>;
}

/**
 * Player Detail (plan 0068), admin only and read only: the header, six tabs and the Overview. `tab` and `onTabChange` come from `PlayerDetail`, which keeps the tab in `?tab=`;
 * this part has no router hooks, so the markup tests render it directly; `onCvChanged` is how the CV card asks for fresh data. `now` is the request time, so the relative times match between server and browser.
 * `audience="player"` is the player's own Home (plan 0073): no back link, no Send Message or Edit, three tabs, a badge only when the player is in a list. The data was already made safe by `toPlayerView`.
 */
export function PlayerDetailView({ detail, now, tab: asked, onTabChange, audience = "admin", onCvChanged }: { detail: Detail; now: number; tab: DetailTab; onTabChange: (tab: DetailTab) => void; audience?: DetailAudience; onCvChanged?: () => void }) {
  const { player } = detail, admin = audience === "admin", tab = detailTab(asked, audience);
  const badge = admin || player.list ? programBadge(player) : null;
  const country = player.passportCountry[0] ?? "", flag = country ? flagEmoji(country) : "";
  const headline = [player.positions.join(" / "), player.age === null ? "" : `Age ${player.age}`].filter(Boolean);
  return (
    <div className="player-detail">
      {/* Gate 3: the back link sits above the cards, the same page-title and back-link as Onboarding. */}
      {admin && <div className="page-title"><Link className="back-link" href="/players"><Icon name="left" size={16} /> Back to Players</Link></div>}
      <DetailHeader
        title={player.name}
        meta={[
          // The status badge sits at the end of the position and age line, so the header keeps the reference's height (QA fix round).
          <>
            {headline.length ? headline.map(part => <DetailHeaderMeta key={part}>{part}</DetailHeaderMeta>) : <DetailHeaderMeta>Position and age not recorded</DetailHeaderMeta>}
            {badge && <span className="player-detail__badge"><StatusBadge tone={badge.tone}>{badge.label}</StatusBadge></span>}
          </>,
          <>
            <DetailHeaderMeta>{flag ? <span className="player-flag" role="img" aria-label={country}>{flag}</span> : country ? <Icon name="flag" size={16} /> : null}{player.passportRegion || "Passport not recorded"}</DetailHeaderMeta>
            <DetailHeaderMeta>{pathwayLabel(player.window)} Pathway</DetailHeaderMeta>
          </>,
        ]}
        actions={admin ? <><Soon label="Send Message" icon="paper-plane" /><Soon label="Edit" icon="edit" iconOnly /></> : undefined}
      />
      <Card className="player-detail__body">
        <Tabs variant="underline" tabs={tabsFor(audience)} active={tab} onChange={value => onTabChange(detailTab(value))} id="player-tabs" panelId="player-panel" label="Player sections" />
        <div id="player-panel" role="tabpanel" aria-labelledby={`player-tabs-tab-${tab}`} className="player-detail__panel">
          {tab === "overview" && <Overview detail={detail} now={now} onTabChange={onTabChange} audience={audience} />}
          {tab === "assets" && <Assets detail={detail} audience={audience} onCvChanged={onCvChanged} />}
          {tab === "opportunities" && <Opportunities detail={detail} />}
          {tab === "activity" && <section aria-labelledby="player-activity-all"><h2 id="player-activity-all" className="section-title">Activity</h2><Timeline items={timeline(detail.activity, now)} label="All activity" /></section>}
          {tab === "social" && <ComingSoon title="Social Media" />}
          {tab === "payments" && <Payments detail={detail} audience={audience} />}
        </div>
      </Card>
    </div>
  );
}

/** The player's details, on the Overview and beside the receipt on Payments. */
function PlayerInformation({ detail, audience }: { detail: Detail; audience: DetailAudience }) {
  const { player, closer, payment, guardian } = detail;
  const rows: [string, ReactNode][] = [
    ["Date of Birth", orMissing(birthLabel(player.dateOfBirth, player.age))],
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
  ];
  return (
    <section className="player-overview__info" aria-labelledby="player-info-title">
      <h2 id="player-info-title" className="section-title">Player Information</h2>
      <dl className="player-info">{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  );
}

function Overview({ detail, now, onTabChange, audience }: { detail: Detail; now: number; onTabChange: (tab: DetailTab) => void; audience: DetailAudience }) {
  const { nextAction } = detail, done = nextAction.kind === "none";
  return (
    <div className="player-overview">
      <PlayerInformation detail={detail} audience={audience} />
      <section className="player-overview__next" aria-labelledby="player-next-title">
        <h2 id="player-next-title" className="section-title">Next Action</h2>
        <div className={done ? "player-next is-done" : "player-next"}>
          <Item tone={done ? "success" : "warning"} icon={done ? "check-circle" : "clock"} title={nextAction.title} description={nextAction.description} />
          {nextAction.action?.href && <Link className={buttonClass({ className: "player-next__button" })} href={nextAction.action.href}>{nextAction.action.label} <Icon name="arrow-right" size={18} /></Link>}
          {nextAction.action?.tab && <Button type="button" className="player-next__button" onClick={() => onTabChange(nextAction.action!.tab!)}>{nextAction.action.label} <Icon name="arrow-right" size={18} /></Button>}
        </div>
      </section>
      <section className="player-overview__activity" aria-labelledby="player-recent-title">
        <div className="player-overview__heading">
          <h2 id="player-recent-title" className="section-title">Recent Activity</h2>
          {detail.activity.length > RECENT_ACTIVITY && <Button type="button" variant="clear" size="small" onClick={() => onTabChange("activity")}>View all</Button>}
        </div>
        <Timeline items={timeline(detail.activity.slice(0, RECENT_ACTIVITY), now)} label="Recent activity" />
      </section>
    </div>
  );
}

function Assets({ detail, audience, onCvChanged }: { detail: Detail; audience: DetailAudience; onCvChanged?: () => void }) {
  const { player, cv, video } = detail, admin = audience === "admin";
  // Plan 0075: the player's CV is all in the CV card. For an admin an approved CV in D1 wins over the GHL link; until then the GHL link stays.
  const cvLink = cv?.status === "approved" ? cvReviewFile(player.id) : player.cvUrl;
  // Plan 0076: GHL's link wins; without one, a finished portal video's final link from D1 (`doneVideoUrl`). Nothing is written to GHL.
  const links: [string, string, string][] = [...(admin ? [["CV", cvLink, "Open CV"] as [string, string, string]] : []), ["Highlight video", player.videoUrl || detail.doneVideoUrl || "", "Open video"], ["Transfermarkt", player.tmUrl, "Open Transfermarkt"]];
  return (
    <section aria-labelledby="player-assets-title" className="player-assets">
      <h2 id="player-assets-title" className="section-title">Assets</h2>
      {admin ? null : <CvCard cv={cv} oldLink={player.cvUrl} onChanged={onCvChanged} />}
      <dl className="player-info">{links.map(([label, url, open]) => <div key={label}><dt>{label}</dt><dd>{url ? <a className="player-link" href={url} target="_blank" rel="noopener noreferrer">{open} <Icon name="external-link" size={16} /></a> : missing}</dd></div>)}</dl>
      {admin && <CvAdminSummary cv={cv} />}
      {/* Plan 0076: the player's own card reads its data from its own route, on the session's contact. */}
      {audience === "player" && <PlayerVideoCard />}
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

function Opportunities({ detail }: { detail: Detail }) {
  const { partners } = detail.player;
  return (
    <section aria-labelledby="player-partners-title">
      <h2 id="player-partners-title" className="section-title">Partner access</h2>
      {partners.length ? <ul className="ds-hub-chips player-partners">{partners.map(name => <li className="ds-hub-chip" key={name}>{name}</li>)}</ul> : <p className="muted">No partners recorded for this player.</p>}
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
export function PlayerDetail({ detail, now, audience = "admin" }: { detail: Detail; now: number; audience?: DetailAudience }) {
  const params = useSearchParams(), tab = detailTab(params.get("tab"), audience), router = useRouter();
  useCrumbTitle(audience === "admin" ? detail.player.name : "");
  function select(next: DetailTab) {
    if (next === tab) return;
    const query = new URLSearchParams(params.toString());
    query.set("tab", next);
    window.history.pushState(null, "", `?${query}`);
  }
  return <PlayerDetailView detail={detail} now={now} tab={tab} onTabChange={select} audience={audience} onCvChanged={() => router.refresh()} />;
}
