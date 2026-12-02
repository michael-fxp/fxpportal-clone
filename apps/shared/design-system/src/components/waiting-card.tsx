import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Issue #362: one card of "What is waiting for you" on the unpaid Home. The head names the feature (icon, title) and says one real thing about it (`line`); the body shows it.
 * `locked`: a lock in the head, and a tap anywhere on the card (`onOpen`) opens what unlocks it; put only inert content (a `BlurredPreview`) in the body.
 * Open (not locked): the head is a button only with `onOpen`; the body keeps its own controls. A card with nothing real to show is not rendered (the caller leaves it out).
 */
export function WaitingCard({ icon, title, line, locked = false, onOpen, className, children }: {
  icon: IconName; title: string; line: string; locked?: boolean; onOpen?: () => void; className?: string; children?: ReactNode;
}) {
  const head = (
    <>
      <span className="ds-waiting-card__icon"><Icon name={icon} size={22} /></span>
      <span className="ds-waiting-card__text"><span className="ds-waiting-card__title">{title}</span><span className="ds-waiting-card__line">{line}</span></span>
      {locked ? <span className="ds-waiting-card__lock"><Icon name="lock-simple" size={18} weight="light" /></span> : onOpen ? <span className="ds-waiting-card__go"><Icon name="right" size={18} /></span> : null}
    </>
  );
  return (
    <section className={cx("ds-waiting-card", locked && "is-locked", className)} aria-label={title}>
      {onOpen ? <button type="button" className="ds-waiting-card__head" onClick={onOpen} aria-label={`${title}${locked ? ", locked" : ""}. ${line}`}>{head}</button> : <div className="ds-waiting-card__head">{head}</div>}
      {children && <div className="ds-waiting-card__body" onClick={locked ? onOpen : undefined}>{children}</div>}
    </section>
  );
}
/** The cards of "What is waiting for you": one column, two when the list is 560px wide or more (a container query on its frame, like `LockedTiles`). */
export function WaitingCards({ label, children }: { label: string; children: ReactNode[] }) {
  const cards = children.filter(Boolean);
  return <div className="ds-waiting-cards-frame"><ul className="ds-waiting-cards" aria-label={label}>{cards.map((child, index) => <li key={index}>{child}</li>)}</ul></div>;
}
