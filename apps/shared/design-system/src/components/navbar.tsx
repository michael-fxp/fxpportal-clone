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
 * The breadcrumbs are the only page name in the bar: the bold page title of issue #390 is gone. The Dashboard shows its one `Dashboard` crumb.
 */
export function Navbar({ start, breadcrumbs, search, actions, className }: { start?: ReactNode; breadcrumbs?: readonly Crumb[]; search?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx("navbar", className)}>
      <div className="navbar__start">{start}{breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}</div>
      <div className="navbar__end">{search}{actions}</div>
    </div>
  );
}
