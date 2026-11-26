import { Avatar, ButtonIcon, ClubCard, ClubHighlight, Icon, ShareLinkButton, buttonClass } from "@fxp/design-system";
import type { ClubCardTile } from "@fxp/design-system";
import { NOT_RECORDED } from "@/lib/player-detail";
import type { ClubCardData, CvDownload } from "@/lib/club-card";

export const HIGHLIGHT_WAITING = "Your highlight video shows here when it is ready";
const HIGHLIGHT_NONE = "No highlight video yet";

/**
 * Issue #232: "How clubs see you", on the player's Me tab (`audience="player"`) and on the public share page (`audience="public"`). Built only from `ClubCardData`, which holds
 * no contact field. "Contact via FXP" goes to FXP (`contactHref`, hidden when null). The player's own card adds Download CV and Share card; the public page has neither
 * (partner rule from #142: no CV download). Share card follows Download CV: the share page shows only an approved CV, so Share card is disabled with the same reason until
 * the CV is approved and hidden when there is no CV record.
 */
export function PlayerClubCard({ card, audience, contactHref, download, shareUrl, avatarSeed }: {
  card: ClubCardData; audience: "player" | "public"; contactHref: string | null;
  /** The player's own card only. */ download?: CvDownload; /** The player's own card only: the share link (a path is made absolute in the browser). */ shareUrl?: string;
  /** The drawn avatar's seed when there is no CV photo (the player's own card). */ avatarSeed?: string;
}) {
  const player = audience === "player";
  const facts = [
    { label: "Position", value: card.position?.name },
    { label: "Age", value: card.age === null ? "" : String(card.age) },
    { label: "Height", value: card.height },
    { label: "Preferred foot", value: card.foot },
    { label: "Nationality", value: card.nationality?.name },
  ];
  const flags = card.passport.countries.length
    ? <span className="club-card__flags">{card.passport.countries.map(country => <span key={country.code} className={`fi fi-${country.code} club-card__flag`} role="img" aria-label={country.name} title={country.name} />)}</span>
    : null;
  const tiles: ClubCardTile[] = [
    { label: "Now", icon: "t-shirt", title: card.now.club, detail: card.now.level },
    { label: "Target", icon: "target", title: card.target.level, detail: card.target.regions.join(", "), highlight: player || undefined },
    { label: "Passport", icon: "globe", title: card.passport.region, detail: flags },
  ];
  const avatar = card.photoUrl ?? (avatarSeed ? <Avatar name={card.name || "Player"} seed={avatarSeed} art="player" decorative /> : undefined);
  const video = card.video;
  const actions = (
    <>
      {contactHref && <a className={buttonClass({ variant: player ? "secondary" : "primary" })} href={contactHref} target="_blank" rel="noopener noreferrer"><Icon name={contactHref.startsWith("mailto:") ? "mail" : "whatsapp"} size={18} />Contact via FXP</a>}
      {player && download?.state === "ready" && <a className={buttonClass()} href={download.href} download><ButtonIcon name="download" motion="drop" size="large" />Download CV</a>}
      {player && download?.state === "disabled" && (
        <div>
          <button type="button" className={buttonClass()} disabled aria-describedby="club-card-cv-reason"><Icon name="download" size={18} />Download CV</button>
          <p id="club-card-cv-reason" className="ds-club-card__reason">{download.reason}</p>
        </div>
      )}
      {player && shareUrl && download?.state === "ready" && <ShareLinkButton url={shareUrl} />}
      {player && shareUrl && download?.state === "disabled" && (
        <div>
          <button type="button" className={buttonClass({ variant: "secondary" })} disabled aria-describedby="club-card-share-reason"><Icon name="share" size={18} />Share card</button>
          <p id="club-card-share-reason" className="ds-club-card__reason">{download.reason}</p>
        </div>
      )}
    </>
  );
  return (
    <ClubCard heading={player ? "How clubs see you" : "Player card"} nameAs="h1" name={card.name} position={card.position ?? undefined}
      country={card.nationality?.name} flag={card.nationality?.code || undefined} avatar={avatar} facts={facts} tiles={tiles} emptyText={NOT_RECORDED}
      highlight={<ClubHighlight src={video?.kind === "file" ? video.src : null} href={video?.kind === "link" ? video.href : null} emptyText={player ? HIGHLIGHT_WAITING : HIGHLIGHT_NONE} />}
      actions={actions} />
  );
}
