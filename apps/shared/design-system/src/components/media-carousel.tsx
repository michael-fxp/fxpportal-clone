"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Button } from "./button";
import { ModalSection } from "./modal";

/**
 * Issue #700 (Editor Task Modal): a modal section whose thumbnails sit in one scrolling row, with Previous and Next buttons beside the heading (and `actions` to their left, such as
 * Download all). The buttons scroll by most of the visible row and turn off at each end; the thumbnails are buttons themselves, so the keyboard reaches every one and the row follows focus.
 * `notice` is what an action has to say; it goes under the heading row, above the thumbnails.
 * Tiles are `MediaThumbnail`s; they take a fixed width here and every one is 16:9.
 */
export function MediaCarousel({ title, label, actions, notice, children, className }: { title: string; label?: string; actions?: ReactNode; notice?: ReactNode; children: ReactNode; className?: string }) {
  const track = useRef<HTMLDivElement>(null), [edges, setEdges] = useState({ start: true, end: true });
  const measure = useCallback(() => {
    const element = track.current;
    if (!element) return;
    // A pixel of slack: scroll positions can be fractional on high-density screens.
    setEdges(current => { const next = { start: element.scrollLeft <= 1, end: element.scrollLeft + element.clientWidth >= element.scrollWidth - 1 }; return current.start === next.start && current.end === next.end ? current : next; });
  }, []);
  useEffect(() => {
    const element = track.current;
    if (!element) return;
    measure();
    element.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(element);
    for (const child of Array.from(element.children)) observer?.observe(child);
    return () => { element.removeEventListener("scroll", measure); observer?.disconnect(); };
  }, [measure, children]);
  const move = (direction: -1 | 1) => track.current?.scrollBy({ left: direction * Math.max(120, track.current.clientWidth * 0.8), behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  const arrows = (
    <>
      {actions}
      <Button type="button" variant="secondary" size="small" icon="left" aria-label="Previous media" disabled={edges.start} onClick={() => move(-1)} />
      <Button type="button" variant="secondary" size="small" icon="right" aria-label="Next media" disabled={edges.end} onClick={() => move(1)} />
    </>
  );
  return (
    <ModalSection variant="plain" title={title} aside={arrows} className={className}>
      {notice}
      <div ref={track} className="ds-carousel" role="group" aria-roledescription="carousel" aria-label={label ?? title}>{children}</div>
    </ModalSection>
  );
}
