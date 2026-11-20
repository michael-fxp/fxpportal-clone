import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";
import { Button, ThemeSelector } from "../src/components";

export type TocLink = { id: string; label: string };
export type TocGroup = { title: string; links: readonly TocLink[] };

/** Every link of the brochure, in page order. Each id is the element the link scrolls to. */
export const brochureToc: readonly TocGroup[] = [
  { title: "Storybook", links: [{ id: "storybook", label: "Storybook" }] },
  { title: "Shell and data", links: [
    { id: "data-table", label: "Tables" }, { id: "search", label: "Search" }, { id: "modal", label: "Modal" }, { id: "tooltip", label: "Tooltip" }, { id: "accordion", label: "Accordion" }, { id: "app-shell", label: "Shell" }, { id: "review-approvals", label: "Review and approvals" },
  ] },
  { title: "Dashboard", links: [
    { id: "kpi", label: "KPI" }, { id: "charts", label: "Charts" }, { id: "map", label: "Map" }, { id: "projects", label: "Projects" }, { id: "kanban", label: "Kanban" },
    { id: "tabs", label: "Tabs" }, { id: "profile", label: "Profile" }, { id: "rail", label: "Rail" }, { id: "layout", label: "Layout" }, { id: "delivery", label: "Delivery" },
    { id: "controls", label: "Controls" }, { id: "files", label: "Files" }, { id: "states", label: "States" },
  ] },
  { title: "Onboarding", links: [
    { id: "panel-design", label: "Onboarding" }, { id: "palette-title", label: "Palette" }, { id: "button-title", label: "Buttons" }, { id: "dropdown-title", label: "Dropdowns" },
    { id: "checkbox-title", label: "Checkbox" }, { id: "dropzone-title", label: "Upload" }, { id: "wizard-title", label: "Wizard" }, { id: "form-section-title", label: "Form sections" },
  ] },
];

export const tocIds = brochureToc.flatMap(group => group.links.map(link => link.id));

/**
 * Which section is current. `targets` are in page order with their top edge in pixels from the viewport top.
 * The current one is the last target whose top has reached `band`. At the bottom of the page the last target wins,
 * because short final sections never reach the band. Before the first target, the first one is current.
 */
export function pickActiveId(targets: readonly { id: string; top: number }[], band: number, atBottom: boolean): string | undefined {
  if (!targets.length) return undefined;
  if (atBottom) return targets[targets.length - 1].id;
  let current = targets[0].id;
  for (const target of targets) if (target.top <= band) current = target.id;
  return current;
}

const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const compactQuery = "(max-width: 1099px)";

/**
 * Contents for the brochure. On wide screens it is a floating island in its own grid column, so it never covers the
 * examples. On narrow screens it becomes a disclosure button above the content. Keyboard: Tab through links, Enter
 * follows a link, Escape closes the compact menu and returns focus to its button.
 */
export function BrochureToc() {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | undefined>(undefined);
  const scrollRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lock = useRef<{ id: string; until: number } | null>(null);
  const firstLinkRef = useRef<HTMLAnchorElement>(null);

  // Track the current section while the page scrolls.
  useEffect(() => {
    const clearLock = () => { lock.current = null; };
    // Measured on every scroll event: 25 targets is cheap, and a frame-based throttle can lag in some browsers.
    const update = () => {
      if (lock.current && performance.now() < lock.current.until) { setActive(lock.current.id); return; }
      lock.current = null;
      const targets = tocIds
        .map(id => document.getElementById(id))
        .filter((el): el is HTMLElement => !!el)
        .map(el => ({ id: el.id, top: el.getBoundingClientRect().top }));
      // A section is current once its top edge has reached the top tenth of the window.
      const band = Math.max(48, window.innerHeight * 0.1);
      const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      setActive(pickActiveId(targets, band, atBottom));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    window.addEventListener("scrollend", clearLock);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scrollend", clearLock);
    };
  }, []);

  // Keep the active link visible inside the island by moving the island's own scroll, never the page's.
  useEffect(() => {
    const box = scrollRef.current;
    if (!box || !active) return;
    const link = box.querySelector<HTMLElement>(`[data-toc-id="${active}"]`);
    if (!link) return;
    const boxRect = box.getBoundingClientRect(), linkRect = link.getBoundingClientRect(), margin = 8;
    const behavior: ScrollBehavior = reducedMotion() ? "auto" : "smooth";
    if (linkRect.top < boxRect.top + margin) box.scrollTo({ top: box.scrollTop + (linkRect.top - boxRect.top) - margin, behavior });
    else if (linkRect.bottom > boxRect.bottom - margin) box.scrollTo({ top: box.scrollTop + (linkRect.bottom - boxRect.bottom) + margin, behavior });
  }, [active]);

  // Compact menu: when it opens, bring the contents into view, then move focus to its first link without scrolling again.
  useEffect(() => {
    if (!open || !window.matchMedia(compactQuery).matches) return;
    asideRef.current?.scrollIntoView({ block: "start", behavior: reducedMotion() ? "auto" : "smooth" });
    firstLinkRef.current?.focus({ preventScroll: true });
  }, [open]);

  function follow(event: MouseEvent<HTMLAnchorElement>, id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    lock.current = { id, until: performance.now() + 1500 };
    setActive(id);
    target.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "start" });
    // Focus the heading of the section (or the target itself when it is a heading): keyboard users continue from there.
    const heading = target.tagName === "H2" ? target : target.querySelector<HTMLElement>("h2") ?? target;
    heading.focus({ preventScroll: true });
    history.replaceState(null, "", `#${id}`);
    if (window.matchMedia(compactQuery).matches) setOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape" && open && window.matchMedia(compactQuery).matches) {
      event.preventDefault();
      setOpen(false);
      asideRef.current?.querySelector<HTMLButtonElement>(".brochure-toc__toggle")?.focus();
    }
  }

  const activeLabel = tocIds.includes(active ?? "") ? brochureToc.flatMap(group => group.links).find(link => link.id === active)?.label : undefined;
  let first = true;

  return (
    <aside ref={asideRef} className="brochure-toc" data-open={open ? "true" : "false"} onKeyDown={onKeyDown}>
      <div className="brochure-toc__head">
        <Button variant="secondary" size="small" className="brochure-toc__toggle" aria-expanded={open} aria-controls="brochure-toc-body" onClick={() => setOpen(value => !value)} icon={open ? "close" : "menu"}>
          
          <span>Contents{activeLabel ? `: ${activeLabel}` : ""}</span>
        </Button>
        <span className="brochure-toc__title">Contents</span>
        <div className="brochure-toc__theme"><ThemeSelector /></div>
      </div>
      <div id="brochure-toc-body" className="brochure-toc__body" ref={bodyRef}>
        <div className="brochure-toc__scroll" ref={scrollRef}>
          <nav aria-label="Brochure contents">
            {brochureToc.map(group => (
              <div className="brochure-toc__group" key={group.title}>
                <p className="brochure-toc__group-title">{group.title}</p>
                <ul>
                  {group.links.map(link => {
                    const isFirst = first;
                    first = false;
                    const current = active === link.id;
                    return (
                      <li key={link.id}>
                        <a ref={isFirst ? firstLinkRef : undefined} href={`#${link.id}`} data-toc-id={link.id} className="brochure-toc__link"
                          aria-current={current ? "location" : undefined} onClick={event => follow(event, link.id)}>
                          {link.label}
                        </a>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </nav>
        </div>
      </div>
    </aside>
  );
}
