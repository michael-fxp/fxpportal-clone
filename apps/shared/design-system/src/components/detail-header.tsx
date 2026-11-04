import { useId } from "react";
import type { ReactNode } from "react";
import { Avatar } from "./people";
import type { Person } from "./people";
import { cx } from "./utils";

/**
 * Header of a detail page (plan 0068): a dark band with an optional back link, the avatar (initials without a photo), the title, meta lines,
 * badges and an actions slot. It stays dark in both themes; the content below it sits on the normal light (or dark) surface.
 * Each `meta` entry is one line; give it plain text or a few `DetailHeaderMeta` parts. No state, so it also works in server components.
 */
export function DetailHeader({ title, avatar, meta = [], badges, actions, back, className }: {
  title: string; avatar?: Person; meta?: readonly ReactNode[]; badges?: ReactNode; actions?: ReactNode;
  /** Shown above the identity, usually a "Back to …" link. */
  back?: ReactNode; className?: string;
}) {
  const titleId = useId();
  return (
    <header className={cx("ds-detail-header", className)} aria-labelledby={titleId}>
      {back && <div className="ds-detail-header__back">{back}</div>}
      <div className="ds-detail-header__body">
        <Avatar name={avatar?.name ?? title} tone={avatar?.tone ?? 1} src={avatar?.src} size="lg" className="ds-detail-header__avatar" />
        <div className="ds-detail-header__identity">
          <h1 id={titleId} className="ds-detail-header__title">{title}</h1>
          {meta.map((line, index) => <p key={index} className="ds-detail-header__meta">{line}</p>)}
          {badges && <div className="ds-detail-header__badges">{badges}</div>}
        </div>
        {actions && <div className="ds-detail-header__actions">{actions}</div>}
      </div>
    </header>
  );
}

/** One part of a `DetailHeader` meta line. Parts on the same line are separated by a thin divider. */
export function DetailHeaderMeta({ children }: { children: ReactNode }) {
  return <span className="ds-detail-header__part">{children}</span>;
}
