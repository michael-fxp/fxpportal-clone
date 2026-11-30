# Plan: Lighter dark-mode popup menus and dropdown lists that fit their content

Two changes to the shared popups in the design system: in dark mode every popup menu gets a lighter background than the card it opens over, and the open list of a `Dropdown` and `SelectionDropdown` is as wide as its longest option instead of as wide as its field. Both apply to every dropdown in the portal through the shared CSS and hook.

Status: built and deployed, 28 Oct 2026 (commit 4499048, GitHub run 40628953263: deploy-portal succeeded in 89 s, engine job skipped, health ready). Decisions made (see **Decisions**). Follows `0043` (option spacing and check mark). Superseded in part by `0046` (the width rule: the lists are as wide as their field again; the dark tokens are one shade lighter, same names).

## Problem

- **Background.** In dark mode the popup menus use `var(--surface)` (`#1e232b`), the same colour as the `.form-card` and tables they open over (screenshots: the Payment method list and the Approved Players Actions menu), so they blend in and only the thin border separates them. The hover fill is `--surface-subtle` (`#2a303a`).
- **Width.** `useFloatingMenu` (`components/internal.tsx`) sets the list's width to the field's width (`rect.width`), so the Payment method list spans the whole form for names like "Zoho" and "Wise".

## Design

1. **Dark tokens** (`styles/theme.css`, in the `:root[data-theme=dark]` block): `--menu-surface: #2a303a` and `--menu-hover: #353c49`. Light mode is unchanged.
2. **Menu background.** Add the popup menus to one rule that uses `--menu-surface` (and keeps `--ink` text and `--line` border): `.fxp-dropdown__menu`, `.fxp-selection__menu`, `.ds-action-menu`, `.ds-tags__menu`, `.search-field__results`, `.email-lookup__results`. Take them out of the shared `--surface` rule (line 7) so the two do not fight.
3. **Hover and highlight.** The fills that show hover, keyboard highlight or the active suggestion move to `--menu-hover`: `.fxp-dropdown__option:hover` and `.is-highlighted`, `.fxp-selection__option:hover` and `:focus-within`, `.ds-action-menu button:hover` and `:focus-visible`, `.ds-tags__menu li:hover`, `.search-field__results li.is-active`, `.email-lookup__option.is-active`. The selected row keeps its gold tint (`--gold-surface`); check it stays visible on the lighter background.
4. **Fit width** (`useFloatingMenu`, used only by `Dropdown` and `SelectionDropdown`): the list gets `width: max-content` with a **200px minimum** and a maximum of the window width minus 12px on each side, left edge aligned with the field, clamped into the window as today. The suggestion lists (tags, Go to page, contact matches) and the Action menu keep their present widths.
5. **Testable placement.** Move the horizontal maths into a pure function (`menuBox({ anchorLeft, contentWidth, viewportWidth, edge, minWidth })` returning `left` and `width`) so a unit test can cover it: short list gets 200px, long list gets its content width, a list near the right edge is pulled back into the window, a list wider than the window is capped.
6. **Care points:** a long label still wraps (`overflow-wrap: anywhere` on options) once the list reaches the window cap; the check mark and logo rows from `0043` must still line up when the list is narrower than the field; narrow fields (the 85px Window and sign-in range dropdowns) get a 200px list that is wider than the field; the selected-row scroll of `SelectionDropdown` still works.

## Todo

- [x] Tokens, menu background and hover rules in `theme.css` (dark only).
- [x] `useFloatingMenu`: fit width with the 200px minimum, using `menuBox`; unit test for `menuBox` in `tests/`.
- [x] Look at every popup in dark and light in Storybook and a rendered harness: Payment method (logos), Program, Window cell, sign-in range, Hub access, Action menus (Users, Player Approvals, Approved Players), tag suggestions, Go to page, contact matches; a long label, a list near the right edge and a phone width; selected, hovered and keyboard-highlighted rows.
- [x] Playwright (read only; extend the `0043` step in `e2e/30-onboarding-form.spec.ts`): the open Payment method list is narrower than its field and at least 200px wide; in dark mode its background is `rgb(42, 48, 58)`.
- [x] Docs: design-system README, `PLAN_STATUS.md` row. `pnpm run check` (passes); deploy through the normal push (not done yet).

**Done when:** in dark mode every popup menu is visibly lighter than the card behind it and its hover is still visible, the Dropdown and SelectionDropdown lists fit their longest option (at least 200px, never off-screen), and nothing else about the menus has moved; light mode looks as before.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Which lists fit content | `Dropdown` and `SelectionDropdown` lists | They are the two that copy the field width; the Action menu already fits, and suggestion lists belong under their input |
| Width rule | Longest option, minimum 200px, left-aligned with the field, capped to the window | Short lists such as Single or Double stay a usable size |
| Which menus get the lighter dark background | All popup menus | One consistent look for every popup |
| How light | One step: menu `#2a303a`, hover `#353c49` | Clearly off the card without a grey slab; hover stays visible |

## As built

- `styles/theme.css`: dark tokens `--menu-surface` and `--menu-hover`; the six popup menus left the shared `--surface` rule and have one rule of their own (`--menu-surface`, `--ink`, `--line`); the hover, keyboard-highlight and active fills moved to `--menu-hover` (same selectors and order as before, so precedence is unchanged). `.search-field__results` had no dark rule before (it was white in dark); its rows now use `--ink`, so it is now a dark popup like the others. Light unchanged.
- `components/internal.tsx`: exported `menuBox`; `useFloatingMenu` sets `width: max-content`, applies the height, measures (rounded up) and sets `left` and `width` from `menuBox`. `tests/menu-box.test.tsx`: the four cases of the plan plus the left clamp and a window narrower than 200px (the cap wins).
- `e2e/30-onboarding-form.spec.ts`: the 0043 step also checks the open list is narrower than its field and at least 200px wide, and, with `data-theme=dark` on the document element, `rgb(42, 48, 58)`. Typechecked and linted, not run (read only plan; never against production).
- Looked at in Storybook (temporary harness stories, not kept), 1100px and 375px wide, light and dark: Payment method (logos, check), Program, 85px field, long label, list near the right edge, flip above, Hub access (multiple and single, scroll to the selected row), Action menu, tag suggestions, Go to page, contact matches; selected, hovered and keyboard-highlighted rows. List widths measured: 200px for Payment method, Program, the 85px field, Hub access; 946px for the long label; 351px (window less 24px) for the long label on a phone, where it wraps; near the right edge the list ends 12px from the window.
- Docs: design-system README, `PLAN_STATUS.md`.

**Deviations:** none from the design. Observations, not changed: (1) in dark, a selected row that is also the keyboard-highlighted one (the list opens like that) shows `--menu-hover` instead of the gold tint, as it did before with `--surface-subtle`; the check mark still shows the selection, and the gold returns as soon as the highlight moves. (2) The list is measured when it opens and on each render, scroll and resize; if the web font loads after that, a label can wrap once until the next of these (seen only in a headless run that opened the list before the font was ready).

## To confirm

- Nothing open.
