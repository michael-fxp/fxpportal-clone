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
