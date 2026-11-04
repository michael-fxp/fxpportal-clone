# Plan: Portal emails in the FutXPerform look

Status: built, not deployed (4 Nov 2026, portal 0.3.13 after the gate-3 change round; first build 0.3.12; 0.3.9 to 0.3.11 were taken by plan 0068, merged in from staging for the pre-release); decisions made. See **As built**. Branch `feat/0069-payment_invite_email_theme`.

Every email the portal builds is bare `<p>` HTML or text only: the player payment link and approval/activation invitation (plan 0067), the admin "awaiting approval" notice (plan 0039), and the staff invite and password reset (text only). Give all of them the design-system look: logo, white card on the grey canvas, gold button, token colours, Inter or system font. Light polish of the copy (shorter lines and button labels, same facts); same links, same rules, subjects unchanged. Staff mails get an HTML part.

## Current state

- `apps/portal/src/lib/payment-link.ts`: `PAYMENT_LINK_SUBJECT`, `paymentLinkMail({ to, firstName, link })` builds `text` (5 lines joined by blank lines) and `html` (5 `<p>`, link text "Open your page"). First name cleaned of `\r\n  <>`, fallback "there". `PAYMENT_LINK_HOURS = 24`.
- `apps/portal/src/lib/player-invite-mail.ts`: `PLAYER_INVITE_SUBJECT`, `INVITE_HOURS = 24`, `playerInviteMail({ to, firstName, link, welcomePdfUrl?, contact? })`; `<p>` HTML, links "Activate your Player Portal" and, only with a PDF, "Open your Welcome guide (PDF)"; contact cleaned like the name.
- `apps/portal/src/lib/approval-notice.ts`: `Mail` type, `escapeHtml`, `oneLine`, `reviewUrl`; `approvalMail(notice)`: lead line, a `<table>` of rows (Player, Program, Program price, Amount reported (not verified), Submitted by), link "Review the registration", verify-payment line; text part mirrors it. Admin-facing, so it carries program and amounts by design.
- Senders: `server/payment-links.ts` (link `new URL("/pay/<token>", baseUrl)`), `server/player-invite.ts` (link `new URL("/accept-invite", baseUrl)`), `server/approval-notice.ts` (`resendMailer`, `mail-guard.ts`: `[staging]`/`[local]` subject prefix, outside production only `delivered@resend.dev`). Unchanged by this plan.
- Staff invite and password reset: `server/account-auth.ts` `requestPasswordReset` (~l.56) calls `deliverMail({ to, subject, text: \`Open ${target.href}\` })`; `MailMessage = { to, subject, text }`; subjects "Activate your FUTXPERFORM account" / "Reset your FUTXPERFORM password"; token lifetimes invite 7 days, reset 1 hour. `server/auth.ts` `getAuth()` passes **no** `deliverMail`, so in the deployed portal these mails are not sent today (the endpoint answers 503); only tests pass a mailer.
- Theme: `apps/shared/design-system/src/tokens/index.ts` (`tokens`), exported from the package root only, which also exports every React component.
- Logo: `apps/shared/design-system/src/assets/futxperform-logo.webp` (1024 px round badge, WebP). `apps/portal/public/` has no logo; WebP is not shown by Outlook desktop and some others.
- Tests that assert copy or exact HTML:
  - `tests/payment-link-ui.test.ts` ~l.78: `href="<link>"`, text `/24 hours/`, `/We never ask for passwords/`, no `password:`.
  - `tests/player-invite.test.ts`: l.65 text starts with `Hi Ana,`; l.66 `href="${PDF_URL}"`; l.67 contact text; l.68 no `password:`/`your password is`/`temporary`; l.38 `tokenOf` regex on the text link; l.108/243/321 no `Welcome guide|.pdf` without a PDF; l.324 exact `Your Welcome guide (PDF): ${PDF_URL}` and exact `<a href="${PDF_URL}">Open your Welcome guide (PDF)</a>`; l.325 exact `Questions? Reply to the Fut x Perform team.`.
  - `tests/approval-submission.test.ts` ~l.211-228: values in html and text, escaping, exact `<a href="https://portal.example/approvals/...">`, `Program price: Not given`, `Amount reported \(not verified\): Not given`, `corrected and sent again`, subjects.
  - `tests/account-auth.test.ts` l.79 and l.90: link read as `text.replace("Open ", "")`; mailer stub typed `{ text }`.
- Portal version 0.3.8.

## Scope

In: HTML of `paymentLinkMail`, `playerInviteMail`, `approvalMail`; a new HTML part plus polished text for the staff invite and reset mails (a pure builder in `lib`); light polish of every text part to match the HTML wording; a shared email layout; a PNG logo in `apps/portal/public`; a local preview script for QA; tests (including updating exact-copy asserts); README line; version; `PLAN_STATUS.md`.

Out: the `/pay/[token]` page (already `PublicLayout`); subjects; triggers, tokens, link lifetimes, Resend setup, mail guard, Welcome PDF content; wiring a mailer into `getAuth()` (staff mails stay unsent in the deployed portal until a separate plan does that; this plan only makes the message ready); React Email/MJML; dark-mode styles; sending any real mail.

## Decisions

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Scope | All portal mails: player payment link and invitation, admin awaiting-approval notice, staff invite and password reset (HTML part added) | Staff mails are not delivered by the deployed portal today (`getAuth` has no mailer); wiring one is out of scope |
| 2 | Logo | Hosted PNG from the portal's own address; `alt` text when images are blocked | |
| 3 | Dark mode | Light only, `color-scheme: light` | |
| 4 | Copy | Light polish: shorter lines and button labels, same facts; subjects unchanged | Text parts change to match; exact-copy tests updated |
| 5 | Brand spelling (owner, gate 3) | "FutXPerform" everywhere "Fut x Perform" stood in the five mails: body copy, footer, logo alt text and `<title>`, and the two player subjects | Overrides "subjects unchanged" (Q4) for those two subjects only. The staff mails' "FUTXPERFORM" (subjects and copy, older than this plan) and non-mail strings (pay page, `PAYMENT_LINK_INVALID`) are left as they are |

## Approach

- **Tokens:** add a `"./tokens"` export to `apps/shared/design-system/package.json` (`src/tokens/index.ts`), so server code imports `tokens` from `@fxp/design-system/tokens` without loading React components. Values used: `canvas`, `surface`, `text`, `textSecondary`, `muted`, `border`, `action`, `actionText`, `accent`; `radius.card` 24px, `radius.control` 12px; `typography.family`.
- **Layout:** new pure `apps/portal/src/lib/email-layout.ts`:
  - `emailLayout({ preheader, logoUrl, blocks }): string` returns a full HTML document: `<!doctype html>`, `<meta charset>`, viewport, `<meta name="color-scheme" content="light">` and `supported-color-schemes` light; hidden preheader; outer 100% table on `canvas`; centred 560px card table on `surface`, 1px `border`, 24px radius, 32px padding; logo (64px, `alt="FUTXPERFORM"`) on top; footer line in `muted`.
  - Block helpers, all escaping their text: `emailParagraph(text)`, `emailButton(href, label)` (bulletproof table button, `action` background, `actionText` text, 12px radius, bold), `emailLink(href, label)` (secondary link in `accent`), `emailNote(text)` (small `muted` text), `emailRows(rows: [label, value][])` (two-column key/value table, label in `textSecondary`; for the admin notice).
  - `emailLogoUrl(link)` = `new URL("/email/futxperform-logo.png", new URL(link).origin).href`.
  - Inline styles only, tables for layout, no `<style>` dependence, no web font (`tokens.typography.family`, Inter first, falls back to system fonts; web fonts do not load in Gmail/Outlook). Light only with `color-scheme: light` (Q3).
- **Logo:** `apps/portal/public/email/futxperform-logo.png`, 128 px (shown at 64), made once from the WebP (`dwebp` + `sips`) and committed. URL from `emailLogoUrl(<the link the mail already carries>)`: built from `APP_URL` by every sender, so no signature or sender changes. Fails soft: the `alt` text shows when images are blocked.
- **Copy (light polish, Q4):** one wording per mail, used for both parts: the text part is the same sentences in the same order with the link after its label (`<label>: <url>`), the HTML is those sentences as blocks with the link as the button. Shorter sentences and button labels, no fact added or dropped. Keep in each mail: greeting `Hi <first name>,` (player mails), the lifetime as `24 hours` / `7 days` / `1 hour`, the "never ask for/email passwords" safety line, who to contact. Never use the words `password:`, `your password is` or `temporary`; no `Welcome guide` or `.pdf` without a PDF. The Spec Writer fixes the final strings in the spec; the builder puts them in fixture strings in the tests.
- **paymentLinkMail:** polished text; HTML: greeting, intro, button to the link (short label, e.g. "Upload receipt"), expiry note, safety note. Preheader: one short line on uploading the payment receipt.
- **playerInviteMail:** polished text; HTML: greeting, intro, button (e.g. "Activate portal"), PDF link (e.g. "Welcome guide (PDF)") only when `welcomePdfUrl` is given, expiry, help (contact), safety note. Preheader without "Welcome guide", ".pdf" or "password:".
- **approvalMail:** HTML on the layout: lead (new / corrected wording kept distinct; "corrected and sent again" stays), `emailRows` with the same five labels and values (labels unchanged, so "Not given" and "(not verified)" stay), button to `reviewUrl` (e.g. "Review registration"), verify-payment note. Text part polished the same way, rows still `Label: value` through `oneLine`. Logo URL from `reviewUrl`. Program and amounts stay: this mail goes to approvers only.
- **Staff mails:** new pure `apps/portal/src/lib/staff-auth-mail.ts`: `staffAuthMail({ kind: "invite" | "reset", link })` returns `{ subject, html, text }` with the current subjects (moved as constants, unchanged), a short line, a button ("Activate account" / "Reset password"), the lifetime (7 days / 1 hour, from named constants `STAFF_INVITE_SECONDS = 7 * 86400` and `STAFF_RESET_SECONDS = 3600` in `staff-auth-mail.ts`, which `account-auth.ts` then uses for `expires_at` in place of today's inline values (same values)), and the "ignore if not expected" safety note. No name (the query has none; not added). `account-auth.ts`: `MailMessage` gains `html`; `requestPasswordReset` calls `deliverMail({ to, ...staffAuthMail(...) })`. Redirect rule unchanged (link still from `APP_URL` only).
- **Unchanged:** subjects, `PAYMENT_LINK_HOURS`, `INVITE_HOURS`, staff token lifetimes, name/contact header cleanup, escaping of every person-supplied value, first name only in player mails, no amounts/program/password/attachment in player mails, no password in any mail, no `attachments` key, the mail guard and staging/local prefix (added by the mailer, outside these functions).
- **Preview for QA:** `apps/portal/scripts/mail-preview.ts`, `pnpm --filter @fxp/portal mail:preview`: writes to `/tmp/fxp-mail-preview/`, with sample data and `http://localhost:3000` links, and prints the paths:
  - `payment-link.html`, `player-invite.html`, `player-invite-pdf.html` (PDF and contact), `player-invite-hostile.html` (name `<b>Ana</b>`, contact with `<script>`);
  - `approval-new.html`, `approval-corrected.html`, `approval-hostile.html` (player name `<img src=x onerror=alert(1)>`, closer with `<script>`, blank money fields);
  - `staff-invite.html`, `staff-reset.html`.
  Nine files. Sends nothing, reads no env or database. QA opens them in Helium (`file://`, with the dev server running so the logo loads) at desktop and 375px width.
- **Tests:**
  - New `tests/email-layout.test.ts`: document has `color-scheme` light, the card, logo URL absolute from the link origin, button uses `#cda249` / `#211a0c`, every helper (incl. `emailRows`) escapes `<`, `"` and `&` (incl. in `href`).
  - Each mail: text part equals a fixture string of the new wording; HTML contains each sentence of the text; button `href` is the link; no `<script`, `<b>`, `<img` or raw contact markup.
  - Update exact-copy asserts to the new wording, same intent: `payment-link-ui.test.ts` (safety line regex), `player-invite.test.ts` l.65-69, l.324 (PDF line in text, and `href` + label instead of the exact anchor), l.325 (help line); `approval-submission.test.ts` l.219 (check `href="…"` on the button, not the exact `<a href="…">`), lead regexes if their words change; `account-auth.test.ts` l.79/l.90 read the link with a URL regex instead of `replace("Open ", "")`, stub typed with `html`, plus asserts on staff subjects, html present, lifetimes in the text, no password in either part.
  - Keep: player mails have no amount or program words, no `attachments` key, 24-hour constants, escaping and header-cleanup asserts.
- **Docs:** portal README mail section (one line on the layout, the staff HTML part and `mail:preview`); bump portal to 0.3.12; `PLAN_STATUS.md`.

## Risks

- Email clients strip CSS or ignore radius (Outlook desktop squares corners). Mitigation: tables + inline styles, bulletproof button; square corners are acceptable.
- Logo not shown: images blocked by default, or staging behind Cloudflare Access (staging mail only reaches `delivered@resend.dev` anyway). Mitigation: `alt` text, layout works without the image.
- Dark-mode clients (Gmail app, Outlook) may invert colours. Mitigation: `color-scheme: light`, logo has its own white disc, gold on white keeps contrast.
- Preview is not a real client. Mitigation: the skill forbids real sends; the owner can check one production email after release.
- Copy polish drops or changes a fact (lifetime, contact, safety line). Mitigation: fixture strings reviewed in the spec; tests keep `24 hours`, contact, safety-line and no-password asserts; QA reads each preview against today's text.
- Exact-copy and exact-HTML tests break. Mitigation: updated in this plan, same intent, listed above.
- Staff mails look done but are still not delivered in the deployed portal (no mailer in `getAuth`). Mitigation: stated in Scope, README and PR; a follow-up plan wires the mailer.
- Admin notice rows in a nested table render cramped at 375px. Mitigation: label above value is acceptable; QA checks at 375px.
- Root package import pulling React into the Worker bundle. Mitigation: the new `./tokens` subpath export.

## Todo

- [x] `./tokens` export in the design-system `package.json`.
- [x] PNG logo in `apps/portal/public/email/`.
- [x] `lib/email-layout.ts` (incl. `emailRows`, `emailLogoUrl`) and `tests/email-layout.test.ts`.
- [x] `paymentLinkMail` polished text and HTML on the layout; update `payment-link-ui.test.ts`.
- [x] `playerInviteMail` polished text and HTML on the layout; update `player-invite.test.ts` copy and anchor asserts.
- [x] `approvalMail` polished text and HTML on the layout; update `approval-submission.test.ts`.
- [x] `lib/staff-auth-mail.ts`; `account-auth.ts` uses it and sends `html`; update `account-auth.test.ts`.
- [x] `scripts/mail-preview.ts` (nine files) and the `mail:preview` script.
- [x] README line, portal 0.3.12, `PLAN_STATUS.md` row 0069; `pnpm run check`.
- [ ] QA: `mail:preview`, screenshots of each file in Helium (desktop and 375px) on the PR.

## Acceptance

1. `pnpm --filter @fxp/portal mail:preview` writes the nine HTML files and sends no email.
2. Payment link email in the browser: grey background, white rounded card, FUTXPERFORM logo on top, "Hi Ana," then the polished sentences, a gold button with dark text that opens the link, expiry and safety lines in smaller grey text.
3. Player invitation without PDF: same look, gold activation button; no Welcome guide link anywhere.
4. Player invitation with PDF and contact: also shows the Welcome guide (PDF) link below the button and the contact line.
5. Hostile player file: the name and contact show as plain text (`<b>Ana</b>`, `<script>` visible as characters), nothing bold, no script runs.
6. Admin notice (new and corrected): same look, lead line, the five labelled rows with program, price and reported amount, a gold review button that opens the approval page, verify-payment note. Corrected file says it was corrected and sent again. Hostile file: name and closer show as characters, no image or script; blank money shows "Not given".
7. Staff invite and reset: same look, gold button, lifetime (7 days / 1 hour), safety note; the plain text part has the same words and the link.
8. At 375px width every card fits the screen without horizontal scroll and the button is fully visible.
9. With images off (or the logo URL failing), the "FutXPerform" alt text shows in full and the rest is readable.
10. Subjects of all five mails are unchanged except the brand spelling (Decision 5); each plain text part matches its HTML wording, with the same facts as before (tests).
11. No player email shows an amount, program, password or attachment; no email shows a password; player links still expire after 24 hours, staff invite 7 days, reset 1 hour (tests).
12. `pnpm run check` passes.

## As built

- `@fxp/design-system/tokens` subpath export; `src/lib/email-layout.ts` (`emailLayout`, `emailParagraph`, `emailButton`, `emailLink`, `emailNote`, `emailRows`, `emailLogoUrl`); `escapeHtml` moved there and re-exported from `approval-notice.ts` (no import cycle).
- Logo `apps/portal/public/email/futxperform-logo.png`: 128 px, made from the WebP (`dwebp`, then a round alpha mask and resize with Pillow, since the WebP has black square corners and no alpha; it now looks like the round badge the app shows).
- Final wording (text part = HTML sentences, link after its label):
  - Payment link: "Hi Ana," / "Your secure Fut x Perform page is ready. Check your details, pay and upload your payment receipt there." / button "Upload receipt" / "The link expires in 24 hours and stops working once your receipt is uploaded. If it has expired, ask the Fut x Perform team for a new one." / safety line unchanged.
  - Player invite: "Your Fut x Perform registration is approved. Activate your Player Portal and choose your own password." / button "Activate portal" / link "Welcome guide (PDF)" only with a PDF / "This link works once and expires in 24 hours. If it has expired, ask the Fut x Perform team for a new one." / help and safety lines unchanged.
  - Approvers: leads unchanged, rows unchanged, button "Review registration", "The amount reported is what the closer entered. Verify the payment before you approve."
  - Staff invite: "You have been invited to the FUTXPERFORM portal. Activate your account to sign in." / "Activate account" / "This link works once and expires in 7 days." / "If you did not expect this message, you can ignore it."
  - Staff reset: "Someone asked to reset the password of your FUTXPERFORM account." / button "Reset password" / "This link works once and expires in 1 hour." / "If you did not ask for this, you can ignore this message. Nothing changes until the link is used."
- Deviation: the staff reset text part labels its link "Reset password here: <url>" (not "Reset password: <url>"), because the plan forbids the words `password:` in any mail; the HTML button keeps "Reset password".
- Gate-3 change round (portal 0.3.13):
  - Brand: "Fut x Perform" became "FutXPerform" (`EMAIL_BRAND` in `email-layout.ts`: footer, `<title>`, logo alt) in the payment link and invitation copy and subjects ("FutXPerform: upload your payment receipt", "Welcome to FutXPerform: activate your Player Portal"). Decision 5.
  - Hostile name and contact (criterion 5): the first build stripped `<` `>` from them (the preview showed "Hi b Ana /b"). That strip was not needed for headers: neither value goes into a header (player subjects are fixed, `to` is the address, Resend gets JSON). New `bodyLine()` folds only line breaks; `emailParagraph`/`emailNote` escape the rest, so the HTML shows `<b>Ana</b>` as characters and the text part has it literally. The approvers' subject keeps `oneLine` (line breaks only), as before.
  - Logo alt (criterion 9): the fixed 64x64 box (`height` attribute plus CSS `width/height:64px`) clipped the alt text to "FUTXPE". Now `width="64"` (Outlook) and CSS `width:auto;height:auto;max-height:64px`, alt text 16px bold in the text colour, no `height` attribute (with both attributes Chromium keeps a square box). Checked with `mail:preview` in headless Chromium: images blocked, the alt reads "FutXPerform" in full (one 24px line); images loaded, the logo is 64x64.
- Tests: `email-layout.test.ts` (alt text and no fixed box, brand, `bodyLine`), `payment-link-ui` and `player-invite` (escaped brackets in HTML, literal in text, subject and `to` untouched, new spelling).
- `pnpm --filter @fxp/portal mail:preview` writes the nine files to `/tmp/fxp-mail-preview/`.
- Tests: new `tests/email-layout.test.ts` (layout, helpers, escaping, staff mails); updated `payment-link-ui`, `player-invite`, `approval-submission`, `account-auth` (fixture wording, button `href`, logo, staff subjects, html part, 7 day / 1 hour token lifetimes, no password).

## To confirm

None; all answered.
