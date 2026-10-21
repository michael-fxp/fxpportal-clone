"use client";
import { useEffect, useRef } from "react";
import type { FormEvent, ReactNode } from "react";
import { Icon } from "./icons";
import { cx } from "./utils";

export type Crumb = { label: string; href?: string };

/** Path of the current page. The last crumb is the page itself; earlier crumbs with an `href` are links. */
export function Breadcrumbs({ items }: { items: readonly Crumb[] }) {
  return (
    <nav className="navbar__crumbs" aria-label="Breadcrumb">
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
 * Search box for the navbar. Submitting calls `onSubmit`; the shortcut key (default "/") focuses it from anywhere on the page.
 */
export function NavbarSearch({ value, onChange, onSubmit, placeholder = "Search", shortcut = "/", invalid = false, label = "Search" }: {
  value: string; onChange: (value: string) => void; onSubmit?: (value: string) => void;
  placeholder?: string; shortcut?: string | null; invalid?: boolean; label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!shortcut) return;
    const focus = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== shortcut || event.metaKey || event.ctrlKey || target.closest("input,textarea,select,[contenteditable]")) return;
      if (input.current && input.current.offsetParent) { event.preventDefault(); input.current.focus(); }
    };
    document.addEventListener("keydown", focus);
    return () => document.removeEventListener("keydown", focus);
  }, [shortcut]);
  function submit(event: FormEvent) { event.preventDefault(); onSubmit?.(value); }
  return (
    <form className={cx("navbar__search", invalid && "is-invalid")} role="search" onSubmit={submit}>
      <Icon name="search" size={18} />
      <label className="sr-only" htmlFor="navbar-search">{label}</label>
      <input ref={input} id="navbar-search" type="search" value={value} placeholder={placeholder} aria-invalid={invalid || undefined}
        onChange={event => onChange(event.target.value)} onKeyDown={event => { if (event.key === "Escape") { onChange(""); input.current?.blur(); } }} />
      {shortcut && <kbd aria-hidden="true">{shortcut}</kbd>}
    </form>
  );
}

/** Bar across the top of a page: leading controls and breadcrumbs on the left, search and actions on the right. */
export function Navbar({ start, breadcrumbs, search, actions, className }: { start?: ReactNode; breadcrumbs?: readonly Crumb[]; search?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cx("navbar", className)}>
      <div className="navbar__start">{start}{breadcrumbs && breadcrumbs.length > 0 && <Breadcrumbs items={breadcrumbs} />}</div>
      <div className="navbar__end">{search}{actions}</div>
    </div>
  );
}
