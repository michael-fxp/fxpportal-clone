import { useId } from "react";
import type { ReactNode } from "react";
import type { ComponentProps } from "react";
import { Button } from "./button";
import { Figure } from "./figure";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar } from "./people";
import type { Person } from "./people";
import { Tooltip } from "./tooltip";
import { cx } from "./utils";

/**
 * Header of a detail page (plan 0068): a dark band with an optional back link, the avatar (initials without a photo), the title, meta lines,
 * badges and an actions slot. It stays dark in both themes; the content below it sits on the normal light (or dark) surface.
 * Each `meta` entry is one line; give it plain text or a few `DetailHeaderMeta` parts. No state, so it also works in server components.
 * `variant="card"` (the Player Detail Stitch mockup) is a surface card instead of the dark band: a smaller ringed avatar, the badges beside the title, and `footer`
 * (such as the progress steps) under a hairline at the bottom of the card. `titleAside` (the `card` variant, issue #413) sits right after the title in its row, such as the
 * progress chip (`ProgressStepsPopover`).
 */
export function DetailHeader({ title, titleAs: Title = "h1", titleAside, avatar, meta = [], badges, actions, actionsNote, actionsEnd = false, back, variant = "band", footer, className }: {
  title: string;
  /** Beside the title in the `card` variant's title row, before the badges (issue #413: the progress chip). */
  titleAside?: ReactNode;
  /** The title's heading level, for a page that already has an h1 (plan 0080). */
  titleAs?: "h1" | "h2";
  avatar?: Person; meta?: readonly ReactNode[]; badges?: ReactNode; actions?: ReactNode;
  /** Small muted text under the actions, such as when the record was last synced. */
  actionsNote?: ReactNode;
  /** The actions sit at the band's right edge (and wrap there on narrow widths) instead of right after the title. */
  actionsEnd?: boolean;
  /** Shown above the identity, usually a "Back to …" link. */
  back?: ReactNode;
  /** `band`: the dark band. `card`: a surface card with the badges beside the title. */
  variant?: "band" | "card";
  /** Under the identity row, split off by a hairline (the `card` variant). */
  footer?: ReactNode; className?: string;
}) {
  const card = variant === "card";
  const titleId = useId();
  return (
    <header className={cx("ds-detail-header", card && "ds-detail-header--card", actionsEnd && "ds-detail-header--actions-end", className)} aria-labelledby={titleId}>
      {back && <div className="ds-detail-header__back">{back}</div>}
      <div className="ds-detail-header__body">
        <Avatar name={avatar?.name ?? title} tone={avatar?.tone ?? 1} src={avatar?.src} seed={avatar?.seed} art={avatar?.art} size="lg" className="ds-detail-header__avatar" />
        <div className="ds-detail-header__identity">
          {card
            ? <div className="ds-detail-header__title-row"><Title id={titleId} className="ds-detail-header__title">{title}</Title>{titleAside && <div className="ds-detail-header__aside">{titleAside}</div>}{badges && <div className="ds-detail-header__badges">{badges}</div>}</div>
            : <Title id={titleId} className="ds-detail-header__title">{title}</Title>}
          {meta.map((line, index) => <p key={index} className="ds-detail-header__meta">{line}</p>)}
          {!card && badges && <div className="ds-detail-header__badges">{badges}</div>}
        </div>
        {(actions || actionsNote) && (actionsNote
          ? <div className="ds-detail-header__side">{actions && <div className="ds-detail-header__actions">{actions}</div>}<p className="ds-detail-header__note">{actionsNote}</p></div>
          : <div className="ds-detail-header__actions">{actions}</div>)}
      </div>
      {footer && <div className="ds-detail-header__footer">{footer}</div>}
    </header>
  );
}

/** One part of a `DetailHeader` meta line. Parts on the same line are separated by a thin divider. */
export function DetailHeaderMeta({ children }: { children: ReactNode }) {
  return <span className="ds-detail-header__part">{children}</span>;
}

/**
 * An email and a phone number as `DetailHeader` meta parts on one line (plan 0080): an icon and the value, with the label for screen readers only. A part with no value is left out, and long values wrap.
 * Render nothing to the meta list when both are empty, so the band has no empty line.
 */
export function DetailHeaderContact({ email, phone }: { email?: string; phone?: string }) {
  return (
    <>
      {email && <span className="ds-detail-header__part"><Icon name="mail" size={16} /><span className="sr-only">Email: </span><span className="ds-detail-header__value">{email}</span></span>}
      {phone && <span className="ds-detail-header__part"><Icon name="whatsapp" size={16} /><span className="sr-only">WhatsApp: </span><span className="ds-detail-header__value"><Figure>{phone}</Figure></span></span>}
    </>
  );
}

/**
 * Issue #414: a small status dot inside a `DetailHeader` meta line, before the words it marks ("● Not in GHL"). Decorative: the words carry the meaning.
 * `warning` is the gold warning tone, `success` and `error` the matching tokens.
 */
export function DetailHeaderDot({ tone = "warning" }: { tone?: "warning" | "success" | "error" }) {
  return <span className={`ds-detail-header__dot ds-detail-header__dot--${tone}`} aria-hidden="true" />;
}

/**
 * Issue #414: an icon-only action for a `DetailHeader` card's actions (Message, Edit): a square, borderless button with the icon, `label` as its accessible name and a
 * tooltip on hover or focus. `tooltip` replaces the label in the tooltip, such as why a disabled action is off; the tooltip still shows on a disabled button.
 */
export function DetailHeaderAction({ label, icon, tooltip, className, ...props }: Omit<ComponentProps<"button">, "children" | "aria-label"> & { label: string; icon: IconName; tooltip?: string }) {
  return (
    <Tooltip content={tooltip ?? label}>
      <Button type="button" variant="clear" size="small" aria-label={label} className={["ds-detail-header__icon-action", className].filter(Boolean).join(" ")} {...props}><Icon name={icon} size={18} /></Button>
    </Tooltip>
  );
}
