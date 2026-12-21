"use client";
import { useEffect, useState } from "react";
import { focusRegion } from "./focus";
import { cx } from "./utils";

/** `count` (issue #690) is a small figure after the label, such as the number of events in Activity. */
export type SectionNavItem = { id: string; label: string; count?: number };

/** The id of the section that is current while the page scrolls: the last one whose top has passed the line a third of the way down the screen. Pure, for the scroll handler and its test. */
export function currentSection(tops: readonly { id: string; top: number }[], line: number): string | undefined {
  let current = tops[0]?.id;
  for (const item of tops) if (item.top <= line) current = item.id;
  return current;
}

/**
 * Section navigation (issue #656): a strip of links to the sections of one long page ("Payment", "Player", "Activity"). It sticks to the top while the page scrolls, marks the section
 * in view with `aria-current`, and a click scrolls to it smoothly (instantly under reduced motion), puts the section in the address and moves focus to the section, so the next Tab
 * starts inside it and a screen reader reads where it landed. Everything stays on one page, so Ctrl+F and the scroll bar still work. Each `id` must be the id of an element on the page.
 * The scroll listeners follow the ids, not the array, so an `items` array made on every render does not rebind them.
 */
export function SectionNav({ items, label = "On this page", className }: { items: readonly SectionNavItem[]; label?: string; className?: string }) {
  const [active, setActive] = useState<string | undefined>(items[0]?.id);
  const ids = items.map(item => item.id).join(" ");
  useEffect(() => {
    const sections = ids ? ids.split(" ") : [];
    const update = () => setActive(currentSection(sections.map(id => ({ id, top: document.getElementById(id)?.getBoundingClientRect().top ?? Infinity })), window.innerHeight / 3));
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, [ids]);
  return (
    <nav className={cx("ds-section-nav", className)} aria-label={label}>
      {items.map(item => (
        <a key={item.id} href={`#${item.id}`} className="ds-section-nav__link" aria-current={item.id === active ? "location" : undefined}
          onClick={event => {
            const target = document.getElementById(item.id);
            if (!target) return;
            event.preventDefault();
            target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            focusRegion(target);
            window.history.replaceState(window.history.state, "", `#${item.id}`);
            setActive(item.id);
          }}>{item.label}{item.count !== undefined && <span className="ds-section-nav__count">{item.count}</span>}</a>
      ))}
    </nav>
  );
}
