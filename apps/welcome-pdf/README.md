# welcome-pdf

The Welcome PDF Worker (plan 0067, `docs/6-delivery-planning/0067_send_payment_link_from_approvals.md`). When an admin approves a player, the portal asks this Worker to make that player's Welcome PDF. The Worker draws it, writes it under `welcome/` in the portal's own **private** R2 bucket and answers its id; the portal turns that into the link in the approval email (`APP_URL/welcome/<id>.pdf`) and serves the file itself.

One Cloudflare Worker per environment: `welcome-pdf-generator` (local development), `welcome-pdf-generator-staging` and `welcome-pdf-generator-production`. It has **no public address**: `workers_dev` and preview URLs are off and no route is attached. The only caller is the portal, through its service binding `WELCOME_PDF` (`apps/portal/wrangler.jsonc`, repeated in the staging and production blocks like `SEARCH_ENGINE`), so it needs no bearer token. Deploy it before the portal (the workflows do).

## Route

| Route | Does |
|---|---|
| `POST /generate` | Body `application/json`, at most 4 KB: `{ "portalUrl": "https://...", "playerEmail": "a@b.c", "contact": "text" }`. Answers `200 { "id": "<32 random hex>" }` after writing `welcome/<id>.pdf`. |

Anything else is 404 (another path) or 405 (another method). `400 { "error": "Invalid request." }` for any invalid body (no detail about which field), `413` for a declared length over 4 KB, `500 { "error": "The PDF could not be made." }` when the bucket binding is missing, rendering fails or the bucket write fails. Every answer is `Cache-Control: no-store`.

Validation (`src/validate.ts`): only the three keys; `portalUrl` an https address without credentials (300 characters); `playerEmail` an email shape (254); `contact` one line of 1 to 300 characters. A character the PDF font cannot draw (the standard Helvetica fonts, WinAnsi, so Latin letters with accents are fine and Chinese or Cyrillic are not) is a 400 as well, so the portal treats it like any PDF failure and sends the email without the PDF link.

## The template

`src/welcome-template.md` is a **copy** of the "Welcome PDF" tab of the Google Doc (the "For Approval" tab is ignored; nothing syncs with the Doc). The source gave text, heading levels and bold/italic only (no fonts or colours), so the PDF follows its structure and emphasis, not its exact look; the colours are the design system's brand tokens (ink `#17191c`, muted `#667085`, gold `#cda249`, gold text `#916b1a`). Layout: A4, the standard Helvetica fonts (regular, bold, oblique; nothing embedded, every viewer has them), wrapped paragraphs, bullets, a rule, headings kept with the text under them, a gold bar at the top and a footer with the page number.

Mapping from the source: `# ` title, `### ` subtitle, `## 01 | ...` section headings, plain paragraphs, the `(bold)` / `(italic)` markers became `**bold**` / `*italic*` (the source has no end marker, so the span is my reading: the italic closing line, the bold sentence in section 03, **Deemed Approved** in section 06, the italic sentence in section 01), the inline "- " items of section 07 became bullets, `-----` is a rule, and the closing block is centered (a comment line saying only "centered" starts it).

Editing it: change the Markdown, then run `pnpm run template:embed` (writes `src/template-text.ts`, which is what the Worker bundles; a test fails when the two differ).

Placeholders replaced at render time, in one pass: `[Insert Portal Link]` (the portal's sign-in page, `APP_URL/login`), `[Player Email]` (the player's login email), `[Insert Contact Information]` (`SUPPORT_CONTACT`, set by the owner). A value that is empty, or anything that still looks like a placeholder afterwards, means no PDF: a PDF with a `[...]` in it is never made. The portal does not call the Worker at all without `SUPPORT_CONTACT`.

## The bucket: the portal's own, private

`WELCOME_FILES` is the **portal's existing bucket** in each environment, the same one the portal binds as `PORTAL_FILES`: `portal-files` (local), `portal-files-staging` and `portal-files-production` (a test compares the two Wrangler configs). It is **private and holds payment receipts; it is never made public** and gets no public address. So the Worker:

- writes **only** under the key prefix `welcome/`, as `welcome/<32 random hex>.pdf` (128 random bits). Receipts are `submissions/<submission id>/<random>.<ext>`, so a PDF key and a receipt key can never be the same. The one function that builds a key (`keyFor`) refuses anything but 32 hex characters, and a test checks that the only bucket call in the Worker is `put`;
- never reads, lists or deletes anything;
- does not know a public address: it answers `{ id }`, and **the portal serves the file itself** at `APP_URL/welcome/<id>.pdf` (public, no sign-in, GET only, only `welcome/<32 hex>.pdf` keys, `application/pdf` only, 404 for anything older than 30 days, `private, no-store`, `noindex`). See the portal README.

The owner, once per environment, before relying on the link: add an **R2 lifecycle rule on the prefix `welcome/` that deletes objects after 30 days** (Cloudflare dashboard > R2 > `portal-files-staging` / `portal-files-production` > Settings > Object lifecycle rules, prefix `welcome/`). Make sure no rule or public setting on the bucket reaches `submissions/`. Nothing else: no new bucket, no public access, no custom domain, no variable. The portal route already refuses a file older than 30 days, so the link dies on time even before the rule exists; the rule is what removes the file.

What is in the object: the player's login email, the portal address and the support text, nothing else (no name, phone, program or payment data). Protection: 128 random bits in the path, the object is not listable (the portal never lists), one object per approval, the link is only in the email, and the 30 day limit. Anyone who has the link can read the email address in it.

## Logs

Workers Logs (Cloudflare dashboard > Workers > welcome-pdf-generator-production > Observability). Event names only, never an email, a contact, a portal address or a link: `welcome_pdf_created`, `welcome_pdf_invalid`, `welcome_pdf_unconfigured`, `welcome_pdf_render_failed`, `welcome_pdf_store_failed`, `welcome_pdf_unhandled`.

## Scripts and tests

| Script | Does |
|---|---|
| `pnpm dev` | `wrangler dev` with a local R2. Answers `{ id }`; to see the file served, run it with the portal's local R2 state (`--persist-to ../portal/.wrangler/state`) and open `/welcome/<id>.pdf` on the portal. `curl -X POST localhost:8787/generate -H 'content-type: application/json' -d '{"portalUrl":"https://portal.example/login","playerEmail":"a@example.com","contact":"help@example.com"}'`. |
| `pnpm run deploy --env staging` | `wrangler deploy` (CI does this; the bucket must exist). |
| `pnpm template:embed` | Regenerates `src/template-text.ts` from the Markdown. |
| `pnpm test` | Validation, the template and the placeholders, the layout and a smoke test (output starts `%PDF`, reloads, A4), the handler with a fake bucket (writes only under `welcome/`, one `put` and nothing else, the id, no email in the log), the wrangler config (the bucket is the portal's own `PORTAL_FILES`), and that the entry point exports only its handler (workerd refuses other exports). No network. |

Pdf quality: look at a sample in your own viewer before production. Some tools (previewers that substitute fonts) draw the bold standard font as regular; the file itself names Helvetica-Bold and Helvetica-Oblique.
