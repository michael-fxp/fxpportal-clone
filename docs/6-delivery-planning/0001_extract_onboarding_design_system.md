# Onboarding design-system extraction

Source: `apps/admin/onboarding.html` and its reusable modules in `apps/admin/js/`.
Target: existing `@fxp/design-system` React/TypeScript package in this directory.

1. **Inventory and compare.** Compare the existing package with onboarding at desktop/mobile sizes. Record missing components, styles, interactions and states. Use the final active light/gold theme.
2. **Extract foundations.** Consolidate colors, typography, spacing, radii, shadows, breakpoints and focus styles into semantic tokens. Preserve Inter, gold actions, pill buttons and rounded fields/cards. Keep CSS and exported tokens consistent; extract reusable logo assets.
3. **Complete React components.** Match onboarding buttons, labeled inputs, textarea, checkbox, choice cards, dropdowns, searchable/multiple selection, phone country picker, upload dropzone, cards, tabs and progress/stepper. Preserve validation, selected files, keyboard behavior and responsive states. Split components into individual typed modules with public exports.
4. **Separate UI from workflows.** Keep GHL mappings, player positions, payment providers, draft storage and submission logic outside the package. Components receive data/callbacks through props. Keep new admin-only components distinct from extracted onboarding components.
5. **Expand the preview.** Extend the existing Vite gallery with token specimens, all component variants, focus/hover/disabled/loading/error states and interactive form examples. Import public package exports. `pnpm run preview` must work from this directory and the repository root without credentials or a prior build.
6. **Verify and document.** Compare gallery components with onboarding on desktop/mobile. Check labels, keyboard navigation, focus, contrast and reduced motion; test meaningful interactions such as dropdown selection and file validation. Run typecheck/build and confirm Next.js consumption. Document imports, props, examples and extraction gaps in README.

Done: reusable components match the active onboarding design and behavior, the gallery runs independently, and consumers use the same public exports. Preserve the existing onboarding page during extraction; converting its application workflow is separate work.
