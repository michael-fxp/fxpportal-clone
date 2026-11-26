import type { ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * The paid player's Membership page (portal issue #233, Premium Directions screen 12), mobile first in the player shell. Flat solid surfaces, FXP gold on dark.
 * - `MemberCard`: the member's card: an eyebrow, the name in capitals, the member number and "Member since <date>", then optional facts (`MemberFacts`).
 *   Issue #300: the eyebrow, name and id sit in a face (`.ds-member-card__face`), drawn as a metal card with embossed tracking inside the player frame.
 * - `MemberFacts`: label and value rows (program, windows, investment), with an optional second line under a value.
 *   Issue #300: a fact with `tone: "positive"` (Paid in full) shows a check-circle before the value, in the positive green inside the player frame.
 * - `DocumentLink`: one document row (icon, title, a short line) that opens a link; `DocumentList` holds them, with an optional note under the list.
 */
export function MemberCard({ eyebrow = "Member", name, number, numberLabel = "Member number", since, children, className }: {
  eyebrow?: string; name: string; number: string; numberLabel?: string; since: string; children?: ReactNode; className?: string;
}) {
  return (
    <section className={cx("ds-member-card", className)} aria-label={`${eyebrow}: ${name}`}>
      <div className="ds-member-card__face">
        <p className="ds-member-card__eyebrow">{eyebrow}</p>
        <h1 className="ds-member-card__name ds-display">{name}</h1>
        <dl className="ds-member-card__id">
          <div><dt>{numberLabel}</dt><dd className="fxp-figure">{number}</dd></div>
          <div><dt className="sr-only">Since</dt><dd>{since}</dd></div>
        </dl>
      </div>
      {children}
    </section>
  );
}

export type MemberFact = { label: string; value: ReactNode; detail?: ReactNode; tone?: "positive" };
export function MemberFacts({ facts, label, className }: { facts: readonly MemberFact[]; label: string; className?: string }) {
  return (
    <dl className={cx("ds-member-facts", className)} aria-label={label}>
      {facts.map(fact => (
        <div key={fact.label} className="ds-member-facts__row">
          <dt>{fact.label}</dt>
          <dd data-tone={fact.tone}>{fact.tone === "positive" ? <span className="ds-member-facts__positive"><Icon name="check-circle" size={16} weight="fill" />{fact.value}</span> : fact.value}{fact.detail && <span className="ds-member-facts__detail">{fact.detail}</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

export function DocumentList({ children, note, label, className }: { children?: ReactNode; /** A line under the list (for example "Your invoice shows here once it is issued."). */ note?: ReactNode; label: string; className?: string }) {
  return (
    <div className={cx("ds-document-list", className)}>
      <ul aria-label={label}>{children}</ul>
      {note && <p className="ds-document-list__note">{note}</p>}
    </div>
  );
}

export function DocumentLink({ href, title, line, icon = "file-pdf", newTab = false }: { href: string; title: string; line?: ReactNode; icon?: IconName; newTab?: boolean }) {
  return (
    <li className="ds-document-link">
      <a href={href} {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>
        <Icon name={icon} size={22} />
        <span className="ds-document-link__text"><span className="ds-document-link__title">{title}</span>{line && <span className="ds-document-link__line">{line}</span>}</span>
        <Icon name="right" size={18} className="ds-document-link__go" />
      </a>
    </li>
  );
}
