"use client";
import { createContext, useContext, useEffect, useRef, useState } from "react";
import type { AnchorHTMLAttributes, ComponentType, ReactNode } from "react";
import { ActionMenu } from "./action-menu";
import type { ActionMenuItem } from "./action-menu";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { cx, initials, isActivePath } from "./utils";

export type ShellLink = ComponentType<AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }> | "a";
type ShellContext = { collapsed: boolean; pathname: string; Link: ShellLink };
const Shell = createContext<ShellContext>({ collapsed: false, pathname: "/", Link: "a" });

export type SidebarItemData = { label: string; icon: IconName; href?: string; badge?: number | string; disabled?: boolean; hint?: string };
export type SidebarGroupData = { title?: string; action?: { label: string; href: string }; items: readonly SidebarItemData[] };

/**
 * Application frame: a collapsible sidebar card plus the page area. Below 900 px the sidebar is a drawer opened from the top bar.
 * The collapsed state is kept in a cookie so the server can render the right width on the next visit.
 */
export function AppShell({ brand, brandHref = "/", pathname, Link = "a", defaultCollapsed = false, cookieName = "fxp_sidebar", sidebar, topbarActions, contained = false, children }: {
  brand: string; brandHref?: string; pathname: string; Link?: ShellLink; defaultCollapsed?: boolean; cookieName?: string;
  /** Sidebar body: usually `SidebarUser`, `SidebarSearch` and `SidebarNav`. */
  sidebar: ReactNode; topbarActions?: ReactNode;
  /** Fill a fixed-height parent instead of the viewport (for the gallery). */
  contained?: boolean; children: ReactNode;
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
    <Shell.Provider value={{ collapsed, pathname, Link }}>
      <div className={cx("app-shell", contained && "app-shell--contained")} data-collapsed={collapsed || undefined} data-open={open || undefined}>
        <aside className="app-sidebar" id="app-sidebar" aria-label="Main navigation">
          <div className="app-sidebar__brand">
            <Link href={brandHref} className="app-sidebar__logo" aria-label={`${brand} home`}><Logo width={36} alt="" /><span className="app-sidebar__label">{brand}</span></Link>
            <button type="button" className="app-icon-button app-sidebar__close" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="close" /></button>
          </div>
          <div className="app-sidebar__body" onClick={event => { if ((event.target as HTMLElement).closest("a")) setOpen(false); }}>{sidebar}</div>
          <button type="button" className="app-sidebar__collapse" aria-pressed={collapsed} aria-label={collapsed ? "Expand menu" : "Collapse menu"} title={collapsed ? "Expand menu" : undefined} onClick={toggle}>
            <Icon name="collapse" /><span className="app-sidebar__label">Collapse menu</span>
          </button>
        </aside>
        <div className="app-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />
        <div className="app-main">
          <header className="app-topbar">
            <button type="button" className="app-icon-button app-topbar__menu" aria-label="Open menu" aria-expanded={open} aria-controls="app-sidebar" onClick={() => setOpen(true)}><Icon name="menu" /></button>
            <Link href={brandHref} className="app-topbar__brand" aria-label={`${brand} home`}><Logo width={28} alt="" /><span>{brand}</span></Link>
            <div className="app-topbar__actions">{topbarActions}</div>
          </header>
          <main className="app-content" id="app-content">{children}</main>
        </div>
      </div>
    </Shell.Provider>
  );
}

/** Avatar, name and role. The chip opens a menu (for example Workspaces and Sign out). */
export function SidebarUser({ name, role, menu }: { name: string; role: string; menu: readonly ActionMenuItem[] }) {
  return (
    <div className="app-user">
      <ActionMenu label={`${name}, account menu`} items={menu} placement="start" className="app-user__trigger">
        <span className="app-avatar" aria-hidden="true">{initials(name)}</span>
        <span className="app-user__text app-sidebar__label"><strong>{name}</strong><small>{role}</small></span>
        <Icon name="chevron" size={18} className="app-sidebar__label" />
      </ActionMenu>
    </div>
  );
}

/** Filter box for the navigation. Press "/" anywhere to focus it. */
export function SidebarSearch({ value, onChange, placeholder = "Search" }: { value: string; onChange: (value: string) => void; placeholder?: string }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const focus = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || target.closest("input,textarea,select,[contenteditable]")) return;
      if (input.current && input.current.offsetParent) { event.preventDefault(); input.current.focus(); }
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, []);
  return (
    <label className="app-search">
      <Icon name="search" size={18} />
      <span className="sr-only">Filter navigation</span>
      <input ref={input} type="search" value={value} placeholder={placeholder} onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Escape") onChange(""); }} />
      <kbd aria-hidden="true">/</kbd>
    </label>
  );
}

function SidebarItem({ item }: { item: SidebarItemData }) {
  const { collapsed, pathname, Link } = useContext(Shell);
  const body = <>
    <Icon name={item.icon} />
    <span className="app-sidebar__label">{item.label}</span>
    {item.badge !== undefined && <span className="app-badge">{item.badge}</span>}
    {item.disabled && item.hint && <span className="app-sidebar__hint app-sidebar__label">{item.hint}</span>}
  </>;
  const title = collapsed ? item.label : item.disabled ? item.hint : undefined;
  if (item.disabled || !item.href) return <span className="app-nav-item is-disabled" aria-disabled="true" title={title}>{body}</span>;
  const active = isActivePath(pathname, item.href);
  return <Link href={item.href} className={cx("app-nav-item", active && "is-active")} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined} title={title}>{body}</Link>;
}

/** Navigation groups. `query` hides items (and groups) that do not match. */
export function SidebarNav({ groups, query = "" }: { groups: readonly SidebarGroupData[]; query?: string }) {
  const { Link } = useContext(Shell);
  const needle = query.trim().toLowerCase();
  const visible = groups.map(group => ({ ...group, items: group.items.filter(item => !needle || item.label.toLowerCase().includes(needle)) })).filter(group => group.items.length);
  if (!visible.length) return <p className="app-nav-empty app-sidebar__label" role="status">Nothing matches “{query}”.</p>;
  return (
    <nav className="app-nav" aria-label="Sections">
      {visible.map((group, index) => (
        <div className="app-nav-group" key={group.title ?? index}>
          {group.title && (
            <div className="app-nav-title app-sidebar__label"><span>{group.title}</span>{group.action && <Link href={group.action.href} aria-label={group.action.label}><Icon name="plus" size={16} /></Link>}</div>
          )}
          {group.items.map(item => <SidebarItem key={item.label} item={item} />)}
        </div>
      ))}
    </nav>
  );
}
