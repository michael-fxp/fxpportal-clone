"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { buttonClass } from "./button";
import { PlayerShieldCard } from "./player-shield-card";
import type { PlayerPosition } from "./player-identity";
import { cx } from "./utils";

/** One fact under the shield ("Height", "183 cm"). An empty value shows the card's `emptyText`. */
export type ClubCardFact = { label: string; value?: ReactNode };
/** One of the tiles under the card (Now, Target, Passport): an eyebrow, a headline and an optional second line. An empty headline shows `emptyText`. */
export type ClubCardTile = { label: string; icon?: IconName; title?: ReactNode; detail?: ReactNode; /** Issue #300: a gold hairline and the title in gold highlight (Target, on the player's own card). */ highlight?: boolean };

const blank = (value: ReactNode) => value === undefined || value === null || value === false || value === "";

/**
 * "How clubs see you" (issue #232, Portal Pack screen 11): the player's club card. The shield (photo, position, flag, name), the football facts, the tiles, the highlight
 * block and the actions, in that order. Every value is the caller's; the card adds no contact field of its own. Used on the player's Me tab and on the public share page.
 */
export function ClubCard({ heading, name, position, country, flag, avatar, facts, tiles, highlight, actions, nameAs = "h2", emptyText = "Not recorded", className }: {
  /** The eyebrow over the card ("How clubs see you"). */
  heading?: string;
  name: string; position?: string | PlayerPosition; country?: string; flag?: string;
  /** The photo URL or a node (a drawn avatar); none: the shield's silhouette. */
  avatar?: string | ReactNode;
  facts: readonly ClubCardFact[]; tiles?: readonly ClubCardTile[];
  highlight?: ReactNode; actions?: ReactNode;
  /** The heading level of the player's name: `h1` when the card leads the page. */
  nameAs?: "h1" | "h2";
  emptyText?: string; className?: string;
}) {
  const empty = <span className="ds-club-card__empty">{emptyText}</span>;
  return (
    <section className={cx("ds-club-card", className)} aria-label={heading || `${name} player card`}>
      {heading && <p className="ds-club-card__eyebrow">{heading}</p>}
      <div className="ds-club-card__hero">
        <PlayerShieldCard className="ds-club-card__shield" as={nameAs} name={name || emptyText} country={country} flag={flag} position={position} avatar={avatar} />
        <dl className="ds-club-card__facts">
          {facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{blank(fact.value) ? empty : fact.value}</dd></div>)}
        </dl>
      </div>
      {tiles && tiles.length > 0 && (
        <ul className="ds-club-card__tiles">
          {tiles.map(tile => (
            <li key={tile.label} className="ds-club-tile" data-highlight={tile.highlight ? "" : undefined}>
              <span className="ds-club-tile__label">{tile.icon && <Icon name={tile.icon} size={16} />}{tile.label}</span>
              <span className="ds-club-tile__title">{blank(tile.title) ? empty : tile.title}</span>
              {!blank(tile.detail) && <span className="ds-club-tile__detail">{tile.detail}</span>}
            </li>
          ))}
        </ul>
      )}
      {highlight}
      {actions && <div className="ds-club-card__actions">{actions}</div>}
    </section>
  );
}

/**
 * The highlight block of the club card: a portal video plays in place (`src`), an outside link opens in a new tab (`href`), else the waiting line (`emptyText`).
 */
export function ClubHighlight({ title = "Highlights", src, href, emptyText, linkLabel = "Watch highlights" }: { title?: string; src?: string | null; href?: string | null; emptyText: string; linkLabel?: string }) {
  return (
    <section className="ds-club-highlight" aria-label={title}>
      <h3 className="ds-club-highlight__title"><Icon name="film" size={18} />{title}</h3>
      {src ? <video className="ds-club-highlight__video" src={src} controls preload="metadata" playsInline />
        : href ? <a className="ds-club-highlight__link" href={href} target="_blank" rel="noopener noreferrer">{linkLabel} <Icon name="external-link" size={16} /></a>
        : <p className="ds-club-highlight__empty">{emptyText}</p>}
    </section>
  );
}

/**
 * Share card (issue #232): copies a link and says "Link copied" under the button for 3 seconds (or that it could not copy, with the link to copy by hand).
 * A path ("/card/abc") is made absolute with the page's own origin when clicked.
 */
export function ShareLinkButton({ url, label = "Share card", copiedText = "Link copied", className }: { url: string; label?: string; copiedText?: string; className?: string }) {
  const [state, setState] = useState<"" | "done" | "failed">(""), [link, setLink] = useState(url);
  useEffect(() => { if (state !== "done") return; const timer = setTimeout(() => setState(""), 3000); return () => clearTimeout(timer); }, [state]);
  return (
    <div className={cx("ds-share-link", className)}>
      <button type="button" className={buttonClass({ variant: "secondary" })} onClick={() => {
        const absolute = new URL(url, window.location.origin).toString();
        setLink(absolute);
        void Promise.resolve().then(() => navigator.clipboard.writeText(absolute)).then(() => setState("done"), () => setState("failed"));
      }}>
        <Icon name="share" size={18} />{label}
      </button>
      <p className="ds-share-link__note" aria-live="polite">
        {state === "done" ? copiedText : state === "failed" ? <>Could not copy. The link is <span className="ds-share-link__url">{link}</span></> : null}
      </p>
    </div>
  );
}
