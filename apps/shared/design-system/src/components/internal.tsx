"use client";
import { useEffect, useRef } from "react";
import type { RefObject } from "react";

export { cx, normalizeOptions } from "./utils";
export type { Option, NormalizedOption } from "./utils";

/** Chevron used by the dropdown triggers. */
export function Chevron({ className }: { className: string }) {
  return (
    <svg className={className} viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
      <path d="m6 8 4 4 4-4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Positions a fixed menu under (or above, when space is short) its anchor and keeps it
 * there while the page scrolls or resizes. Mirrors the onboarding dropdown placement.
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
      menuEl.style.width = Math.min(rect.width, width - edge * 2) + "px";
      menuEl.style.left = Math.max(edge, Math.min(rect.left, width - menuEl.offsetWidth - edge)) + "px";
      menuEl.style.maxHeight = Math.max(0, Math.min(maxHeight, flip ? above : below)) + "px";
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
