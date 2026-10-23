# Storybook for the design system

Status: done for the design system. The stories cover the existing controls, forms, tables, navigation, feedback, overlays, auth and onboarding components, plus the dashboard cards, charts, map, boards, people and widgets.

## What was added

- `apps/shared/design-system/.storybook/` holds `main.ts` (React + Vite, addon-docs, addon-a11y, telemetry off) and `preview.tsx`. The preview applies the FutxPerform tokens and a Theme toolbar (Light, Dark, System) that uses the same `ThemeProvider` as the preview page.
- `apps/shared/design-system/src/stories/` holds 16 story files (83 stories) and `fixtures.ts`, which holds invented sample data only.
- The preview page (`preview/index.html`) has a **Storybook** section, first in the contents, with an "Open Storybook" link. In `pnpm run preview` the link opens the dev server on port 6006. In the static build it opens `storybook/index.html` inside `preview/dist`.
- Two shared fixes that the a11y and contrast checks found:
  - Brand links (`AuthLayout`, `PublicLayout`) no longer use an `aria-label` that differed from the visible text. The toggle keeps the label "Show password" and reflects its state with `aria-pressed`.
  - `StatCard` no longer uses an `aria-label` for its comingSoon and link variants. The link hint is visually hidden text inside the card.
- Contrast fixes, all light and dark tokens: tooltip shortcut keys (`kbd`), and the checklist step number in the light theme.

## Commands

Run from `apps/shared/design-system`:

| Command | What it does |
|---|---|
| `pnpm run storybook` | Storybook dev server on http://127.0.0.1:6006 |
| `pnpm run build:preview` | Builds the preview page to `preview/dist` and Storybook to `preview/dist/storybook` |
| `pnpm run preview` | Vite preview on port 4173 (the Storybook link points at 6006) |
| `pnpm run typecheck` | Typechecks the package, including the stories |
| `npm test` | 38 design-system tests |

From the repository root: `pnpm --filter @fxp/design-system build:preview`.

## Checks run

| Check | Result |
|---|---|
| Design-system typecheck | Passes |
| Design-system tests | 38 of 38 pass |
| `build:preview` (Vite and Storybook) | Passes |
| Portal typecheck, lint and tests | Pass; portal source unchanged |
| Storybook static build | All 83 stories load without render errors (checked in the OpenBot browser) |
| axe in Storybook a11y panel | 0 violations on all 83 stories, Light theme. Checked in the OpenBot browser on the static build |
| Storybook manager | Renders the story tree; navigating to a story and opening its panels works |

## Limits

- The a11y sweep ran in the Light theme only. Dark and System were not swept across the stories, so their contrast is not verified in Storybook.
- Interaction (play) functions were exercised in the Storybook UI. I did not add a Storybook test runner, so they are not run in CI. The checks I saw passed.
- Mobile widths were not checked for the stories.
- Storybook's output and the preview build are in `preview/dist`, which is git-ignored.
- Telemetry is off in `.storybook/main.ts`.
