"use client";
import { useEffect, useState } from "react";
import { cx } from "./utils";

export type SectionNavItem = { id: string; label: string };

/** The id of the section that is current while the page scrolls: the last one whose top has passed the line a third of the way down the screen. Pure, for the scroll handler and its test. */
export function currentSection(tops: readonly { id: string; top: number }[], line: number): string | undefined {
  let current = tops[0]?.id;
  for (const item of tops) if (item.top <= line) current = item.id;
  return current;
}

/**
 * Section navigation (issue #656): a strip of links to the sections of one long page ("Payment", "Player", "Activity"). It sticks to the top while the page scrolls, marks the section
 * in view with `aria-current`, and a click scrolls to it smoothly (instantly under reduced motion) and puts the section in the address. Everything stays on one page, so Ctrl+F and the
 * scroll bar still work. Each `id` must be the id of an element on the page.
 */
export function SectionNav({ items, label = "On this page", className }: { items: readonly SectionNavItem[]; label?: string; className?: string }) {
  const [active, setActive] = useState<string | undefined>(items[0]?.id);
  useEffect(() => {
    const update = () => setActive(currentSection(items.map(item => ({ id: item.id, top: document.getElementById(item.id)?.getBoundingClientRect().top ?? Infinity })), window.innerHeight / 3));
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => { window.removeEventListener("scroll", update); window.removeEventListener("resize", update); };
  }, [items]);
  return (
    <nav className={cx("ds-section-nav", className)} aria-label={label}>
      {items.map(item => (
        <a key={item.id} href={`#${item.id}`} className="ds-section-nav__link" aria-current={item.id === active ? "location" : undefined}
          onClick={event => {
            const target = document.getElementById(item.id);
            if (!target) return;
            event.preventDefault();
            target.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
            window.history.replaceState(window.history.state, "", `#${item.id}`);
            setActive(item.id);
          }}>{item.label}</a>
      ))}
    </nav>
  );
}
