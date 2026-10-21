# Plan: Dashboard dark mode

**Status:** Implemented locally. Verified light/dark switching, System appearance changes, saved preference, server bootstrap, and mobile layout. All 37 tests, portal lint, and portal/design-system type checks pass.

Add an **Appearance** card in Settings to control the dashboard theme.

1. Add a shared theme selector: **Light**, **Dark**, **System**. Default to System; apply changes immediately.
2. Define light/dark semantic tokens in `apps/shared/design-system`. Replace fixed colors in dashboard, sidebar, navbar, Settings, and shared controls; retain gold brand accents.
3. Persist preference in a cookie. Resolve the theme before first paint to prevent flashes and hydration mismatches; follow OS changes when System is selected.
4. Apply the theme consistently across signed-in portal pages, including tables, dropdowns, dialogs, alerts, focus, hover, and disabled states.
5. Add both themes to the design-system preview. Verify readable contrast, mobile layout, preference persistence, System behavior, and first-load rendering.

**Done when:** Settings changes the theme immediately, reload preserves preference, and dashboard/shared UI remains readable in both modes without a light-theme flash.
