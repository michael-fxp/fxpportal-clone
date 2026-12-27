# Welcome PDF Worker

When an admin approves a player, the portal asks this Worker to create a Welcome PDF. The Worker stores it under `welcome/` in the portal's private R2 bucket. It returns the file ID. The portal adds `APP_URL/welcome/<id>.pdf` to the approval email and serves the file.

See [plan 0067](../../docs/prd/0067_send_payment_link_from_approvals.md).

## Environments and access

| Environment | Worker |
| --- | --- |
| Local | `welcome-pdf-generator` |
| Staging | `welcome-pdf-generator-staging` |
| Production | `welcome-pdf-generator-production` |

The Worker has **no public address**. It disables `workers_dev` and preview URLs, and has no route. Only the portal calls it, through `WELCOME_PDF`. The binding appears in each environment in `apps/portal/wrangler.jsonc`, like `SEARCH_ENGINE`. It needs no bearer token. Deploy this Worker before the portal, as the workflows do.

## Acceptance Letter route (issue #152)

`POST /letter` makes the Acceptance Letter PDF and returns the bytes (`200`, `application/pdf`). It stores nothing and does not use the bucket. The portal sends the plan's letter snapshot (an `application/json` body up to 16 KB, the `LetterValues` type in [`src/types.ts`](src/types.ts)): every date, amount and deadline is already worded by the portal. [`src/validate-letter.ts`](src/validate-letter.ts) accepts only the known keys, single-line text within each limit, and an `https:` case study link. A bad body gets `400 { "error": "Invalid request." }`; a render failure gets `500`. The portal attaches the bytes to the letter email and renders again from the same frozen snapshot for a retry or a copy.

Issue #178 puts the letter on the FXP letterhead (logo, wordmark and company block on page 1, a slim header after, a grey footer band, numbered gold headings). The body carries the chosen plan only (`plan`: `full`, `split` with an optional pay-in-full line, or `custom`), the guarantee lines by program, the offer currency's bank details (`pay`, read by the portal from its settings at render time) and the public Terms of Service link (`termsUrl`). During the rollout the #152 body (`fullPrice`, `selected`, `amountNow`...) is still accepted: it gets the same plan and the "see your portal" payment line. Deploy this Worker before the portal.

Issue #224 (0.4.0) follows the Portal Pack's sections 1 to 6: 1 Where you are now, 2 What is holding you back (`struggleRows`, at most 3, a two-column table), 3 Your pathway (`pathwaySection`: the staircase Now, window 1 and window 2 drawn with pdf-lib rectangles, the coverage lines, the price cards and a line from Jay; `version` is `full` or `two_only`), 4 Where we will focus (`focus`, 1 or 2 paragraphs), 5 What is included (`included` is 5.1 Every pathway and `includedTwoWindow` 5.2 Added with Two Window) and 6 Our guarantee (`guaranteeSection`). Each key is optional and worded by the portal; the Worker computes nothing. `pathway` stays the closer's "Why this pathway" text, drawn under section 3 only when `pathwaySection` is missing. The staircase, its cards and the quote are kept on one page. The case study block is no longer drawn (`caseStudy` is still accepted). A body without the new keys renders as before, without sections 2 and 4. Deploy this Worker before the portal: the old Worker refuses the new keys.

Issue #225 (0.5.0) adds the pack's page 1 and payment page: the full company block and the footer company line on every page, the title block (`header`: the letter number FXP-ACC-YYYY-NNNN, the full name, the FXP contact), the player table (`player`), "Dear [First name]," with the congratulations line and the optional parent line (`parentName`), section 7 Your investment and payment (`payment`: pathway, investment in EUR, the converted amount with the Airwallex rate date, the plan line; then 7.1 the bank details of `pay` with the payment reference, the proof line and the small print with the Player Agreement link `agreementUrl` and the Terms link) and section 8 Your place and next steps (`nextSteps`: the window, the day, four boxes and the reopen line), then "Welcome to FUTXPERFORM." and the signature. Each key is optional: a body without `payment` keeps the #178 blocks. A heading always moves to the next page with its first lines. Deploy this Worker before the portal: the old Worker refuses the new keys.

Issue #428 (0.8.0) adds two optional keys to `pay.bank`, `intermediaryBank` and `intermediaryBic` (the EUR SWIFT account's intermediary bank, printed after the bank address), and `pay.note`, one line printed under the bank details ("Paying from elsewhere? See your portal for other bank details.") when FXP has a second EUR account. The portal sends them only when they are set, so a letter without a SWIFT account is the same payload as before. Deploy this Worker before anyone enters the EUR SWIFT account: the old Worker refuses the new keys.

Issue #816: a staircase box grows when its text needs more than one line ("AMATEUR, NO MEN'S MINUTES"); a one-line level keeps the heights 46 and 96. The payload has no new keys.

Signature: put Jaden's signature as `assets/signature.png` (transparent background, about 600 x 200 px) and run `pnpm run signature:embed`; it writes `src/signature-png.ts`. Until then the module is empty and the letter prints the text signature (rule, name, title).

The logo is `assets/futxperform-logo.png` (the design system badge at 1024 px), embedded as `src/logo-png.ts` by `pnpm run logo:embed`. To use the owner's letterhead artwork, replace the PNG and run the script again.

The letter uses the same WinAnsi fonts. Accented Latin letters and `€` draw as they are. Other letters are drawn without their accent (`ł` as `l`, `ș` as `s`); anything else becomes `?`. The Terms of Service link is a clickable PDF link.

Local check: `pnpm dev`, then `curl -X POST localhost:8787/letter -H 'content-type: application/json' -d @letter.json -o letter.pdf` with a body like `SAMPLE` in `tests/letter.test.ts`.

## Route and validation

`POST /generate` accepts an `application/json` body up to 4 KB:

```json
{
  "recipientName": "Test Player",
  "portalUrl": "https://portal.example/login",
  "playerEmail": "player@example.com",
  "contact": "help@example.com"
}
```

The portal supplies the player's name, or the guardian's name when a guardian completes the form.

Only these four keys are valid. [`src/validate.ts`](src/validate.ts) trims each value and requires nonempty, single-line text:

| Field | Rule |
| --- | --- |
| `recipientName` | Up to 120 characters |
| `portalUrl` | Up to 300 characters. HTTPS, without credentials. Local `localhost` and `127.0.0.1` URLs can use HTTP. |
| `playerEmail` | Email format, up to 254 characters |
| `contact` | 1 to 300 characters |

The PDF uses standard Helvetica fonts with WinAnsi encoding. Accented Latin letters work. Unsupported characters, such as Chinese or Cyrillic, cause a 400 response. On a PDF failure, the portal sends the approval email without the PDF link.

| Response | Meaning |
| --- | --- |
| `200 { "id": "<32 random hex>" }` | The Worker wrote `welcome/<id>.pdf`. |
| `400 { "error": "Invalid request." }` | Invalid body or unsupported character. The response does not identify a field. |
| `413` | Declared body length exceeds 4 KB. |
| `500 { "error": "The PDF could not be made." }` | Missing bucket binding, render failure or storage failure. |
| `404` / `405` | Wrong path / wrong method. |

Every response includes `Cache-Control: no-store`.

## Template

`src/welcome-template.md` copies the Google Doc's "Welcome PDF" tab. It ignores the "For Approval" tab. Nothing syncs with the Google Doc.

The source specifies text, heading levels and emphasis, but no fonts or colours. The PDF follows that structure and emphasis rather than the exact appearance. It uses these design-system colours: ink `#17191c`, muted `#667085`, gold `#cda249`, and gold text `#916b1a`.

The A4 layout uses standard Helvetica regular, bold and oblique fonts without embedding them. It wraps paragraphs and supports bullets and rules. Headings stay with the following text. A gold bar appears at the top, and the footer shows the page number.

Source mapping:

- `# ` marks the title. `### ` marks the subtitle. `## 01 | ...` marks section headings.
- Plain paragraphs stay as paragraphs.
- Source `(bold)` and `(italic)` markers become `**bold**` and `*italic*`. The source has no closing marker, so the selected spans reflect an interpretation.
- Those spans include the italic closing line, the bold sentence in section 03, **Deemed Approved** in section 06, and section 01's italic sentence.
- Section 07's inline "- " items become bullets. `-----` becomes a rule.
- A comment containing only "centered" starts the centered closing block.

To change the template:

1. Edit the Markdown.
2. Run `pnpm run template:embed` to update `src/template-text.ts`, which the Worker bundles.
3. Run the tests. A test fails if the Markdown and embedded text differ.

The renderer replaces these placeholders in one pass:

| Placeholder | Value |
| --- | --- |
| `[Player or Guardian Name]` | `recipientName` |
| `[Insert Portal Link]` | Sign-in page, `APP_URL/login` |
| `[Player Email]` | Player's login email |
| `[Insert Contact Information]` | Owner-configured `SUPPORT_CONTACT` |

An empty value or remaining placeholder prevents PDF creation. The portal does not call the Worker without `SUPPORT_CONTACT`.

## Private bucket and public PDF links

`WELCOME_FILES` uses the portal's existing bucket, also bound as `PORTAL_FILES`: `portal-files`, `portal-files-staging` or `portal-files-production`. A test compares the Wrangler configs.

**Keep the bucket private. It also contains payment receipts.** Do not give it a public address.

The Worker:

- Writes only `welcome/<32 random hex>.pdf` keys, with 128 random bits.
- Uses `keyFor` to reject IDs other than 32 hex characters. Tests restrict its bucket calls to `put`.
- Never reads, lists or deletes objects.
- Returns only `{ id }`. It does not know the public address.

Receipts use `submissions/<submission id>/<random>.<ext>`, so receipt and PDF keys cannot overlap.

The portal serves `APP_URL/welcome/<id>.pdf` without sign-in. It accepts GET only, `welcome/<32 hex>.pdf` keys only, and `application/pdf` objects only. Files older than 30 days return 404. Responses use `private, no-store` and `noindex`. See the [portal README](../portal/README.md).

Before relying on these links, the owner must configure each environment:

1. Open Cloudflare dashboard > R2 > `portal-files-staging` or `portal-files-production` > Settings > Object lifecycle rules.
2. Add a rule for prefix `welcome/` that deletes objects after 30 days.
3. Check that no lifecycle rule or public setting reaches `submissions/`.

This needs no new bucket, public access, custom domain or variable. The route refuses expired files even without the lifecycle rule. The rule removes the stored files.

Each PDF contains the recipient's name, player login email, portal address and support text. It contains no phone, program or payment data. Each approval creates one object. The portal never lists objects, and the email carries the link. The random path and 30-day limit restrict access. **Anyone with the link can read the personal details in the PDF.**

## Logs

Open Cloudflare dashboard > Workers > welcome-pdf-generator-production > Observability.

Logs contain event names only: `welcome_pdf_created`, `welcome_pdf_invalid`, `welcome_pdf_unconfigured`, `welcome_pdf_render_failed`, `welcome_pdf_store_failed`, `welcome_pdf_unhandled`. They never contain an email, contact, portal address or link.

## Scripts and tests

| Script | Purpose |
| --- | --- |
| `pnpm dev` | Runs `wrangler dev` with local R2. It returns `{ id }`. Use `--persist-to ../portal/.wrangler/state` to share the portal's local R2 state. Then open `/welcome/<id>.pdf` on the portal. |
| `pnpm run deploy --env staging` | Runs `wrangler deploy`. CI uses this command. The bucket must exist first. |
| `pnpm template:embed` | Regenerates `src/template-text.ts` from the Markdown. |
| `pnpm test` | Tests validation, template placeholders, layout, rendering, handler behavior, Wrangler config and entry-point exports. Tests make no network calls. |

Example local request:

```sh
curl -X POST localhost:8787/generate -H 'content-type: application/json' -d '{"recipientName":"Test Player","portalUrl":"https://portal.example/login","playerEmail":"a@example.com","contact":"help@example.com"}'
```

The PDF smoke test checks the `%PDF` prefix, reload and A4 size. Fake-bucket tests check one `put` under `welcome/`, the returned ID and no email in logs. Config tests check that the bucket matches the portal's `PORTAL_FILES`. Entry-point tests permit only the handler export, as workerd requires.

Inspect a sample in your own viewer before production. Some previewers substitute fonts and show bold text as regular. The file itself names Helvetica-Bold and Helvetica-Oblique.
