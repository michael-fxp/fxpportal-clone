import type { ReactNode } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

/**
 * An upgrade offer (portal issue #226, Portal Pack ch.3): an eyebrow and a title, a small staircase of steps (what is covered now and what is not), then the offer box with its
 * title, the price, the struck-through later price, one line of what is added, the action and a note. Plain markup with no state, so it renders on the server; the words and the
 * action come from the caller.
 */
export type UpgradeStep = { label: string; caption?: string; state: "now" | "covered" | "open" };
/** Screen 12: one box of the two-window progression (a small label over a display title); `next` is the window the upgrade adds (dashed gold). */
export type UpgradeWindow = { label: string; title: string };
export function UpgradeOffer({ eyebrow, title, steps = [], progression, offerTitle, price, laterPrice, line, deadline, action, note, className }: {
  eyebrow?: string; title: string;
  /** Screen 12, "Your next move": the window now, an arrow, then the window the upgrade adds. */
  progression?: { now: UpgradeWindow; next: UpgradeWindow };
  /** The staircase, lowest first. `open` is the step the upgrade adds (drawn dashed, with its caption above). */
  steps?: readonly UpgradeStep[];
  offerTitle: string; price: string;
  /** The price after the chance has passed, shown struck through beside the price (for example "€1,600 after you pay"). */
  laterPrice?: string;
  line?: ReactNode;
  /** When the offer closes (portal issue #337, email 23): a line with a clock under the price, for example "Offer ends 03/12/2026". */
  deadline?: ReactNode;
  action: ReactNode; note?: ReactNode; className?: string;
}) {
  return (
    <section className={cx("ds-upgrade", className)} aria-label={offerTitle}>
      <header className="ds-upgrade__head">
        {eyebrow && <span className="ds-upgrade__eyebrow">{eyebrow}</span>}
        <h2 className="ds-upgrade__title">{title}</h2>
      </header>
      {steps.length > 0 && (
        <ol className="ds-upgrade__steps">
          {steps.map((step, at) => (
            <li key={`${step.label}-${at}`} className={cx("ds-upgrade__step", `ds-upgrade__step--${step.state}`)}>
              <span className="ds-upgrade__step-label">{step.label}</span>
              <span className="ds-upgrade__bar">{step.caption && <span className="ds-upgrade__caption">{step.caption}</span>}</span>
            </li>
          ))}
        </ol>
      )}
      {progression && (
        <div className="ds-upgrade__progression">
          <div className="ds-upgrade__window"><span className="ds-upgrade__window-label">{progression.now.label}</span><strong className="ds-upgrade__window-title ds-display">{progression.now.title}</strong></div>
          <Icon name="arrow-right" size={18} className="ds-upgrade__arrow" />
          <div className="ds-upgrade__window" data-next=""><span className="ds-upgrade__window-label">{progression.next.label}</span><strong className="ds-upgrade__window-title ds-display">{progression.next.title}</strong></div>
        </div>
      )}
      <div className="ds-upgrade__offer">
        <h3 className="ds-upgrade__offer-title"><Icon name="plus" size={16} /> {offerTitle}</h3>
        <p className="ds-upgrade__price"><strong className="fxp-figure">{price}</strong>{laterPrice && <s className="ds-upgrade__later">{laterPrice}</s>}</p>
        {line && <p className="ds-upgrade__line">{line}</p>}
        {deadline && <p className="ds-upgrade__deadline"><Icon name="clock" size={16} /> {deadline}</p>}
        <div className="ds-upgrade__action">{action}</div>
        {note && <p className="ds-upgrade__note">{note}</p>}
      </div>
    </section>
  );
}
