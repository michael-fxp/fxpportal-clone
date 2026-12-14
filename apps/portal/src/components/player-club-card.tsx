import { NavLink } from "./nav-link";
import { ButtonIcon, ClubCard, ClubHighlight, Icon, ShareLinkButton, buttonClass } from "@fxp/design-system";
import type { ClubCardTile } from "@fxp/design-system";
import { NOT_RECORDED } from "@/lib/player-detail";
import { contactIcon, contactOpensNewTab } from "@/lib/club-card";
import type { ClubCardData, CvDownload } from "@/lib/club-card";

export const HIGHLIGHT_WAITING = "Your highlight video shows here when it is ready";
const HIGHLIGHT_NONE = "No highlight video yet";

/**
 * Issue #232: "How clubs see you", on the player's Me tab (`audience="player"`) and on the public share page (`audience="public"`). Built only from `ClubCardData`, which holds
 * no contact field. Issue #384: both audiences get the same trading card (Target highlighted, one meta line); only the eyebrow, the header link and the actions differ.
 * Me: "Contact via FXP" is the link in the highlights line (`contactHref`, hidden when null), Download CV and Share card are the actions and "Membership" sits in the header.
 * The public page: one brushed-gold "Contact via FXP" button and nothing else (partner rule from #142: no CV download, no share, no membership).
 * Share card follows Download CV: the share page shows only an approved CV, so Share card is disabled with the same reason until the CV is approved and hidden when there is no CV record.
 */
export function PlayerClubCard({ card, audience, contactHref, download, shareUrl, membershipHref = MEMBERSHIP_HREF }: {
  card: ClubCardData; audience: "player" | "public"; contactHref: string | null;
  /** The player's own card only. */ download?: CvDownload; /** The player's own card only: the share link (a path is made absolute in the browser). */ shareUrl?: string;
  /** The player's own card only: the header's Membership link (the portal preview sends it to the payment step). */ membershipHref?: string;
}) {
  const player = audience === "player";
  const flags = card.passport.countries.length
    ? <span className="club-card__flags">{card.passport.countries.map(country => <span key={country.code} className={`fi fi-${country.code} club-card__flag`} role="img" aria-label={country.name} title={country.name} />)}</span>
    : null;
  const tiles: ClubCardTile[] = [
    { label: "Now", icon: "t-shirt", title: card.now.club, detail: card.now.level },
    { label: "Target", icon: "target", title: card.target.level, detail: card.target.regions.join(", "), highlight: true },
    { label: "Passport", icon: "globe", title: card.passport.region, detail: flags },
  ];
  // Issue #309: the CV photo (with its left fade) or the gold silhouette, as in the mockup; no image processing.
  const avatar = card.photoUrl ?? undefined;
  const video = card.video;
  const icon = contactHref ? contactIcon(contactHref) : "mail", newTab = contactHref && contactOpensNewTab(contactHref) ? { target: "_blank", rel: "noopener noreferrer" } : {};
  // Issue #309: on the player's card "Contact via FXP" is the link in the highlights line ("Highlights · Contact via FXP"); the public card has it as its one primary button (#384).
  // Issue #364: the player's own card links to their portal Messages (opens in place).
  const contact = contactHref && player ? <a className="club-card__contact" href={contactHref} {...newTab}><Icon name={icon} size={16} />Contact via FXP</a> : null;
  const actions = (
    <>
      {contactHref && !player && <a className={buttonClass()} href={contactHref} {...newTab}><Icon name={icon} size={18} />Contact via FXP</a>}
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
    <ClubCard heading={player ? "How clubs see you" : "Player card"} headerAside={player ? <NavLink href={membershipHref}><Icon name="membership" size={16} />Membership</NavLink> : undefined} nameAs="h1" name={card.name} position={card.position ?? undefined}
      avatar={avatar} facts={metaFacts(card)} tiles={tiles} emptyText={NOT_RECORDED}
      highlight={<ClubHighlight variant={player ? "preview" : undefined} src={video?.kind === "file" ? video.src : null} href={video?.kind === "link" ? video.href : null} emptyText={player ? HIGHLIGHT_WAITING : HIGHLIGHT_NONE} aside={contact} />}
      actions={actions} />
  );
}

/** Issue #384: Me's link to the Membership page (member card, documents, the Two Window upgrade, #233), in the card's header opposite the eyebrow. */
const MEMBERSHIP_HREF = "/player/membership";

/** Issue #309: the trading card's one meta line, in the mockup's order: age, height, foot ("Right foot"), nationality. The position is the card's tag, not a fact here. */
export function metaFacts(card: ClubCardData) {
  const foot = card.foot.trim();
  return [
    { label: "Age", value: card.age === null ? "" : String(card.age) },
    { label: "Height", value: card.height },
    { label: "Preferred foot", value: !foot || /\b(foot|feet|footed)\b/i.test(foot) ? foot : /^(both|either)$/i.test(foot) ? "Both feet" : `${foot} foot` },
    { label: "Nationality", value: card.nationality?.name },
  ];
}
