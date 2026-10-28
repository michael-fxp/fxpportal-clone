"use client";
import { createContext, useContext, useEffect, useId, useState } from "react";
import type { AnchorHTMLAttributes, ComponentType, ReactNode } from "react";
import { ActionMenu } from "./action-menu";
import type { ActionMenuItem } from "./action-menu";
import { Icon } from "./icons";
import { Navbar } from "./navbar";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { activeHref, cx, initials } from "./utils";

export type ShellLink = ComponentType<AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }> | "a";
type ShellContext = { collapsed: boolean; pathname: string; Link: ShellLink; toggle: () => void; openMenu: () => void };
const Shell = createContext<ShellContext>({ collapsed: false, pathname: "/", Link: "a", toggle: () => {}, openMenu: () => {} });

export type SidebarItemData = { label: string; icon: IconName; href?: string; badge?: number | string; disabled?: boolean; hint?: string };
export type SidebarGroupData = {
  title?: string; action?: { label: string; href: string }; items: readonly SidebarItemData[];
  /** The title becomes a button that shows or hides the items, which are indented under it. Needs a `title`; ignored while the sidebar is collapsed to icons. */
  collapsible?: boolean;
};

/**
 * Application frame: a collapsible sidebar card plus the page area. Below 900 px the sidebar is a drawer opened from the navbar's `SidebarToggle`.
 * The sidebar collapses from the navbar's `SidebarToggle`; the state is kept in a cookie so the server can render the right width on the next visit.
 */
export function AppShell({ brand, brandHref = "/", pathname, Link = "a", defaultCollapsed = false, cookieName = "fxp_sidebar", sidebar, sidebarFooter, navbar, contained = false, contentTag = "main", children }: {
  brand: string; brandHref?: string; pathname: string; Link?: ShellLink; defaultCollapsed?: boolean; cookieName?: string;
  /** Sidebar body: usually `SidebarNav`. */
  sidebar: ReactNode;
  /** Pinned to the bottom of the sidebar: usually `SidebarUser`. */
  sidebarFooter?: ReactNode;
  /** The bar above the page. Use `Navbar`; it should include a `SidebarToggle`. Defaults to a bar with only the toggle. */
  navbar?: ReactNode;
  /** Fill a fixed-height parent instead of the viewport (for the gallery). */
  contained?: boolean;
  /** Element for the page area. Keep `main` for a page; use `div` when the shell is a demo inside another page with its own `main`. */
  contentTag?: "main" | "div"; children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed), [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [open]);
  function toggle() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${cookieName}=${next ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }
  return (
    <Shell.Provider value={{ collapsed, pathname, Link, toggle, openMenu: () => setOpen(true) }}>
      <div className={cx("app-shell", contained && "app-shell--contained")} data-collapsed={collapsed || undefined} data-open={open || undefined}>
        <aside className="app-sidebar" id="app-sidebar" aria-label="Main navigation">
          <div className="app-sidebar__brand">
            <Link href={brandHref} className="app-sidebar__logo" aria-label={`${brand} home`}><Logo width={36} alt="" /><span className="app-sidebar__label">{brand}</span></Link>
            <button type="button" className="app-icon-button app-sidebar__close" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="close" /></button>
          </div>
          <div className="app-sidebar__body" onClick={event => { if ((event.target as HTMLElement).closest("a")) setOpen(false); }}>{sidebar}</div>
          {sidebarFooter && <div className="app-sidebar__footer">{sidebarFooter}</div>}
        </aside>
        <div className="app-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
        <div className="app-main">
          <header className="app-topbar">{navbar ?? <Navbar start={<SidebarToggle />} />}</header>
          {contentTag === "div" ? <div className="app-content" id="app-content" tabIndex={0}>{children}</div> : <main className="app-content" id="app-content">{children}</main>}
        </div>
      </div>
    </Shell.Provider>
  );
}

/** Button for the navbar: collapses the sidebar on wide screens and opens the drawer on narrow ones. */
export function SidebarToggle() {
  const { toggle, openMenu } = useContext(Shell);
  return (
    <button type="button" className="app-icon-button" aria-label="Toggle sidebar" aria-controls="app-sidebar" onClick={() => (window.matchMedia("(max-width: 900px)").matches ? openMenu() : toggle())}>
      <Icon name="collapse" />
    </button>
  );
}

/** Avatar, name and role. The chip opens a menu (for example Workspaces and Sign out). */
export function SidebarUser({ name, role, menu }: { name: string; role: string; menu: readonly ActionMenuItem[] }) {
  return (
    <div className="app-user">
      <ActionMenu label={`${initials(name)} ${name} ${role}, account menu`} items={menu} placement="start" className="app-user__trigger">
        <span className="app-avatar" aria-hidden="true">{initials(name)}</span>{" "}
        <span className="app-user__text app-sidebar__label"><strong>{name}</strong>{" "}<small>{role}</small></span>
        <Icon name="chevron-up" size={18} className="app-sidebar__label" />
      </ActionMenu>
    </div>
  );
}

function SidebarItem({ item, current }: { item: SidebarItemData; current?: string }) {
  const { collapsed, Link } = useContext(Shell);
  const body = <>
    <Icon name={item.icon} />
    <span className="app-sidebar__label">{item.label}</span>
    {item.badge !== undefined && <span className="app-badge">{item.badge}</span>}
    {item.disabled && item.hint && <span className="app-sidebar__hint app-sidebar__label">{item.hint}</span>}
  </>;
  const title = collapsed ? item.label : item.disabled ? item.hint : undefined;
  if (item.disabled || !item.href) return <span className="app-nav-item is-disabled" aria-disabled="true" title={title}>{body}</span>;
  const active = item.href === current;
  return <Link href={item.href} className={cx("app-nav-item", active && "is-active")} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined} title={title}>{body}</Link>;
}

/** Total of the numeric badges of `items` (text badges such as "Soon" are ignored), shown on a collapsible group's toggle while it is closed. 0 when there is nothing to show. */
export function closedBadgeTotal(items: readonly SidebarItemData[]) {
  return items.reduce((sum, item) => sum + (typeof item.badge === "number" && item.badge > 0 ? item.badge : 0), 0);
}

/** The toggle of a collapsible group: the title, the badge total only while the group is closed (open, the count sits on its item), and the chevron. The badge is part of the button's name. */
export function SidebarGroupToggle({ title, items, open, controls, onToggle }: { title: string; items: readonly SidebarItemData[]; open: boolean; controls: string; onToggle: () => void }) {
  const total = open ? 0 : closedBadgeTotal(items);
  return (
    <button type="button" className="app-nav-title app-nav-toggle app-sidebar__label" aria-expanded={open} aria-controls={controls} onClick={onToggle}>
      <span>{title}</span>{total > 0 && <span className="app-badge app-nav-toggle__badge">{total}</span>}<Icon name="chevron" size={16} />
    </button>
  );
}

/** One group of the sidebar. A `collapsible` group has a toggle title (open by default, and opened again whenever the current page is inside it) and indented items. While it is closed the toggle carries the total of its items' numeric badges. */
export function SidebarGroup({ group, current }: { group: SidebarGroupData; current?: string }) {
  const { collapsed, Link } = useContext(Shell);
  const id = useId(), foldable = !!group.collapsible && !!group.title;
  const [open, setOpen] = useState(true);
  const holdsCurrent = current !== undefined && group.items.some(item => item.href === current);
  useEffect(() => { if (holdsCurrent) setOpen(true); }, [holdsCurrent]);
  const items = group.items.map(item => <SidebarItem key={item.label} item={item} current={current} />);
  if (!foldable) {
    return (
      <div className="app-nav-group">
        {group.title && (
          <div className="app-nav-title app-sidebar__label"><span>{group.title}</span>{group.action && <Link href={group.action.href} aria-label={group.action.label}><Icon name="plus" size={16} /></Link>}</div>
        )}
        {items}
      </div>
    );
  }
  return (
    <div className="app-nav-group app-nav-group--collapsible">
      <SidebarGroupToggle title={group.title as string} items={group.items} open={open} controls={id} onToggle={() => setOpen(value => !value)} />
      <div id={id} className="app-nav-sub" hidden={!open && !collapsed}>{items}</div>
    </div>
  );
}

/** Navigation groups. */
export function SidebarNav({ groups }: { groups: readonly SidebarGroupData[] }) {
  const { Link, pathname } = useContext(Shell);
  // One item is current: the most specific match, so a parent address and its child pages are not both lit.
  const current = activeHref(pathname, groups.flatMap(group => group.items).filter(item => item.href && !item.disabled).map(item => item.href as string));
  return (
    <nav className="app-nav" aria-label="Sections">
      {groups.map((group, index) => <SidebarGroup key={group.title ?? index} group={group} current={current} />)}
    </nav>
  );
}
