# Shopify theme: CV Generator editor script

The Shopify page `admin-cv-generator-2026` (`https://futxperform.com/pages/admin-cv-generator-2026`) holds the CV Generator editor. The portal does not deploy it. A person edits it in the Shopify theme editor.

## Files

- `cv-generator/live-editor.original.html`: the editor `<script>` block of the live page, taken from the rendered page on 20 Nov 2026. On 23 Dec 2026 the live page still had this script (same lines, only whitespace differs). Portal tests run its `?cv=` loader (`tests/cv-generator-link.test.ts`), so keep it in step with the live page.

## How the portal fills the generator

CV Review builds a link to the page with the player's answers in `?cv=` (issues #675 and #695). The editor's own `?cv=` loader (`readWorkflowPayloadFromUrl`) reads it, including the photo as a public URL. No portal script runs on the Shopify page.

## History

Issue #164 (plan 0112) added a `#portal-launch` token handoff (`portal-launch.js` and `live-editor.patched.html`). It is not on the live theme (checked 23 Dec 2026), so removing it needs no theme change. Issue #695 removed the portal side, and issue #709 removed the theme files.
