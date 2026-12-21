"use client";
import { StatusBadge } from "./status-badge";
import { createContext, useContext, useEffect, useId, useState } from "react";
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ComponentType, ReactNode } from "react";
import { ActionMenu } from "./action-menu";
import type { ActionMenuItem } from "./action-menu";
import { Icon } from "./icons";
import { Navbar } from "./navbar";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { Skeleton } from "./skeleton";
import { activeHref, cx, initials } from "./utils";
import { avatarArt } from "./avatar-art";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";

export type ShellLink = ComponentType<AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }> | "a";
type ShellContext = { collapsed: boolean; pathname: string; Link: ShellLink; openMenu: () => void };
const Shell = createContext<ShellContext>({ collapsed: false, pathname: "/", Link: "a", openMenu: () => {} });

export type SidebarItemData = {
  label: string; icon: IconName; href?: string; badge?: number | string; disabled?: boolean; hint?: string;
  /** Portal issue #537: the badge's count is still loading. A badge-sized `Skeleton` holds its place (and width) until the count arrives; `badge` is ignored meanwhile. */
  badgeLoading?: boolean;
  /** Show this item under the item before it, indented and joined by a tree line. */
  nested?: boolean;
};
export type SidebarGroupData = {
  title?: string; action?: { label: string; href: string }; items: readonly SidebarItemData[];
  /** The title becomes a button that shows or hides the items. Needs a `title`; ignored while the sidebar is collapsed to icons. */
  collapsible?: boolean;
  /** Push this group to the bottom of the sidebar, above the footer. Use it on the last group. */
  pinned?: boolean;
};

/**
 * Application frame: a collapsible sidebar plus the page area. The sidebar collapses from the button in its brand row; the state is kept in a cookie so the server can render the right
 * width on the next visit. Below 900 px the sidebar is a drawer opened from the navbar's `SidebarToggle`; a link or an element with `data-close-drawer` in the sidebar body closes it.
 */
export function AppShell({ brand, brandHref = "/", pathname, Link = "a", defaultCollapsed = false, cookieName = "fxp_sidebar", sidebar, sidebarFooter, navbar, contained = false, inset = false, contentTag = "main", children }: {
  brand: string; brandHref?: string; pathname: string; Link?: ShellLink; defaultCollapsed?: boolean; cookieName?: string;
  /** Sidebar body: usually `SidebarNav`. */
  sidebar: ReactNode;
  /** Pinned to the bottom of the sidebar: usually `SidebarUser`. */
  sidebarFooter?: ReactNode;
  /** The bar above the page. Use `Navbar`; it should include a `SidebarToggle` to open the drawer on narrow screens. Defaults to a bar with only the toggle. */
  navbar?: ReactNode;
  /** Fill a fixed-height parent instead of the viewport (for the gallery). */
  contained?: boolean;
  /** The page area (top bar and content) sits in a rounded card beside the sidebar, on the sidebar's colour (the player portal). A narrow screen keeps the full-width page. */
  inset?: boolean;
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
    <Shell.Provider value={{ collapsed, pathname, Link, openMenu: () => setOpen(true) }}>
      <div className={cx("app-shell", contained && "app-shell--contained", inset && "app-shell--inset")} data-collapsed={collapsed || undefined} data-open={open || undefined}>
        <aside className="app-sidebar" id="app-sidebar" aria-label="Main navigation">
          <div className="app-sidebar__brand">
            <Link href={brandHref} className="app-sidebar__logo" aria-label={`${brand} home`}><Logo width={36} alt="" /><span className="app-sidebar__label">{brand}</span></Link>
            <button type="button" className="app-icon-button app-sidebar__collapse" aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-controls="app-sidebar" aria-expanded={!collapsed} onClick={toggle}><Icon name={collapsed ? "chevrons-right" : "chevrons-left"} size={14} /></button>
            <button type="button" className="app-icon-button app-sidebar__close" aria-label="Close menu" onClick={() => setOpen(false)}><Icon name="close" /></button>
          </div>
          <div className="app-sidebar__body" onClick={event => { if ((event.target as HTMLElement).closest("a, [data-close-drawer]")) setOpen(false); }}>{sidebar}</div>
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

/** Whether the app shell's sidebar is collapsed to icons (false outside a shell). */
export const useSidebarCollapsed = () => useContext(Shell).collapsed;

/** Button for the navbar that opens the sidebar drawer. It shows only below 900 px; on wider screens the sidebar collapses from the button in its own brand row. */
export function SidebarToggle() {
  const { openMenu } = useContext(Shell);
  return (
    <button type="button" className="app-icon-button app-sidebar-toggle" aria-label="Open menu" aria-controls="app-sidebar" onClick={openMenu}>
      <Icon name="menu" />
    </button>
  );
}

/** Width, in letters, that one row of pills holds on the sidebar card (see `sidebarPills`). */
export const SIDEBAR_PILL_UNITS = 26;
/** A pill costs its letters plus 3 letters of padding and gap. */
const pillUnits = (pill: string) => pill.length + 3;

/**
 * The pills the sidebar card shows (issue #698): the role and every badge while they fit one row. When they do not, the role and the first badge with the number of
 * badges left out after it ("CV & Profiles +2", in the same pill so the card keeps one row), and `more` is that number. One badge never collapses, so a card with a single badge
 * (Admin and Approver, Staff and Editor) is unchanged.
 */
export function sidebarPills(role: string, badges: readonly string[], units = SIDEBAR_PILL_UNITS): { shown: string[]; more: number } {
  const all = [role, ...badges];
  if (badges.length < 2 || all.reduce((sum, pill) => sum + pillUnits(pill), 0) <= units) return { shown: all, more: 0 };
  const more = badges.length - 1;
  return { shown: [role, `${badges[0]} +${more}`], more };
}

/**
 * Avatar, name, and the role plus any `badges` (for example Approver, or a staff member's workspaces) as pills; too many for one row show the first badge and "+n",
 * with the full list in the pills' title and the button's name. The chip opens a menu (for example Workspaces and Sign out). With `email` the avatar is the Lorelei drawing seeded by it, else initials.
 */
export function SidebarUser({ name, role, email, badges = [], menu }: { name: string; role: string; email?: string; badges?: readonly string[]; menu: readonly ActionMenuItem[] }) {
  const pills = [role, ...badges], { shown, more } = sidebarPills(role, badges);
  return (
    <div className="app-user">
      <ActionMenu label={`${initials(name)} ${name} ${pills.join(" ")}, account menu`} items={menu} placement="start" className="app-user__trigger">
        <span className={cx("app-avatar", email?.trim() && "app-avatar--art")} aria-hidden="true">{email?.trim() ? <img src={avatarArt(email)} alt="" /> : initials(name)}</span>{" "}
        <span className="app-user__text app-sidebar__label"><strong>{name}</strong>{" "}<span className="app-user__badges" title={more ? pills.join(", ") : undefined}>{shown.map((pill, index) => <span key={pill}>{index > 0 && " "}<StatusBadge tone={index === 0 ? "neutral" : "info"}>{pill}</StatusBadge></span>)}</span></span>
      </ActionMenu>
    </div>
  );
}

function SidebarItem({ item, current }: { item: SidebarItemData; current?: string }) {
  const { collapsed, Link } = useContext(Shell);
  const body = <>
    <Icon name={item.icon} />
    <span className="app-sidebar__label">{item.label}</span>
    {item.badgeLoading ? <Skeleton className="app-badge-skeleton" width={20} height={18} /> : item.badge !== undefined && <span className="app-badge">{item.badge}</span>}
    {item.disabled && item.hint && <span className="app-sidebar__hint app-sidebar__label">{item.hint}</span>}
  </>;
  const title = collapsed ? item.label : item.disabled ? item.hint : undefined;
  const nested = item.nested && "app-nav-item--nested";
  if (item.disabled || !item.href) return <span className={cx("app-nav-item", nested, "is-disabled")} aria-disabled="true" title={title}>{body}</span>;
  const active = item.href === current;
  return <Link href={item.href} className={cx("app-nav-item", nested, active && "is-active")} aria-current={active ? "page" : undefined} aria-label={collapsed ? item.label : undefined} title={title}>{body}</Link>;
}

/** Total of the numeric badges of `items` (text badges such as "Soon" are ignored), shown on a collapsible group's toggle while it is closed. 0 when there is nothing to show. */
export function closedBadgeTotal(items: readonly SidebarItemData[]) {
  return items.reduce((sum, item) => sum + (typeof item.badge === "number" && item.badge > 0 ? item.badge : 0), 0);
}

/** The toggle of a collapsible group: the title, the badge total only while the group is closed (open, the count sits on its item), and the chevron. The badge is part of the button's name. */
export function SidebarGroupToggle({ title, items, open, controls, onToggle, onClick, ...rest }: { title: string; items: readonly SidebarItemData[]; open: boolean; controls: string; onToggle?: () => void }
  & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "type" | "className" | "aria-expanded" | "aria-controls">) {
  const total = open ? 0 : closedBadgeTotal(items);
  // `rest` and `onClick` come from the Radix Collapsible trigger when the toggle sits in a SidebarGroup; the toggle's own state and ids win over Radix's.
  const { "aria-expanded": _expanded, "aria-controls": _controls, ...attributes } = rest as typeof rest & { "aria-expanded"?: unknown; "aria-controls"?: unknown };
  return (
    <button type="button" className="app-nav-title app-nav-toggle app-sidebar__label" aria-expanded={open} aria-controls={controls} {...attributes} onClick={event => { onClick?.(event); onToggle?.(); }}>
      <span>{title}</span>{total > 0 && <span className="app-badge app-nav-toggle__badge">{total}</span>}<Icon name="chevron" size={16} />
    </button>
  );
}

/** One group of the sidebar. A `collapsible` group has a toggle title (open by default, and opened again whenever the current page is inside it). While it is closed the toggle carries the total of its items' numeric badges. */
export function SidebarGroup({ group, current }: { group: SidebarGroupData; current?: string }) {
  const { collapsed, Link } = useContext(Shell);
  const id = useId(), foldable = !!group.collapsible && !!group.title;
  const [open, setOpen] = useState(true);
  const holdsCurrent = current !== undefined && group.items.some(item => item.href === current);
  useEffect(() => { if (holdsCurrent) setOpen(true); }, [holdsCurrent]);
  const items = group.items.map(item => <SidebarItem key={item.label} item={item} current={current} />);
  const pinned = group.pinned && "app-nav-group--pinned";
  if (!foldable) {
    return (
      <div className={cx("app-nav-group", pinned)}>
        {group.title && (
          <div className="app-nav-title app-sidebar__label"><span>{group.title}</span>{group.action && <Link href={group.action.href} aria-label={group.action.label}><Icon name="plus" size={16} /></Link>}</div>
        )}
        {items}
      </div>
    );
  }
  // A shadcn/Radix Collapsible. While the sidebar is collapsed to icons every group shows its items, so the content stays open then.
  return (
    <Collapsible asChild open={open || collapsed} onOpenChange={setOpen}>
      <div className={cx("app-nav-group app-nav-group--collapsible", pinned)}>
        <CollapsibleTrigger asChild><SidebarGroupToggle title={group.title as string} items={group.items} open={open} controls={id} /></CollapsibleTrigger>
        <CollapsibleContent id={id} className="app-nav-sub">{items}</CollapsibleContent>
      </div>
    </Collapsible>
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
