# Plan: dark mode toggle on the login screen

Shows the light/dark switch on the sign-in screen (and the change-password screen that shares its layout). The screen follows the visitor's system color theme until they press the switch; then their choice is saved and used everywhere in the portal.

Status: built, not deployed (29 Oct 2026, PR #3); browser check in the PR's `/fxp-verify-behavior` report.

```mermaid
flowchart LR
  V["Visitor opens /login"] --> C{"fxp_theme cookie?"}
  C -->|"no (System)"| S["Follow prefers-color-scheme"]
  C -->|"light / dark"| P["Use the saved choice"]
  S --> T["Toggle at the top right of the sign-in panel"]
  P --> T
  T -->|"press"| K["Save light or dark in the fxp_theme cookie"]
  K --> A["Same theme after sign-in and in Settings"]
```

## Current state (from the code)

- Dark mode is built (plan 0013): `ThemeProvider` in `apps/portal/src/app/layout.tsx` reads the `fxp_theme` cookie (`light`, `dark`, else `system`) and `THEME_INIT_SCRIPT` sets `data-theme` before first paint, so a System preference already follows the browser.
- `theme.css` already styles the sign-in screen for dark (`[data-theme=dark] .auth-screen`, `.auth-frame`, `.auth-signin`, `.auth-card`).
- `ThemeToggle` (one icon button, sun and moon in the markup so there is no flash) is shown by `PublicLayout` on player onboarding. `AuthLayout` (sign-in and change-password) has no toggle, so the only places to change the theme are Settings (signed in) and onboarding.
- Pressing `ThemeToggle` saves an explicit Light or Dark; only the Settings dropdown can go back to System.

## Design

1. **`AuthLayout`** (`apps/shared/design-system/src/components/auth.tsx`): new prop `themeToggle` (default `true`, like `PublicLayout`) renders `<ThemeToggle />` in the sign-in panel, top right, above the card. The photo panel stays as it is (it is dark in both themes).
2. **Style** in `auth.css`: a small header row in `.auth-signin` that right-aligns the toggle; on screens up to 1000 px (panels stacked) it stays in the form panel, not over the photo.
3. **Default:** nothing to change. No saved choice means System (`ThemeProvider` stores `fxp_theme=system` on load); pressing the toggle saves Light or Dark.
4. **Portal:** `PortalAuthLayout` needs no change; sign-in and change-password get the toggle through `AuthLayout`. Reset-password and accept-invite use their own plain page (no `AuthLayout`) and are left as they are.
5. **Tests and docs:** design-system test (toggle present by default, absent with `themeToggle={false}`), a Storybook story state, `PLAN_STATUS.md` row. Phosphor sun and moon icons already exist in the `Icon` map.

## Acceptance criteria

1. `/login` shows a "Dark mode" toggle at the top right of the sign-in panel; it is also on change-password, which shares the layout.
2. With no saved choice, the screen is light when the browser or system is light and dark when it is dark, with no flash of the other theme on load.
3. Pressing the toggle switches the theme at once and sets the `fxp_theme` cookie; reloading `/login` keeps it, and the portal (and Settings) shows the same choice after sign-in.
4. The toggle is keyboard reachable, has the accessible name "Dark mode" and `aria-pressed` that matches the theme, and a visible focus ring.
5. At 390 px (stacked layout) the toggle sits in the form panel and does not overlap the card or the photo panel; no horizontal scroll.
6. Both themes keep readable contrast on the sign-in card (labels, inputs, error text, footnote).
7. `pnpm run check` passes; the PR's `/fxp-verify-behavior` report shows `/login` in light and dark, desktop and 390 px, with screenshots uploaded, no failed requests and no console errors.

## Todo

- [x] `AuthLayout`: `themeToggle` prop and header row; `auth.css` styles.
- [x] Design-system test (Storybook's existing sign-in story shows the switch; its toolbar provides the `ThemeProvider`).
- [x] `PLAN_STATUS.md` row and an "As built" section here.
- [x] `pnpm run check`.
- [x] Make a PR when it is done (#3, reused).
- [ ] Run `/fxp-verify-behavior` on the PR (screenshots uploaded).

## As built

- `AuthLayout` has `themeToggle` (default `true`) and renders `<ThemeToggle />` in `.auth-signin__theme`. It is the **last** child in the markup so the card stays `.auth-signin>:first-child` (the centering rule), and `order:-1` with `align-self:flex-end` puts it at the top right of the form panel. It also sits at the top in the stacked layout.
- No portal change: `PortalAuthLayout` passes nothing, so login and change-password show it. Reset-password and accept-invite do not use `AuthLayout`, so they have no switch (the plan first assumed they did). `ThemeProvider` is already in the root layout.
- Keyboard order: the switch comes after the form and footnote.
- Test: `tests/interactions.test.tsx` (present by default, card still first, absent with `themeToggle={false}`).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Where the toggle sits | **Top right of the sign-in panel** | Same side as onboarding; the photo panel is dark in both themes, so an icon button there would not follow the theme |
| Which screens | **Screens that use `AuthLayout`**: sign-in and change-password | One component, one behavior; reset-password and accept-invite are separate pages and stay out of scope |
| Return to System from the toggle | **No**: use Settings | Same as onboarding; a three-way control on a login screen adds noise |

## To confirm

- Nothing open. The three decisions above are defaults; say if you want a different placement or a three-way (Light, Dark, System) control on the login screen.
