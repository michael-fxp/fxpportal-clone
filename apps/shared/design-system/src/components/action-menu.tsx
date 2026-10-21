"use client";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { cx, useOutside } from "./internal";

export type ActionMenuItem = { label: string; onSelect: () => void; tone?: "danger"; disabled?: boolean };

/**
 * Button that opens a floating card of commands. By default it is a "···" button for table rows;
 * pass `children` for a custom trigger (for example a user chip) and `placement="start"` to align the card to its left edge.
 */
export function ActionMenu({ label, items, className, children, placement = "end" }: { label: string; items: readonly ActionMenuItem[]; className?: string; children?: ReactNode; placement?: "start" | "end" }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLSpanElement>(null), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null);
  const id = useId();
  useOutside(open, wrap, () => setOpen(false));

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = trigger.current, card = menu.current;
      if (!anchor || !card) return;
      const rect = anchor.getBoundingClientRect(), edge = 12, gap = 6;
      const flip = window.innerHeight - rect.bottom - gap - edge < card.offsetHeight && rect.top > window.innerHeight - rect.bottom;
      if (placement === "start") {
        card.style.left = Math.max(edge, rect.left) + "px"; card.style.right = "auto"; card.style.minWidth = rect.width + "px";
      } else card.style.right = Math.max(edge, document.documentElement.clientWidth - rect.right) + "px";
      card.style.top = flip ? "auto" : rect.bottom + gap + "px";
      card.style.bottom = flip ? window.innerHeight - rect.top + gap + "px" : "auto";
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  }, [open, placement]);

  useEffect(() => { if (open) enabled()[0]?.focus(); }, [open]);

  function enabled() { return [...(menu.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])]; }
  function close(restoreFocus = true) { setOpen(false); if (restoreFocus) trigger.current?.focus(); }
  function onMenuKey(event: KeyboardEvent) {
    const buttons = enabled(), index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => { event.preventDefault(); buttons[(next + buttons.length) % buttons.length]?.focus(); };
    if (event.key === "ArrowDown") move(index + 1);
    else if (event.key === "ArrowUp") move(index - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(buttons.length - 1);
    else if (event.key === "Escape") { event.preventDefault(); close(); }
    else if (event.key === "Tab") close(false);
  }

  return (
    <span className="ds-action-menu-wrap" ref={wrap}>
      <button ref={trigger} type="button" className={cx(!children && "ds-action-trigger", className)} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={() => setOpen(!open)} onKeyDown={event => { if (event.key === "ArrowDown" && !open) { event.preventDefault(); setOpen(true); } }}>
        {children ?? <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>}
      </button>
      {open && (
        <div ref={menu} id={id} className="ds-action-menu" role="menu" aria-label={label} onKeyDown={onMenuKey}>
          {items.map(item => (
            <button key={item.label} type="button" role="menuitem" className={cx(item.tone === "danger" && "is-danger")} disabled={item.disabled}
              onClick={() => { close(); item.onSelect(); }}>{item.label}</button>
          ))}
        </div>
      )}
    </span>
  );
}
