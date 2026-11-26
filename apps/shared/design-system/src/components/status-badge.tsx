import type { ReactNode } from "react";
import { Icon, type IconName } from "./icons";

export type StatusTone = "neutral" | "success" | "warning" | "danger" | "info";

/** Pill label for a review or approval state. The optional icon is decorative; the text carries the meaning. */
export function StatusBadge({ tone = "neutral", icon, children }: { tone?: StatusTone; icon?: IconName; children: ReactNode }) {
  return (
    <span className={`fxp-status fxp-status--${tone}`}>
      {icon && <Icon name={icon} size={14} />}
      {children}
    </span>
  );
}

/** Issue #300: a small pulsing dot, red for urgency (deadlines, countdowns, a released spot) and green for positive status (live, strong fit, paid in full). Decorative: always
 * put it next to text or an icon that says the same, so colour is never the only signal. The pulse stops under reduced motion. Styled inside the player frame. */
export function StatusDot({ tone }: { tone: "urgent" | "positive" }) {
  return <span className={`ds-status-dot ds-status-dot--${tone}`} aria-hidden="true" />;
}
