# CV redaction Worker

Partners (anyone with a public CV link) must not see a player's contact details. When a CV is approved, the portal sends the PDF and the player's contact values (read from D1 only) to this Worker. The Worker removes the matching text and returns a *redacted copy*. An admin renders that copy in CV Review, the Worker turns the page images into an image-only *partner copy*, and the admin confirms it. Partners only ever get that confirmed copy.

See [plan 0113](../../docs/6-delivery-planning/0113_cv_contact_redaction.md) (issue #142).

## Environments and access

| Environment | Worker |
| --- | --- |
| Local | `cv-info-redact` |
| Staging | `cv-info-redact-staging` |
| Production | `cv-info-redact-production` |

The Worker has **no public address**: `workers_dev` and preview URLs are off and it has no route. Only the portal calls it, through the service binding `CV_REDACT` (in each environment of `apps/portal/wrangler.jsonc`). It has no bucket, database, variable or secret, and stores nothing. Logs hold event names, codes, counts and timings only. Deploy it before the portal, as the workflows do (job `deploy-cv-redact`). It needs Workers Paid (`limits.cpu_ms`).

## Routes

Every answer has `X-Redactor-Version` (`REDACTOR_VERSION` in [`src/contract.ts`](src/contract.ts); the portal has the same number in `src/lib/cv-redact.ts` and a test checks it). Errors are `{"error": "<code>"}`. Other paths and methods: `404`.

`POST /redact`, `multipart/form-data`: `file` (the PDF, at most 10 MB and 20 pages, else `413 too_large`) and `values` (JSON list of `{kind, value}`, kind `email`, `phone`, `address`, `postal` or `handle`).

- `200`: the redacted PDF, `X-Redact-Count` (operations removed) and `X-Page-Sizes` (`[[w,h],...]` in points, rotation applied).
- `422 no_text_layer`: page 1 has no text, or only images and no text, or a glyph cannot be read (no ToUnicode, unknown glyph names). No OCR.
- `422 invalid_pdf` (cannot be parsed), `422 unsupported_pdf` (encrypted, a structure the reader cannot follow, a matched text in clip mode or with a displacement it cannot keep, text inside Type 3 glyphs).
- `500 redaction_incomplete`: the output read again still matches. A partial file is never returned.

What is removed: the known values (emails, phones compared by digits, addresses, postal codes on address lines, handles), any email, `+` numbers, 7+ digit numbers on or right after a Phone/Mobile/Tel/Cell/WhatsApp/Contact label (not dates or seasons), social media URLs, `@handles`, and the text after an `Address` label. A matched text operation is removed whole and replaced by a move of the same width, so the text after it stays in place; a black box is drawn over where it was. Form fields are flattened first and annotations dropped.

`POST /assemble`, `multipart/form-data`: `pages` (JPEGs in page order, at most 2400 x 3400 px and 2 MB each) and `sizes` (JSON `[[w,h],...]` in points). Each JPEG is decoded to pixels and encoded again (quality 85), so no metadata or extra bytes survive. The answer is a new PDF with one full-page image per page and nothing else (no text, fonts, Info or XMP). Bad input: `422 invalid_pages`.

## Fixtures and local check

`pnpm fixtures` writes the synthetic fixtures in `test/fixtures/` from [`scripts/make-fixtures.ts`](scripts/make-fixtures.ts). Every value is fake ([`tests/fake-player.ts`](tests/fake-player.ts)). Never commit a real CV.

`pnpm dev` starts the Worker on `localhost:8787`. `pnpm spike [folder of local CVs]` times `/redact` on every fixture and `/assemble` of 20 pages, and counts refusals (it prints codes and counts only).

Local check: `curl -X POST localhost:8787/redact -F file=@test/fixtures/cv-form.pdf -F 'values=[{"kind":"email","value":"jordan.example@example.com"}]' -o out.pdf`.
