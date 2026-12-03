import type { ReactNode } from "react";
import { cx } from "./utils";

export type Crumb = { label: string; href?: string };

/** Path of the current page. The last crumb is the page itself; earlier crumbs with an `href` are links. */
export function Breadcrumbs({ items, label = "Breadcrumb" }: { items: readonly Crumb[]; label?: string }) {
  return (
    <nav className="navbar__crumbs" aria-label={label}>
      <ol>
        {items.map((item, index) => {
          const last = index === items.length - 1;
          return <li key={`${item.label}-${index}`}>{item.href && !last ? <a href={item.href}>{item.label}</a> : <span aria-current={last ? "page" : undefined}>{item.label}</span>}</li>;
        })}
      </ol>
    </nav>
  );
}

/**
 * Bar across the top of a page: leading controls and breadcrumbs on the left, search and actions on the right.
 * `title` (issue #390): the current page's name, shown in bold before the breadcrumbs. A trail of one crumb that only repeats the title is not shown (the Dashboard).
 */
export function Navbar({ start, title, breadcrumbs, search, actions, className }: { start?: ReactNode; title?: string; breadcrumbs?: readonly Crumb[]; search?: ReactNode; actions?: ReactNode; className?: string }) {
  const trail = breadcrumbs && breadcrumbs.length > 0 && !(title && breadcrumbs.length === 1 && breadcrumbs[0].label === title) ? breadcrumbs : null;
  return (
    <div className={cx("navbar", className)}>
      <div className="navbar__start">{start}{title && <p className="navbar__title">{title}</p>}{trail && <Breadcrumbs items={trail} />}</div>
      <div className="navbar__end">{search}{actions}</div>
    </div>
  );
}
