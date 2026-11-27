import type { ReactNode } from "react";
import { Icon } from "./icons";
import { QuietPrimaries } from "./status-badge";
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

/** Issue #272: the tag on a block of made-up content in a portal preview. */
export const SAMPLE_LABEL = "Sample";
export function SampleBadge({ label = SAMPLE_LABEL }: { label?: string }) {
  return <span className="ds-sample-badge">{label}</span>;
}
/** Issue #272: a block of sample content, with the "Sample" tag on its top edge. Wrap each made-up block of a preview; the player's own values stay unwrapped. */
export function SampleBlock({ label = SAMPLE_LABEL, children }: { label?: string; children: ReactNode }) {
  return <div className="ds-sample-block"><SampleBadge label={label} />{children}</div>;
}

export type PreviewArea = { id: string; label: string; icon: IconName; href: string };
/**
 * Issue #272: the preview areas as pill links. In the frame it is the switcher (one row that scrolls sideways, the current area marked); `wrap` lays them over several rows (the
 * Home card). `linkPrefix` starts each link's accessible name ("Preview Home").
 */
export function PreviewAreaLinks({ label, areas, current, wrap = false, linkPrefix }: { label: string; areas: readonly PreviewArea[]; current?: string; wrap?: boolean; linkPrefix?: string }) {
  return (
    <nav className={cx("ds-preview-frame__areas", wrap && "ds-preview-frame__areas--wrap")} aria-label={label}>
      {areas.map(area => (
        <a key={area.id} className="ds-preview-frame__area" href={area.href} aria-current={area.id === current ? "page" : undefined} aria-label={linkPrefix ? `${linkPrefix}${area.label}` : undefined}>
          <Icon name={area.icon} size={16} />{area.label}
        </a>
      ))}
    </nav>
  );
}
/**
 * Issue #272: a locked preview of a paid screen. The sharp banner says it is a preview; the switcher (links, the current one marked) and the back link are the only controls.
 * The paid view goes in `children`: it is inert (no focus, no form, no fetch, no link), its gold is quiet, and a tap anywhere on it calls `onLockedTap` (the page opens its payment prompt there).
 */
export function PreviewFrame({ banner, areas, current, back, onLockedTap, children }: {
  banner: string; areas: readonly PreviewArea[]; current: string; /** The way out of the preview (a secondary link). */ back: ReactNode; onLockedTap: () => void; children: ReactNode;
}) {
  const label = areas.find(area => area.id === current)?.label ?? "";
  return (
    <section className="ds-preview-frame" aria-label={`Preview: ${label}`}>
      <div className="ds-preview-frame__top">
        {back}
        <PreviewAreaLinks label="Preview areas" areas={areas} current={current} />
      </div>
      <p className="ds-preview-frame__banner"><Icon name="eye" size={18} />{banner}</p>
      {/* The tap on inert content lands on this wrapper (inert content is not a target), so every locked action opens the prompt. Keyboard users reach the pay button instead. */}
      <div className="ds-preview-frame__view" onClick={onLockedTap}>
        {/* Issue #141's QuietPrimaries: the paid view's own gold (primary buttons, the gold action card) takes the quiet look, so the page's pay button is its one gold action. */}
        <div className="ds-preview-frame__inert" inert><QuietPrimaries active>{children}</QuietPrimaries></div>
      </div>
    </section>
  );
}
