import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Issue #179: a locked feature, as a tile the player can tap. The icon and the title name the feature, one line says what it does; the lock says it is not open yet.
 * The tap (`onOpen`) usually opens a modal that says what unlocks it. Lay tiles out in `LockedTiles`.
 */
export function LockedTile({ icon, title, line, onOpen }: { icon: IconName; title: string; line: string; onOpen: () => void }) {
  return (
    <button type="button" className="ds-locked-tile" onClick={onOpen} aria-label={`${title}, locked. ${line}`}>
      <span className="ds-locked-tile__icon"><Icon name={icon} size={22} /></span>
      <span className="ds-locked-tile__text"><span className="ds-locked-tile__title">{title}</span><span className="ds-locked-tile__line">{line}</span></span>
      <span className="ds-locked-tile__lock"><Icon name="lock-simple" size={18} weight="light" /></span>
    </button>
  );
}
/** A list of `LockedTile`s: one column, two when the list is 560px wide or more (a container query, so it follows the frame, not the screen). */
export function LockedTiles({ label, children }: { label: string; children: ReactNode[] }) {
  return <div className="ds-locked-tiles-frame"><ul className="ds-locked-tiles" aria-label={label}>{children.map((child, index) => <li key={index}>{child}</li>)}</ul></div>;
}

/**
 * A preview that is not open yet: the children are blurred, hidden from assistive technology and inert (no focus, no clicks), under a message.
 * Put only placeholder content in the blurred part: it is still in the page's markup. `sharp` shows above the blur, readable.
 */
export function BlurredPreview({ sharp, message, icon = "lock-simple", className, children }: { sharp?: ReactNode; message: string; icon?: IconName; className?: string; children: ReactNode }) {
  return (
    <div className={cx("ds-blurred-preview", className)}>
      {sharp}
      <div className="ds-blurred-preview__locked">
        <div className="ds-blurred-preview__blur" aria-hidden="true" inert>{children}</div>
        <p className="ds-blurred-preview__message"><Icon name={icon} size={18} weight={icon === "lock-simple" ? "light" : "regular"} />{message}</p>
      </div>
    </div>
  );
}
