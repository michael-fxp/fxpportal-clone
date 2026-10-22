# 0015 Floating table of contents: progress and evidence

Spec: `docs/6-delivery-planning/0015_floating_table_of_contents.md`.

Status: **complete for the spec.** Not committed. No deployment.

## What changed

The brochure's sticky horizontal bar is replaced by a contents component that is:

- **Wide screens (1100 px and up):** a floating island at the left of the page. It is sticky, scrolls internally when the list is longer than the window, and has its own rounded surface, border and shadow (the `popover` token). A grid column reserves its width, so the examples never sit under it.
- **Narrow screens (below 1100 px):** a compact disclosure. A button shows "Contents: <current section>". Opening it brings the contents into view, moves focus to its first link without scrolling, and expands the list in the page flow (no overlay, so nothing is covered). Escape closes it and returns focus to the button. Choosing a link closes it and focuses that section's heading.

Files:

- `preview/brochure-toc.tsx` (new): `BrochureToc`, `brochureToc` (25 links in three groups), `tocIds`, `pickActiveId`.
- `preview/main.tsx`: the old bar is removed; the page wraps the content in `brochure-layout` next to `BrochureToc`. Section targets are focusable (`tabIndex={-1}`).
- `preview/brochure-kit.tsx`: section containers and their headings are focusable targets.
- `preview/page.css`: island, disclosure and link styles; old bar styles removed. Reduced-motion removes link transitions.
- `tests/interactions.test.tsx`: 2 new tests (19 in total).

Brochure content is unchanged: 13 sections, 38 examples, and all 25 links from the previous bar.

## How tracking works

- Each section's top edge is measured on every scroll and resize event. The active section is the last target whose top has reached the top tenth of the window (48 px minimum). At the bottom of the page the last section is active, so short final sections still highlight.
- After a link is chosen, the chosen link is held as active for up to 1.5 s, or until the browser reports the end of scrolling, so the highlight does not flicker through sections during a smooth scroll.
- The island scrolls itself so the active link is in view. It never scrolls the page.
- Motion: with reduced motion requested, jumps and island scrolling are instant, and transitions are off.

## Checks

| Check | Command or method | Result |
|---|---|---|
| Typecheck (design system) | `tsc -p tsconfig.json --noEmit` | exit 0 |
| Tests (design system) | `tsx --test tests/*.test.tsx` | 19 pass, 0 fail |
| Build | `vite build` | `index.html` and `dashboard.html` emitted |
| Portal typecheck, lint, tests | `tsc --noEmit`, `eslint … --max-warnings=0`, `tsx --test tests/*.test.ts` | exit 0, exit 0, 37 pass |
| Static origin | `http://127.0.0.1:4175/index.html` serves the rebuilt bundle | 200 |
| Dev origin | `http://127.0.0.1:4173/` | 200 |

Browser checks, OpenBot browser only:

- **Desktop, light and dark (1185 px):** island at x=40–288; content at x=324 onward (no overlap). No horizontal overflow. Axe: 0 violations in both themes.
- **Width 1100 px and 1024 px:** 1100 px is the desktop layout; 1024 px is the compact one, with the island above the content and collapsed. No overflow at either.
- **Mobile, light and dark (390 px):** collapsed by default. Opening scrolls the contents into view, focuses "Tables", and expands with internal scrolling. Escape closes and focuses the button; choosing "Charts" closes and focuses the Charts heading. Axe: 0 violations, collapsed and open, both themes.
- **Active tracking:** all 25 sections highlight when scrolled to their top edge, and the bottom of the page selects Wizard. The active link stays inside the island.
- **Keyboard:** focus on the KPI link, then Enter scrolls to KPI, focuses "KPI cards" (visible ring), and highlights KPI. Escape closes the compact menu.
- **Reduced motion (set_environment):** link transitions compute to 0 s; the compact menu still works.

Keyboard coverage: Enter on a contents link was sent as a real key press; Escape was checked as a key event on the contents. Tab order was not walked key by key; the links are native anchors, so Tab follows the document order. Scroll tracking was checked by dispatching a scroll event after each programmatic scroll, because scroll events are delivered per frame and the automated tab does not paint between steps; in a normal browser the events arrive by themselves.

## Limits and notes

- The contents list is grouped (Shell and data, Dashboard, Onboarding). The order follows the page, not the old bar's order (Shell now sits after Tooltip, where it appears on the page).
- The public tunnel URL was not verified from this sandbox (see 0014 evidence). The static origin on 4175 serves the rebuilt bundle.
- Dark-mode colours for the island use the existing theme tokens; no new colours were added.
