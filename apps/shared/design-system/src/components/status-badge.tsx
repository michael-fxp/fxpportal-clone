import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info" | "gold";

/** Pill label for a review or approval state. The optional icon is decorative; the text carries the meaning. `href` makes the pill a link that opens in a new tab. */
export function StatusBadge({ tone = "neutral", icon, href, children }: { tone?: StatusTone; icon?: IconName; href?: string; children: ReactNode }) {
  const content = <>{icon && <Icon name={icon} size={14} />}{children}</>;
  if (href) return <a className={`fxp-status fxp-status--${tone} fxp-status--link`} href={href} target="_blank" rel="noopener noreferrer">{content}<Icon name="external-link" size={14} /></a>;
  return <span className={`fxp-status fxp-status--${tone}`}>{content}</span>;
}

/** Issue #300: a small pulsing dot, red for urgency (deadlines, countdowns, a released spot) and green for positive status (live, strong fit, paid in full). Decorative: always
 * put it next to text or an icon that says the same, so colour is never the only signal. The pulse stops under reduced motion. Styled inside the player frame. */
export function StatusDot({ tone }: { tone: "urgent" | "positive" }) {
  return <span className={`ds-status-dot ds-status-dot--${tone}`} aria-hidden="true" />;
}

/** Issue #141: a short urgent figure in the urgency red after its pulsing dot ("45 days remain"). The text carries the meaning; styled inside the player frame. */
export function UrgentText({ children }: { children: ReactNode }) {
  return <span className="ds-urgent-text"><StatusDot tone="urgent" />{children}</span>;
}

/**
 * Issue #141: while a notice above the page asks for an answer, its button is the screen's one solid-gold action. Wrap the rest of the page in `QuietPrimaries active`: inside the
 * player frame its primary buttons take the secondary look and the gold action card a gold hairline. No box of its own (display: contents); inactive, it renders the children only.
 */
export function QuietPrimaries({ active, children }: { active: boolean; children: ReactNode }) {
  return active ? <div className="ds-quiet-primaries">{children}</div> : <>{children}</>;
}
