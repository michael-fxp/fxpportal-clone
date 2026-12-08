"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { buttonClass } from "./button";
import { pitchSpot } from "./player-identity";
import type { PlayerPosition } from "./player-identity";
import { cx } from "./utils";

/** One fact on the card's meta line ("Height", "183 cm"); facts with no value are left out (each keeps its label for screen readers). */
export type ClubCardFact = { label: string; value?: ReactNode };
/** One of the tiles under the card (Now, Target, Passport): an eyebrow, a headline and an optional second line. An empty headline shows `emptyText`. */
export type ClubCardTile = { label: string; icon?: IconName; title?: ReactNode; detail?: ReactNode; /** Issue #300: a gold hairline and the title in gold highlight (Target). */ highlight?: boolean };

const blank = (value: ReactNode) => value === undefined || value === null || value === false || value === "";

/**
 * The trading card's face (issue #309, #384; mockup frame 11): the position as a brushed tag at the top left, the CV photo with its left fade (or the gold silhouette, or a
 * drawn avatar node) at the right, the name and one meta line of the facts that have a value ("21 · 185 cm · Right foot · USA") at the bottom left. No tiles, highlight or actions:
 * `ClubCard` adds those. Used alone in the player shell's hero.
 */
export function ClubCardFace({ name, position, avatar, facts = [], nameAs = "h2", emptyText = "Not recorded", className }: {
  name: string; position?: string | PlayerPosition;
  /** The photo URL or a node (a drawn avatar); none: the gold silhouette. */
  avatar?: string | ReactNode;
  facts?: readonly ClubCardFact[];
  /** The name's element: `h1` when the card leads the page, `strong` in the shell's hero (the page has its own heading). */
  nameAs?: "h1" | "h2" | "strong";
  emptyText?: string; className?: string;
}) {
  const Name = nameAs;
  const code = (typeof position === "string" ? position : position ? (pitchSpot(position)?.code ?? position.code) : "").trim();
  const positionName = typeof position === "string" ? position : position?.name || code;
  const shown = facts.filter(fact => !blank(fact.value));
  return (
    <div className={cx("ds-trading-card", className)}>
      {code && <span className="ds-trading-card__position" role="img" aria-label={`Position: ${positionName}`} title={positionName}>{code}</span>}
      <span className="ds-trading-card__art" aria-hidden="true">{typeof avatar === "string" ? <img src={avatar} alt="" /> : avatar ?? <Icon name="user" size={160} weight="fill" />}</span>
      <div className="ds-trading-card__id">
        <Name className="ds-trading-card__name ds-display">{name || emptyText}</Name>
        {shown.length > 0 && (
          <dl className="ds-trading-card__meta">
            {shown.map(fact => <div key={fact.label}><dt className="sr-only">{fact.label}</dt><dd>{fact.value}</dd></div>)}
          </dl>
        )}
      </div>
    </div>
  );
}

/**
 * "How clubs see you" (issues #232, #309, #384; Portal Pack screen 11): the player's club card as a trading card. The face (`ClubCardFace`), the tiles in a row of three,
 * the highlight block and the actions, in that order. Every value is the caller's; the card adds no contact field of its own. The same card on the player's Me tab and on the
 * public share page. `face`: the face only (no tiles, highlight or actions), for Me when the full card could not be built.
 */
export function ClubCard({ heading, headerAside, name, position, avatar, facts = [], tiles, highlight, actions, face, nameAs = "h2", emptyText = "Not recorded", className }: {
  /** The eyebrow over the card ("How clubs see you", "Player card"). */
  heading?: string;
  /** Issue #384: on the eyebrow's line, at the end (the gold "Membership" link on Me). */
  headerAside?: ReactNode;
  name: string; position?: string | PlayerPosition;
  /** The photo URL or a node (a drawn avatar); none: the gold silhouette. */
  avatar?: string | ReactNode;
  facts?: readonly ClubCardFact[]; tiles?: readonly ClubCardTile[];
  highlight?: ReactNode; actions?: ReactNode;
  /** Issue #384: the face only; `tiles`, `highlight` and `actions` are not shown. */
  face?: boolean;
  /** The heading level of the player's name: `h1` when the card leads the page. */
  nameAs?: "h1" | "h2";
  emptyText?: string;
  className?: string;
}) {
  const empty = <span className="ds-club-card__empty">{emptyText}</span>;
  const eyebrow = heading && <p className="ds-club-card__eyebrow">{heading}</p>;
  return (
    <section className={cx("ds-club-card ds-club-card--trading", face && "ds-club-card--face", className)} aria-label={heading || `${name} player card`}>
      {headerAside ? <div className="ds-club-card__head">{eyebrow}<span className="ds-club-card__aside">{headerAside}</span></div> : eyebrow}
      <ClubCardFace name={name} position={position} avatar={avatar} facts={facts} nameAs={nameAs} emptyText={emptyText} />
      {!face && tiles && tiles.length > 0 && (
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
      {!face && highlight}
      {!face && actions && <div className="ds-club-card__actions">{actions}</div>}
    </section>
  );
}

/**
 * The highlight block of the club card: a portal video plays in place (`src`), an outside link opens in a new tab (`href`), else the waiting line (`emptyText`).
 */
export function ClubHighlight({ title = "Highlights", src, href, emptyText, linkLabel = "Watch highlights", aside, variant }: { title?: string; src?: string | null; href?: string | null; emptyText: string; linkLabel?: string;
  /** Issue #309: after the title on the same line ("Highlights · Contact via FXP" on the player's trading card). */ aside?: ReactNode;
  /** Screen 11: a compact 118px preview: a brushed-gold play button in the middle (the link opens the video; no video: a quiet play mark and the waiting line), the title line at the bottom left. A file plays in place. */
  variant?: "preview" }) {
  if (variant === "preview" && !src) return (
    <section className="ds-club-highlight ds-club-highlight--preview" aria-label={title}>
      {href
        ? <a className="ds-club-highlight__play" href={href} target="_blank" rel="noopener noreferrer"><Icon name="play" size={22} weight="fill" /><span className="sr-only">{linkLabel}</span></a>
        : <span className="ds-club-highlight__play" data-empty="" aria-hidden="true"><Icon name="play" size={22} weight="fill" /></span>}
      {!href && <p className="ds-club-highlight__empty">{emptyText}</p>}
      <h3 className="ds-club-highlight__title"><Icon name="film" size={16} />{title}{aside && <span className="ds-club-highlight__aside">{aside}</span>}</h3>
    </section>
  );
  return (
    <section className="ds-club-highlight" aria-label={title}>
      <h3 className="ds-club-highlight__title"><Icon name="film" size={18} />{title}{aside && <span className="ds-club-highlight__aside">{aside}</span>}</h3>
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
