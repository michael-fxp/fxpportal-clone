# Plan: Manual pages

Status: built, not deployed (16 Nov 2026, portal 0.3.95).

Each manual of the admin User Manual gets its own page. The sidebar shows User Manual above Workspaces. A click on a screenshot opens the image in a modal.

## Current state

- `/manual` shows a table of the manuals (plan 0101). A row or Open adds `?open=<id>` and shows the manual in a modal.
- The sidebar shows User Manual in its own group under Users (plan 0099).
- A click on a screenshot opens the image in a new tab (DS `ManualSteps`).
- Portal version 0.3.94.

## Scope

In: the page `/manual/<id>`, the redirect from `/manual?open=<id>`, the breadcrumb, the sidebar order, the image modal in the design system, tests, version 0.3.95, PLAN_STATUS.
Out: changes to the manual text or the screenshots. New manuals. Access for roles other than admin.

## Approach

1. A row click, Enter on a row or Open goes to `/manual/<id>`. The page shows the title, the summary and the steps. An unknown id shows the not-found page. The `manual/layout.tsx` check keeps the page for admins only.
2. `/manual?open=<id>` with a known id redirects to `/manual/<id>`. Old links continue to work. An unknown id shows the table.
3. The breadcrumb is Dashboard > User Manual > the title of the manual.
4. The User Manual group is pinned. It is directly above the Workspaces group.
5. Each screenshot is a button. A click, Enter or Space opens the image at full size in a DS `Modal`. The alt text is the caption. Escape, the close button and the backdrop close the modal. The focus goes back to the image.

## Todo

- [x] Page `/manual/[id]`, redirect, breadcrumb
- [x] Sidebar order
- [x] DS `ImageModal` and the image button in `ManualSteps`, icon `zoom-in` (Phosphor `MagnifyingGlassPlus`)
- [x] Tests (unit, DS and e2e)
- [x] Version 0.3.95, PLAN_STATUS
- [x] `pnpm run check`

## As built

- `src/app/(app)/manual/[id]/page.tsx` finds the manual with `manualById`. It calls `notFound()` for an unknown id. `components/manual-page.tsx` sets the last breadcrumb with `useCrumbTitle`.
- `src/app/(app)/manual/page.tsx` reads `?open`. It redirects a known id to `/manual/<id>`. `components/manual-index.tsx` has no modal now. It goes to the page with `router.push`.
- `lib/nav.ts`: the User Manual group is `pinned` and is before Workspaces. A new CSS rule (`.app-nav-group--pinned+.app-nav-group--pinned{margin-top:0}`) keeps the two pinned groups together at the bottom.
- Design system: new `ImageModal` (in `manual-steps.tsx`). `ManualSteps` shows each image in a button with a zoom icon. It opens `ImageModal` with the step title as the modal title and the alt text as the caption.
- Tests: `tests/manual.test.ts` and `tests/dashboard.test.ts` (sidebar order, breadcrumb, redirect, 404). `tests/manual-steps.test.tsx` in the design system (image button). `e2e/95-manual.spec.ts` (page navigation, image modal, redirect, 404, closer refused).
