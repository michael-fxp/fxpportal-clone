"use client";
import { Dropdown } from "./dropdown";
import { Icon } from "./icons";
import { cx } from "./utils";

export type GuardianBannerChild = { id: string; name: string };

/**
 * Portal issue #605: the persistent strip at the top of the player's frame while a guardian acts for a child ("Acting as Guardian for Alex"). With two or more linked children
 * it also holds the child switcher; `onSwitch` gets the chosen child's id. `line` is the words, built by the app so the banner and its tests share one source.
 */
export function GuardianBanner({ line, choices = [], activeId, onSwitch, busy = false, switchLabel = "Switch child", className }: {
  line: string; choices?: readonly GuardianBannerChild[]; activeId: string; onSwitch?: (childId: string) => void; busy?: boolean; switchLabel?: string; className?: string;
}) {
  const switchable = choices.length > 1 && !!onSwitch;
  return (
    <div className={cx("ds-guardian-banner", className)} role="region" aria-label="Guardian">
      <span className="ds-guardian-banner__icon" aria-hidden="true"><Icon name="shield" size={18} weight="fill" /></span>
      <p className="ds-guardian-banner__line">{line}</p>
      {switchable && (
        <Dropdown className="ds-guardian-banner__switch" size="sm" aria-label={switchLabel} disabled={busy} value={activeId} options={choices.map(child => ({ value: child.id, label: child.name }))} onChange={onSwitch} />
      )}
    </div>
  );
}
