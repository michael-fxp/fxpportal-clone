# Shopify theme: CV Generator portal launch

Issue #164, plan 0112. The Shopify page `admin-cv-generator-2026` gets the CV answers from the portal through a one-time token. This folder holds the theme change. The portal does not deploy it. A person publishes it in the Shopify theme editor.

## Files

- `cv-generator/portal-launch.js`: the new module. It defines `window.FXPCvPortalLaunch` and does nothing by itself.
- `cv-generator/live-editor.original.html`: the editor `<script>` block as it is on the live page now (taken from the rendered page on 20 Nov 2026). Keep it for rollback.
- `cv-generator/live-editor.patched.html`: the replacement. It is `portal-launch.js` in its own `<script>` block, then the editor script with 5 small changes. Each change is behind `portalLaunch`.

## Backward compatibility

`portalLaunch` is true only when the URL hash is `#portal-launch` and the tab has a `window.opener`. When it is false, the patched page runs the same code paths as the original:

- The `?cv=` (GHL JSON) loader is not changed.
- The `localStorage` draft is read, saved and reset as before.
- No listener is added, the DOM is not changed and no network call is made.

In portal mode the editor keeps its data in memory only. It never reads, writes or removes the stored draft.

## Publish (live theme, no preview theme: plan 0112, decision 1)

1. In Shopify admin, open the live theme code. Find the template or section of the `admin-cv-generator-2026` page that holds the editor script (it starts with `const root = document.getElementById('fxpCvEditor');`).
2. Save a copy of that file before you change it. Compare it with `live-editor.original.html`. If the script is different, stop: the patch was made against an older version.
3. Replace the editor `<script>` block with the content of `live-editor.patched.html`.
4. Check at once on the live page:
   - The plain page (no hash) shows the stored draft and saves as before.
   - A `?cv=` link from GHL still loads that player.
   - The staging portal's **Open CV Generator** button fills the editor, shows the warning bar, and the plain page opened after it shows no player data.
5. If any check fails, restore the saved copy at once.

Publish the theme change before you deploy the portal (rollout order in issue #164).

## Allowed portal origins

`PORTALS` in `portal-launch.js` lists the portal origins that may send a token: `https://portal-production.futxperform1.workers.dev` and `https://portal-staging.futxperform1.workers.dev`. If the portal moves to another domain, add it there and publish again.
