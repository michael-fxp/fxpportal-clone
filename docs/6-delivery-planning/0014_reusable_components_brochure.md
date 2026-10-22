# Goal: Complete reusable component brochure

Compare `apps/shared/design-system/preview/dashboard.html` with `preview/index.html`. Add every reusable component shown on the dashboard but missing from the index.

- Make `index.html` one long, scrollable component brochure with section links, component names, short descriptions, variants, and interactive examples.
- Reuse actual `@fxp/design-system` components and fixture data; preserve existing index examples and avoid duplicates.
- Show relevant default, hover/focus, disabled, loading, empty, error, and success states.
- Support Light/Dark/System themes and responsive layouts. Use Phosphor icons through the shared `Icon` component.
- Keep the brochure runnable with `pnpm run preview` from `apps/shared/design-system`.

**Done when:** Every reusable component in `dashboard.html` appears in the index brochure, interactions work, and type checks plus browser verification pass.
