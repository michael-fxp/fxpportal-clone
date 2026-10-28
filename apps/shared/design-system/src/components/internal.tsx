"use client";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { Icon } from "./icons";

export { cx, normalizeOptions } from "./utils";
export type { Option, NormalizedOption } from "./utils";

/** Chevron used by the dropdown triggers. */
export function Chevron({ className }: { className: string }) {
  return <Icon name="chevron" className={className} />;
}

/**
 * Horizontal placement of a dropdown list: as wide as its content (at least `minWidth`, at most the
 * window less `edge` each side), left edge on the anchor and pulled back so it stays inside the window.
 */
export function menuBox({ anchorLeft, contentWidth, viewportWidth, edge, minWidth }: { anchorLeft: number; contentWidth: number; viewportWidth: number; edge: number; minWidth: number }) {
  const width = Math.min(Math.max(contentWidth, minWidth), Math.max(0, viewportWidth - edge * 2));
  return { left: Math.max(edge, Math.min(anchorLeft, viewportWidth - width - edge)), width };
}

/**
 * Positions a fixed menu under (or above, when space is short) its anchor and keeps it
 * there while the page scrolls or resizes. The list is as wide as its longest option (200px at least),
 * not as wide as its field. Mirrors the onboarding dropdown placement.
 */
export function useFloatingMenu(open: boolean, anchor: RefObject<HTMLElement | null>, menu: RefObject<HTMLElement | null>, flipBelow: number, maxHeight: number) {
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const anchorEl = anchor.current, menuEl = menu.current;
      if (!anchorEl || !menuEl) return;
      const rect = anchorEl.getBoundingClientRect(), edge = 12, gap = 6;
      const width = document.documentElement.clientWidth, height = window.innerHeight;
      const below = height - rect.bottom - gap - edge, above = rect.top - gap - edge;
      const flip = below < flipBelow && above > below;
      menuEl.style.width = "max-content";
      menuEl.style.maxHeight = Math.max(0, Math.min(maxHeight, flip ? above : below)) + "px";
      const box = menuBox({ anchorLeft: rect.left, contentWidth: Math.ceil(menuEl.getBoundingClientRect().width), viewportWidth: width, edge, minWidth: 200 });
      menuEl.style.width = box.width + "px";
      menuEl.style.left = box.left + "px";
      menuEl.style.top = flip ? "auto" : Math.max(edge, rect.bottom + gap) + "px";
      menuEl.style.bottom = flip ? Math.max(edge, height - rect.top + gap) + "px" : "auto";
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place); window.removeEventListener("scroll", place, true); };
  });
}

/** Calls `onOutside` when a pointer press or focus lands outside `ref` while `active`. */
export function useOutside(active: boolean, ref: RefObject<HTMLElement | null>, onOutside: () => void) {
  const callback = useRef(onOutside);
  callback.current = onOutside;
  useEffect(() => {
    if (!active) return;
    const check = (event: Event) => { if (ref.current && !ref.current.contains(event.target as Node)) callback.current(); };
    document.addEventListener("pointerdown", check);
    document.addEventListener("focusin", check);
    return () => { document.removeEventListener("pointerdown", check); document.removeEventListener("focusin", check); };
  }, [active, ref]);
}
