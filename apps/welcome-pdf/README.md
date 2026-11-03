# welcome-pdf

The Welcome PDF Worker (plan 0067, `docs/6-delivery-planning/0067_send_payment_link_from_approvals.md`). When an admin approves a player, the portal asks this Worker to make that player's Welcome PDF. The Worker draws it, writes it to a **public** R2 bucket and answers the public link, which goes in the approval email.

One Cloudflare Worker per environment: `welcome-pdf` (local development), `welcome-pdf-staging` and `welcome-pdf-production`. It has **no public address**: `workers_dev` and preview URLs are off and no route is attached. The only caller is the portal, through its service binding `WELCOME_PDF` (`apps/portal/wrangler.jsonc`, repeated in the staging and production blocks like `SEARCH_ENGINE`), so it needs no bearer token. Deploy it before the portal (the workflows do).

## Route

| Route | Does |
|---|---|
| `POST /generate` | Body `application/json`, at most 4 KB: `{ "portalUrl": "https://...", "playerEmail": "a@b.c", "contact": "text" }`. Answers `200 { "url": "<PUBLIC_BASE_URL>/welcome/<32 random hex>/FUTXPERFORM-Welcome-Guide.pdf" }`. |

Anything else is 404 (another path) or 405 (another method). `400 { "error": "Invalid request." }` for any invalid body (no detail about which field), `413` for a declared length over 4 KB, `500 { "error": "The PDF could not be made." }` when the public address is not configured, rendering fails or the bucket write fails. Every answer is `Cache-Control: no-store`.

Validation (`src/validate.ts`): only the three keys; `portalUrl` an https address without credentials (300 characters); `playerEmail` an email shape (254); `contact` one line of 1 to 300 characters. A character the PDF font cannot draw (the standard Helvetica fonts, WinAnsi, so Latin letters with accents are fine and Chinese or Cyrillic are not) is a 400 as well, so the portal treats it like any PDF failure and sends the email without the PDF link.

## The template

`src/welcome-template.md` is a **copy** of the "Welcome PDF" tab of the Google Doc (the "For Approval" tab is ignored; nothing syncs with the Doc). The source gave text, heading levels and bold/italic only (no fonts or colours), so the PDF follows its structure and emphasis, not its exact look; the colours are the design system's brand tokens (ink `#17191c`, muted `#667085`, gold `#cda249`, gold text `#916b1a`). Layout: A4, the standard Helvetica fonts (regular, bold, oblique; nothing embedded, every viewer has them), wrapped paragraphs, bullets, a rule, headings kept with the text under them, a gold bar at the top and a footer with the page number.

Mapping from the source: `# ` title, `### ` subtitle, `## 01 | ...` section headings, plain paragraphs, the `(bold)` / `(italic)` markers became `**bold**` / `*italic*` (the source has no end marker, so the span is my reading: the italic closing line, the bold sentence in section 03, **Deemed Approved** in section 06, the italic sentence in section 01), the inline "- " items of section 07 became bullets, `-----` is a rule, and the closing block is centered (a comment line saying only "centered" starts it).

Editing it: change the Markdown, then run `pnpm run template:embed` (writes `src/template-text.ts`, which is what the Worker bundles; a test fails when the two differ).

Placeholders replaced at render time, in one pass: `[Insert Portal Link]` (the portal's sign-in page, `APP_URL/login`), `[Player Email]` (the player's login email), `[Insert Contact Information]` (`SUPPORT_CONTACT`, set by the owner). A value that is empty, or anything that still looks like a placeholder afterwards, means no PDF: a PDF with a `[...]` in it is never made. The portal does not call the Worker at all without `SUPPORT_CONTACT`.

## The public bucket

`WELCOME_FILES` is a **separate public bucket per environment**: `portal-welcome-staging` and `portal-welcome-production` (`portal-welcome-local` is wrangler's local simulation and has no public address). It is never the portal's receipts bucket (`portal-files-*`, private); a test refuses a `portal-files` name here.

The owner, once per environment, before the first deploy:

1. `pnpm exec wrangler r2 bucket create portal-welcome-staging` (and `-production`).
2. Turn public access on for the bucket (Cloudflare dashboard > R2 > the bucket > Settings > Public access). A custom domain is recommended for production; the `r2.dev` address is rate limited and meant for development.
3. Add a **lifecycle rule that deletes objects after 30 days** (R2 > the bucket > Settings > Object lifecycle rules). The link in the email then stops working.
4. Put the bucket's public address in `PUBLIC_BASE_URL` of that environment in `wrangler.jsonc` and deploy. While it is empty the Worker makes nothing and the portal sends the approval email with the activation link only.

What is in the object: the player's login email, the portal address and the support text, nothing else (no name, phone, program or payment data). Protection: 128 random bits in the path, the object is not listable through the public address, one object per approval, the link is only in the email, and the 30 day lifecycle rule. Anyone who has the link can read the email address in it.

## Logs

Workers Logs (Cloudflare dashboard > Workers > welcome-pdf-production > Observability). Event names only, never an email, a contact, a portal address or a link: `welcome_pdf_created`, `welcome_pdf_invalid`, `welcome_pdf_unconfigured`, `welcome_pdf_render_failed`, `welcome_pdf_store_failed`, `welcome_pdf_unhandled`.

## Scripts and tests

| Script | Does |
|---|---|
| `pnpm dev` | `wrangler dev` with a local R2. Pass `--var PUBLIC_BASE_URL:https://files.example` to get a link back; `curl -X POST localhost:8787/generate -H 'content-type: application/json' -d '{"portalUrl":"https://portal.example/login","playerEmail":"a@example.com","contact":"help@example.com"}'`. |
| `pnpm run deploy --env staging` | `wrangler deploy` (CI does this; the bucket must exist). |
| `pnpm template:embed` | Regenerates `src/template-text.ts` from the Markdown. |
| `pnpm test` | Validation, the template and the placeholders, the layout and a smoke test (output starts `%PDF`, reloads, A4), the handler with a fake bucket (key pattern, public URL, no email in the log), the wrangler config, and that the entry point exports only its handler (workerd refuses other exports). No network. |

Pdf quality: look at a sample in your own viewer before production. Some tools (previewers that substitute fonts) draw the bold standard font as regular; the file itself names Helvetica-Bold and Helvetica-Oblique.
