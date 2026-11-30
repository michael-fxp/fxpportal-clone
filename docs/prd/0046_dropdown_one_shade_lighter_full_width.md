# Plan: Dark popup menus one shade lighter, dropdown lists full width again

Follow-up to `0045`. Two changes: the dark-mode popup menus go up one more shade, and the open list of a `Dropdown` and `SelectionDropdown` is again exactly as wide as its field (the fit-content rule of `0045` is undone). Both apply to every dropdown in the portal through the shared CSS and hook.

Status: built and deployed, 28 Oct 2026 (commit e60f1f3, GitHub run 40630776752: deploy-portal succeeded in 89 s, engine job skipped, health ready); decisions made (see **Decisions**). Replaces the width rule of `0045`; its dark tokens keep their names.

## Current state (after `0045`, deployed 28 Oct, commit 4499048)

- `theme.css` (dark): `--menu-surface: #2a303a`, `--menu-hover: #353c49`, applied to six popups: `.fxp-dropdown__menu`, `.fxp-selection__menu`, `.ds-action-menu`, `.ds-tags__menu`, `.search-field__results`, `.email-lookup__results`. The card behind is `#1e232b`.
- `useFloatingMenu` (`components/internal.tsx`) sets `width: max-content`, measures it, then places the list with the pure `menuBox` (minimum 200px, maximum the window minus 12px each side); `tests/menu-box.test.tsx` covers it.
- `e2e/30-onboarding-form.spec.ts` (the `0043` step) expects the open Payment method list to be narrower than its field, at least 200px wide, and `rgb(42, 48, 58)` in dark.

## Design

1. **One more shade in dark** (`theme.css`, the two tokens only): `--menu-surface: #363d4a` and `--menu-hover: #424a58`, about 12 per channel up, the same step as `0045`. Nothing else changes: the same six popups, the same hover, highlight and active rules, the selected row keeps its gold tint. Light mode is unchanged.
2. **Full width.** The list copies its field's width again, capped to the window (window minus 12px each side), left edge aligned with the field and clamped into the window, with no minimum. In `useFloatingMenu` remove the `max-content` measuring and the 200px minimum; keep `menuBox` as the pure placement function but give it the field width instead of the content width (`menuBox({ anchorLeft, anchorWidth, viewportWidth, edge })` returning `left` and `width`) and update its tests: the list equals the field width, a field wider than the window is capped, a list near the right edge is pulled back, a narrow field gives a narrow list (as before `0045`).
3. **Unchanged:** the 2px gap and check mark of `0043`, the suggestion lists and the Action menu widths, the flip-above and scroll-to-selected behaviour.
4. **Care points:** the gold selected row must still read on the lighter menu (check in Storybook); text contrast on `#363d4a` stays above 4.5:1 for `--ink` and `--text-secondary` (compute it); narrow fields such as rows-per-page get a narrow list again.

## Todo

- [x] `theme.css`: the two token values.
- [x] `internal.tsx`: `useFloatingMenu` back to the field width through `menuBox`; update `tests/menu-box.test.tsx`.
- [x] Look at every popup in dark and light in Storybook: Payment method, Program, a narrow field, Hub access, the Action menus, tag suggestions, Go to page, contact matches; selected, hovered and keyboard-highlighted rows; a list near the right edge and a phone width.
- [x] Playwright (read only): change the `0043`/`0045` step in `e2e/30-onboarding-form.spec.ts` to expect the open list as wide as its field (within 1px) and `rgb(54, 61, 74)` in dark.
- [x] Docs: `0045` gets a "superseded in part by `0046`" line (the width rule); design-system README; `PLAN_STATUS.md` row. `pnpm run check` (passes); deploy through the normal push (not done yet).

**Done when:** in dark mode every popup menu is one shade lighter than before, the Dropdown and SelectionDropdown lists are as wide as their field (never off-screen), and light mode and the rest of the menus look as before.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| What "full width" means | The list matches its field's full width again | The original, simplest rule; the fit-content rule of `0045` is undone |
| How light | One more step: menu `#363d4a`, hover `#424a58` | The same step as `0045`; hover stays above the menu |
| Which menus | All popup menus | One consistent look |

## As built

- `styles/theme.css`: `--menu-surface: #363d4a`, `--menu-hover: #424a58` (values only; the same six popups and rules). Light unchanged.
- `components/internal.tsx`: `menuBox({ anchorLeft, anchorWidth, viewportWidth, edge })` returns `{ left, width }`, width = field width capped to the window less the edge gaps, left edge on the field and clamped into the window. `useFloatingMenu` calls it with the field's rect; the `max-content` measuring and the 200px minimum are gone. `tests/menu-box.test.tsx`: list equals the field width, a narrow field gives a narrow list, a list near the right edge is pulled back, a list left of the window is pushed in, a field wider than the window is capped.
- Contrast (WCAG, computed): on the menu `#363d4a`, `--ink` `#edf0f5` 9.56:1 and `--text-secondary` `#d0d6e0` 7.48:1 (gold text `#f0ce83` 7.21:1, `--muted` 4.93:1); on the hover `#424a58`, `--ink` 7.82:1 and `--text-secondary` 6.11:1 (gold text 5.89:1). All above 4.5:1. The one exception is `--muted` on the hover (4.03:1), but no popup row uses `--muted` text except the disabled Action item, which is meant to look dimmed.
- `e2e/30-onboarding-form.spec.ts`: the 0043 step expects the open Payment method list as wide as its field (within 1px) and `rgb(54, 61, 74)` in dark. Typechecked and linted, not run (never against production).
- Looked at in Storybook (temporary harness story on port 6009, removed; the server I started is stopped), 1100px and 375px wide, light and dark: Payment method (logos, check), Program, an 85px field, a field at the right of the card, Hub access (multiple), Action menu, tag suggestions, Go to page results, contact matches; selected, hovered and keyboard-highlighted rows. Measured list vs field: identical x and width in every case (1058, 333 on a phone, 160, 85px), dark background `rgb(54, 61, 74)`, light `rgb(255, 255, 255)`. The gold selected row (`#393123` on `#363d4a`) reads clearly by hue (tint and gold text), most clearly in Hub access and in a Dropdown while the highlight is on another row.
- Docs: `0045` superseded-in-part line, design-system README, `PLAN_STATUS.md`.

**Deviations:** none from the design. Observations, not changed: (1) a list near the right edge cannot be reproduced by a field inside the window (the field's right edge is the list's right edge); the pull-back only applies when a field starts past the window or is wider than it, so it is covered by the unit test. (2) A very narrow field (85px) with the check mark on the selected row leaves about 10px for the label, so a two-digit label such as "25" wraps one digit per line in its open list; this is the narrow list the plan asked for, and it was the case between `0043` and `0045`. (3) As in `0045`, a selected row that is also the keyboard-highlighted one (the list opens like that) shows `--menu-hover` instead of the gold tint until the highlight moves.

## To confirm

- Nothing open.
