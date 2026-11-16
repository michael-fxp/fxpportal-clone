# Plan: CV PDF in a modal

Status: built, not deployed (16 Nov 2026, branch `feat/0104-cv_pdf_modal`, portal 0.3.96; change 1 built 16 Nov 2026, portal 0.3.97; change 2 built 16 Nov 2026, portal 0.3.98).

In the CV review flow, the CV PDF opens in a modal in the portal. The modal draws the pages with `react-pdf`. Today the PDF opens in a new tab.

## Current state

- Admin `/cv-review/[id]` (`src/components/cv-review-detail.tsx`): "Open PDF" and the PDF file name are links to `/api/cv-review/<id>/file` in a new tab. A click sets "opened" (`src/lib/cv-opened.ts`, plan 0087). Approve stays locked until the PDF is opened.
- Player `/player?tab=cv` (`src/components/cv-card.tsx`): "Open my CV", "Open CV" and the PDF link go to `CV_OWN_FILE` (`/api/player/cv/file`) in a new tab.
- Public `/cv/<version>/<id>/file` (issue #87): no sign-in, approved CV only. Clubs and partners use it. It is not part of the review flow.
- `src/server/cv-files.ts` `serveCvFile`: same-origin response, `private, no-store`, `nosniff`, CSP `default-src 'none'; frame-ancestors 'self'`. Each route checks the session before it calls it.
- The portal pages send no CSP header (no middleware or `_headers` CSP).
- No PDF library in the repo. DS `Modal` (`apps/shared/design-system/src/components/modal.tsx`) has sizes up to `2xl`. Plan 0103 added DS `ImageModal`.
- Next 16.4.2, React 19.3.1, OpenNext on Cloudflare Workers. Portal 0.3.95.

## Scope

In: a DS `PdfModal` with `react-pdf`; the admin CV review buttons and links; the player CV tab links; tests; version 0.3.96; PLAN_STATUS.
Out: the public `/cv/...` link (it stays a plain PDF for clubs). Changes to the file routes, their auth or their headers. Annotations, search or text select. Other PDFs (Welcome PDF, approvals).

## Approach

1. Add `react-pdf` (and its `pdfjs-dist`) to the design system package.
2. DS `PdfModal` (`open`, `onClose`, `title`, `src`, `downloadName`). It uses DS `Modal` size `2xl`. It shows all pages in a scroll area, page width fits the modal, with zoom in, zoom out and a page counter. The footer has "Open in new tab" (link to `src`) and "Download". Loading and error states use DS components. The error state keeps the "Open in new tab" link.
3. SSR: `react-pdf` runs only in the browser. `PdfModal` loads the viewer with `next/dynamic` and `ssr: false` (in a client component). The library loads only when the modal opens first, so other pages do not get the bundle.
4. Worker: self-host. A `postinstall`/build step copies `pdfjs-dist/build/pdf.worker.min.mjs` to `apps/portal/public/pdfjs/` with the version in the file name. `pdfjs.GlobalWorkerOptions.workerSrc = "/pdfjs/pdf.worker.<ver>.min.mjs"`. OpenNext serves `public/` as static assets. Same origin, so no CSP change and no third party. A unit test checks that the worker version equals the `pdfjs-dist` API version.
5. Fetch: `react-pdf` gets the same-origin file route with the session cookie (`withCredentials` not needed, same origin). The route, its auth and its headers do not change. The file CSP `default-src 'none'` applies only to a document view of the PDF, not to a `fetch`. Turn off pdf.js `isEvalSupported` and do not load remote CMaps or standard fonts from a CDN (pass none; use the bundled defaults).
6. Admin: "Open PDF" and the file name open `PdfModal`. A successful document load marks the PDF opened (not the click), so Approve unlocks only after the PDF shows. "Open in new tab" in the modal also marks it opened.
7. Player: "Open my CV", "Open CV" and the PDF link open `PdfModal` with `CV_OWN_FILE`.
8. Icon: reuse `file-pdf`, `external-link`, add `zoom-out` (Phosphor `MagnifyingGlassMinus`) if missing, via `icons.tsx`.
9. Tests: DS unit test of `PdfModal` (mock `react-pdf`), portal unit test of the opened rule, e2e for admin and player with a fixture PDF. Storybook story.

## Risks

- Worker version mismatch breaks the render. Mitigation: copy from the installed `pdfjs-dist`, version in the file name, unit test.
- Bundle size (pdf.js about 1 MB plus the worker). Mitigation: dynamic import only on open; worker is a separate static file. Check the Worker script size limit is not hit (the viewer is client-only, so it is not in the server bundle).
- SSR errors (`DOMMatrix`, `window`). Mitigation: `ssr: false`; keep `react-pdf` imports out of server files.
- pdf.js runs untrusted player PDFs in the admin page. Mitigation: current `pdfjs-dist` (CVE-2024-4367 fix), `isEvalSupported: false`, worker same-origin.
- Approve unlocks with no look at the PDF. Mitigation: mark opened on document load, not on click.
- Mobile: a big modal on a small screen. Mitigation: DS `Modal` full screen under 760px, page width fits.

## Todo

- [x] Add `react-pdf`; worker copy step and version test
- [x] DS `PdfModal`, story, DS tests, icon
- [x] Admin CV review: modal and opened-on-load
- [x] Player CV tab: modal
- [x] Unit and e2e tests
- [x] Version 0.3.96, PLAN_STATUS
- [x] `pnpm run check`
- [x] Change 1: no footer links, centered zoom dropdown with Fit to width, Try again, version 0.3.97
- [x] Change 2: one toolbar row (name, centred zoom, close; two rows under 641px), page counter at the bottom of the pages, version 0.3.98

## As built

- `react-pdf` 11.1.0 in `@fxp/design-system` (pins `pdfjs-dist` 6.5.438). The viewer is on its own entry, `@fxp/design-system/pdf` (`src/pdf.ts`), so the main entry never imports react-pdf. The frame without pdf.js (`PdfModalFrame`, zoom steps, page counter) is in the main entry and is what the DS tests render.
- `PdfModal` (`src/components/pdf-modal.tsx`): DS `Modal` size `2xl` with a new optional `className` (`ds-pdf-modal`: tall, pages in their own scroll area, full screen under 760px). Every page at the scroll area's width times the zoom (50% to 200%, steps in `PDF_ZOOM_STEPS`); the counter follows the page that shows most (IntersectionObserver). No text or annotation layer. `suspense={false}` on `Document` and `Page`, so a failed load is the error state and not a thrown error. Footer: "Open in new tab" (calls `onOpenInNewTab`) and "Download" (`download` attribute; the route's `Content-Disposition` already names the file).
- Portal `src/components/cv-pdf-modal.tsx`: `next/dynamic(() => import("@fxp/design-system/pdf"), { ssr: false })`. In the production build pdf.js is one client chunk (about 650 KB) that only the react-loadable manifests of `/cv-review/[id]`, `/player` and `/players/[id]` name; no server file has it.
- Worker: `apps/portal/scripts/copy-pdf-worker.mjs` copies `pdfjs-dist/build/pdf.worker.min.mjs` (resolved through react-pdf) to `public/pdfjs/pdf.worker.<version>.min.mjs` on `postinstall`, `dev` and `build`, and removes other versions. `public/pdfjs/` is git-ignored. The viewer sets `GlobalWorkerOptions.workerSrc` to `/pdfjs/pdf.worker.${pdfjs.version}.min.mjs`. OpenNext puts it in `.open-next/assets/pdfjs/` (checked with `tsx scripts/opennext.ts build --env staging`). `tests/cv-pdf-modal.test.ts` checks the file is byte for byte the installed worker and that react-pdf pins that version.
- Admin `/cv-review/[id]`: "Open PDF" and the file name under Details open the modal (`pdfModalLinkProps` in `src/lib/cv-opened.ts`: a plain click opens the modal; a modifier or middle click opens a new tab as before and counts as opened). `onLoad` and "Open in new tab" mark the PDF opened; the click does not.
- Player `/player?tab=cv`: "Open my CV", "Open CV" (approved) and the PDF link ("The CV you uploaded" / "Previous version") open the modal, title "Your CV". The old GHL link "Open CV" (a replacement in progress) stays a new-tab link: it is not a portal file.
- Icon `zoom-out` (Phosphor `MagnifyingGlassMinus`). Storybook: `Overlays/PdfModal` (viewer with a built-in sample PDF, and the error state).
- Tests: DS `tests/pdf-modal.test.tsx`; portal `tests/cv-pdf-modal.test.ts` and updated `cv-ux` / `player-detail-ui`; e2e `e2e/96-cv-pdf-modal.spec.ts` (file routes answered with a made-up 3-page PDF from `e2e/support/fixture-pdf.ts`; the player test needs `FUTXPERFORM_PLAYER_EMAIL` and `FUTXPERFORM_PLAYER_PASSWORD`). Run against the local dev server with made-up local D1 data: 10 passed (desktop and 390px).
- Change 1 (portal 0.3.97): `PdfModalFrame` has no footer and no `src`/`downloadName`; `PdfModal` has no `downloadName` or `onOpenInNewTab`. Toolbar: a 3-column grid with the zoom group (zoom out, DS `Dropdown` "Zoom level", zoom in) in the middle and the page counter at the right; under 760px the counter goes under the zoom group. Zoom is `PdfZoom` = `"fit" | number`: "fit" draws at the scroll area's width, a preset passes `scale` to react-pdf (share of the page's own size; page 1's `originalWidth` gives the fit scale for stepping). Error state: Alert and "Try again" (`refresh` icon), which remounts `Document`. DS `Dropdown` got an optional `menuClassName` for its portaled list, used to keep the zoom list compact. Admin: `onLoad` alone unlocks Approve in the modal.
- Change 2 (portal 0.3.98): the modal header is the toolbar. DS `Modal` got `headerTools` (rendered between the title and the close button, in `.modal__tools`) and `truncateTitle` (one line, ellipsis, full title in the `title` attribute). `.ds-pdf-modal .modal__header` is a grid `minmax(0,1fr) auto minmax(0,1fr)` (title, zoom, close), so the zoom is exactly centred whatever the name's length; at 640px and under it is `"title close" "tools tools"`. The page counter moved out of the toolbar to a pill floating at the bottom centre of the pages (`.ds-pdf-modal__viewport` wraps the scroll area and the counter, still `aria-live=polite`, hidden until the document has loaded); the scroll area has extra bottom padding so the last page is not covered. Tab order: zoom out, zoom level, zoom in, close.

Deviations:

- `isEvalSupported`: pdfjs-dist 6 removed the option and its `eval` font path, so there is nothing to pass. pdf.js gets no `cMapUrl`, `standardFontDataUrl`, `iccUrl` or `wasmUrl`, so it fetches nothing but the PDF and the worker (checked in the browser: no request to another host after the modal opens).
- The queue's "Open PDF" link on `/cv-review` (outside this plan's scope) is unchanged: a new tab that marks the CV opened.

## Acceptance

1. On `/cv-review/<id>` with a PDF, "Open PDF" opens a modal in the same tab. The modal title is the file name. All pages of the CV show and fit the modal width.
2. The PDF file name link under Details opens the same modal.
3. Before the PDF opens, Approve is locked. After the modal shows the PDF, Approve unlocks. If the PDF fails to load, Approve stays locked and the modal shows an error and "Try again" (change 1).
4. The zoom controls are in the middle of the toolbar: zoom out, a zoom dropdown ("Fit to width", the default, then 50%, 75%, 100%, 125%, 150%, 200%) and zoom in. Each changes the page size; the dropdown works with the keyboard. The page counter shows the page in view and the total.
5. The modal has no "Open in new tab" and no "Download" (change 1).
6. Escape, the close button and the backdrop close the modal. The focus goes back to the button.
7. On `/player?tab=cv`, "Open my CV", "Open CV" and the PDF link open the same modal with the player's own CV.
8. The file routes still refuse access (no change): 401 for a signed-out user, 403 for a player who requests another contact's file.
9. The public `/cv/<version>/<id>/file` link still opens the plain PDF with no sign-in.
10. The browser console shows no CSP error and no request to a host other than the portal when the modal opens.
11. A page without a CV (for example `/players`) does not load the PDF viewer code (network tab).
12. On a 375px wide screen the modal fills the screen and the page is readable.

## To confirm

None; all decided.

## Decisions

| # | Question | Options (recommended first) | Decision | Why |
|---|---|---|---|---|
| 1 | Where does the pdf.js worker come from? | 1. Self-host from `public/`, versioned file (Recommended). 2. `new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url)` bundled by Next. 3. CDN (unpkg/jsDelivr) with a CSP and SRI change. 4. No worker (main-thread fallback). | 1 | Same origin, no CSP change, no third party; works with OpenNext static assets. 2 is fragile with Turbopack/OpenNext. 3 adds a third party (security). 4 blocks the UI. |
| 2 | Which screens get the modal? | 1. Admin CV review and player CV tab (Recommended). 2. Admin CV review only. 3. Both plus the public `/cv` link page. 4. Every PDF in the portal. | 1 | "CV review flow" covers both sides. Public link is for clubs and stays a plain PDF. |
| 3 | What unlocks Approve? | 1. Document loaded in the modal, or "Open in new tab" (Recommended). 2. Click on Open PDF, as today. 3. Scroll to the last page. 4. Each page rendered. | 1, narrowed by C2 | Proves the PDF showed; 3 and 4 are friction. Change 1 removed "Open in new tab" from the modal, so in the modal only the load unlocks (C2). |
| 4 | Keep a new-tab path? | 1. "Open in new tab" and "Download" in the modal footer (Recommended). 2. Modal only. 3. Keep the old link next to a new "Preview" button. 4. Download only. | 2 (change 1, human) | Was 1. The human asked to remove both buttons. The file routes stay. |
| 5 | Where does `PdfModal` live? | 1. Design system (Recommended). 2. Portal component. 3. Extend DS `ImageModal`. 4. Generic DS `DocumentModal` for any file type. | 1 | AGENTS.md: reusable pieces in the DS. |
| 6 | Page layout in the modal? | 1. All pages, scroll, fit width, zoom (Recommended). 2. One page with Next/Previous. 3. All pages, fixed width. 4. Thumbnails plus one page. | 1 | CVs are 1 to 3 pages; scroll is the fastest review. |
| C1 | Change 1: what does the zoom dropdown offer, and what does 100% mean? | 1. "Fit to width" (default) plus 50, 75, 100, 125, 150, 200% of the PDF's own page size, with zoom out and zoom in on each side (Recommended). 2. Percent of the fit width, as before. 3. Dropdown only, no buttons. | 1 | 100% = actual size is what PDF viewers do; "Fit to width" keeps today's default. The buttons stay for one-click steps; from Fit to width they step to the next preset past the fit scale. DS `Dropdown` (Radix Select) gives keyboard support. |
| C2 | Change 1: what unlocks Approve now that "Open in new tab" is gone from the modal? | 1. Only a successful load in the modal; a modifier or middle click on the "Open PDF" link still opens the browser viewer in a new tab and unlocks, as before (Recommended). 2. Only a load in the modal; the link's new tab no longer unlocks. 3. The click that opens the modal. | 1 | The modal unlocks only on proof the PDF showed. The link's new tab is the browser's own viewer (plan 0087 behaviour, outside the modal) and stays a fallback when pdf.js cannot draw a file; changing it was not asked. |
| C3 | Change 1: what does the load-error state offer? | 1. A message and "Try again", which loads the document again in the same modal (Recommended). 2. Message only. 3. Keep a new-tab link in the error state only. | 1 | The human removed the new-tab path; a retry covers a network blip. Approve stays locked until a load succeeds. |
| C4 | Change 2: where does the page number go? | 1. A small pill floating at the bottom centre of the pages, always in view, showing the page in view (Recommended). 2. "Page N of M" under each page. 3. A status bar under the scroll area. | 1 | One live counter, always visible while scrolling, no extra row of height and no repeated text for screen readers; 2 repeats it per page and 3 costs a row on a phone. |
| C5 | Change 2: how is the toolbar laid out? | 1. Merge into the modal header: name left (ellipsis, full name on hover), zoom centred, close right; under 641px name and close on row 1, zoom centred on row 2 (Recommended, as asked). | 1 | As asked. Built in the DS `Modal` with `headerTools` and `truncateTitle`, so focus trap, Esc and the Close label stay Radix's. |

## Retro

Round 1 (local QA, 12/12 pass): one minor bug, no fixes needed. Criterion 8 said the file routes return 404; they return 401 signed out and 403 for another player's file. Root cause: the plan stated the status from memory, not from the route code. The routes are unchanged and correct; the criterion wording is fixed above.

Change 1 (16 Nov 2026, human change request on PR #120, portal 0.3.97): remove "Open in new tab" and "Download" from the modal; zoom in the middle of the toolbar as a dropdown with "Fit to width". Decided by the Senior Developer: C1 to C3 above. Root cause of the rework: decision 4 kept a new-tab fallback the human did not want; the plan asked no question about the toolbar layout. Local check (local D1 with made-up data, GHL read stub, no mail): e2e `96-cv-pdf-modal`: all 4 tests passed on desktop and 390px (admin as a seeded local admin, player as a seeded local player); Helium walk at 1440px and 375px: zoom group centered, dropdown opens with Fit to width checked, 100% draws the 612pt fixture at 612px, Try again loads the PDF after a 404 and then unlocks Approve. Only console errors: the 404s the walk caused on purpose.

Change 2 (16 Nov 2026, human change request on PR #120, portal 0.3.98): page number at the bottom of the PDF, not in the toolbar; one toolbar row on desktop (name, centred zoom, close), two rows on a phone. Decided by the Senior Developer: C4 and C5 above. Root cause of the rework: the plan fixed no header layout, so change 1 kept the modal header and the zoom row apart.
Local check (local D1 with made-up data, GHL read stub, no mail): e2e `96-cv-pdf-modal`: 13 passed, 2 skipped (no player sign-in), on desktop and mobile projects, including the new layout test at 1440px and 375px. Helium at 1440px and 375px with a 94-character file name: name cut with an ellipsis, zoom centred, two rows on the phone, counter at the bottom; 0 failed requests, 0 console errors. Screenshots: PR #120 comment "Screenshots: toolbar layout".
