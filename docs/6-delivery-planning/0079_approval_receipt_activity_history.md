# Plan: Approvals name links, receipt-style Payment history, Activity history

Status: built, not deployed (portal 0.3.24, no migration). Branch `feat/0079-approval_receipt_activity_history`.

In portal Approvals: player names open the approval detail page, Payment history becomes a simplified receipt with green plus signs, a payment-link upload gets its own entry marked as needing verification, and Decision history becomes Activity history with date and time.
Approach below follows the answers in **Decisions**.

## Current state

- List: `apps/portal/src/components/player-approvals-page.tsx`, `approvalColumns`. The name cell is plain `<strong>` text; the detail page opens only through the Action menu. The Players table already links names (`player-name-link` in `players-page.tsx`).
- Detail: `apps/portal/src/components/player-approval-detail.tsx`. `PaymentsCard` (line 148), Decision history card using `DecisionHistory` (lines 149-152). The request-changes and reject modals say "decision history" (line 158).
- Payments card: `apps/portal/src/components/payments-card.tsx`, shared by `review` (Approvals), `full` (`closer-player-view.tsx`) and `view` (`player-detail.tsx`). Table columns are Date paid, Entry, Amount, Note, Status, Entered by, Actions. Footer rows Reported, Verified, Remaining are lines 116-120.
- History data: `apps/portal/src/lib/payments.ts`, `historyOf` and `paymentsDetail`. `PaymentRowView` has `paidOn` (date only) and `createdAt` (full timestamp), but does not say what a reversal reverses.
  - Reversing a verified payment posts two reversal entries, one for the verification and one for the payment (`server/payments.ts`).
  - A correction reverses the old price with no price edit, and that shows as a plain Reversal row.
- Link flow: `apps/portal/src/server/payment-links.ts`, `uploadReceipt`. There is no payment provider or webhook, and `payment_url` is a pasted link. The portal learns of a payment only when the player uploads a receipt. The upload batch marks the link used (`payment_links.used_at`), adds the file and moves the submission to `pending_review`. It writes no ledger row, and the pay form has no amount field.
- The USD 500 "Provisional" entry is the closer's "Amount paid", posted by `openingLedger` when the submission is created, before the player has paid. A blank amount means no entry.
- Ledger guard: a new `payment_reported` goes in if the unreported balance covers it. USD 500 on a USD 1,200 price leaves room for a second USD 500, so nothing would refuse a double count.
- Activity: `/api/approvals/<id>` returns decisions with actor and reason, and masks the actor as "Approver" for a closer (plan 0053). `activityFrom` (`lib/player-detail.ts`) and `Timeline` are the Player Detail pattern; `Timeline` has no reason field. `DecisionHistory` has title, tone, meta and reason.
- Times: the page shows the viewer's local time (`submittedText`). `today` for payments uses Asia/Manila.
- Figma reference: returned 403 without sign-in, so it has not been read.

## Scope

In:
- Linked player names in the Approvals table, all tabs, for admins and closers.
- Receipt-style Payment history in the `review` variant, with a new design-system component and story.
- A receipt-upload entry in Payment history and Activity history.
- Activity history replacing Decision history on the approval detail page.

Out:
- Provider webhook or automatic payment detection.
- Ledger accounts, decision rules, payment schedule logic.
- Approvals tabs and filters.
- Player Detail's own Activity tab.
- `full` and `view` variants of the Payments card (decision 4).
- Production release.

## Approach

**1. Name link.** In `approvalColumns`, the name becomes a `next/link` to `/approvals/<id>` with the `player-name-link` style. An empty name shows the email as the link text, without repeating it below. The Action menu stays.

**2. Upload data, no ledger change, no migration.**
- `server/payments.ts` reads `used_at` from `payment_links` for the submission where it is set. `paymentsDetail` takes these as optional `uploads` and returns `uploads: { at }[]`. No token, hash or link id is sent.
- Older uploads appear on their own, so no backfill. Each upload is one entry, including a replacement during `pending_review`.
- A corrected registration shows only its own uploads.
- `PaymentRowView` gains `reverses?: "payment" | "verification" | "price"`, filled from the entry the reversal names.

**3. Receipt.** New design-system component `ReceiptSlip` with a story, styled from tokens in light and dark. It holds a real `<table>` with visually hidden headers, so screen readers and `getByRole("row")` keep working. The look is built with the `frontend-design` skill from the reference frame in **Decisions**, adapted to portal tokens and dark mode.
- Heading stays "Payment history". "Payment receipt" is already the uploaded-file card.
- Lines, oldest first:

| Line | Amount | Status | Action |
|---|---|---|---|
| Payment | green `+ USD 500` | Provisional or Verified badge | Verify, where `canVerify` |
| Reversed payment | muted, struck through | Reversed badge | none |
| Reversal | red `− USD 500`, once even when two entries were posted | none | none |
| Price correction | `USD 1,200 to USD 1,000`, no sign | none | none |
| Price reversal from a correction | not shown | | |
| Receipt upload | no amount | Needs verification, or Verified once all reported money is verified and some exists | none |

- Verification entries are not lines. They show as the status of their payment.
- The date column is the date paid, or the upload date. The note is a muted second line under the entry name.
- Entered by leaves the receipt and moves to Activity history.
- Receipt-upload line text: "Player paid by payment link, receipt uploaded".
- If nothing is reported, an admin gets a hint under the line: "No amount reported. Add it on the player's page", linking to `/closers/<id>`. `review` has no Add payment button.
- Footer: Reported and Verified go. One row remains, "Remaining balance", with the existing "USD 700 once reported payments are verified" line.
- The Summary block, the Verify dialog, the Edit price button and the approve dialog figures stay as they are.

**4. Activity history.** A new pure helper `approvalActivity` in `lib/player-approvals.ts` merges decisions, payment entries and uploads, newest first, into `DecisionItem`s. Render with the existing `DecisionHistory` under the heading "Activity history". No new timeline component.
- Events and titles:
  - Recorded decision: existing `RECORDED` titles and tones
  - "Payment of USD 500 reported", "verified", "reversed" (one event for a reversal, even when two entries were posted)
  - "Price changed from USD 1,200 to USD 1,000"
  - "Player uploaded a payment receipt"
- Meta line: actor, date and time, plus "Paid Nov 6, 2026" on a reported payment. Existing "Payment verified by approver" stays on approvals.
- Reason box: decision reason, reversal reason, price reason, payment note.
- Actor: decisions as the API sends them; "Player" for uploads.
- For a closer (`readOnly`), payment events show no actor name, so "Approver" stays masked.
- Data comes from the `payments` state already filled by `onLoaded`, so a Verify updates Activity without a page reload. While `payments` is null, decisions still show with a muted line: "Payment activity appears once the Payments section has loaded."
- The modal text changes to "activity history".

**5. Tests and docs.**
- `tests/approval-ui.test.ts`: name link, email fallback.
- `tests/payments-card-ui.test.ts`: signs, no Reported or Verified footer rows, `full` and `view` markup unchanged.
- `tests/payments.test.ts`: `reverses`, `uploads`.
- `tests/payment-links.test.ts`: upload adds no `payments` row, and `uploads` lists it.
- New tests for `approvalActivity`, including the single event for a reversed verified payment and the closer's masked view.
- `e2e/70-approval.spec.ts` and `e2e/75-closer-approval.spec.ts`: heading becomes "Activity history".
- Design-system test for `ReceiptSlip`.
- `PLAN_STATUS.md`, this plan's `Status:` and **As built**, portal patch version.

## Risks

- **Green plus on money not proven.** The closer's entry exists before the player pays, so "Awaiting payment" rows can show a green `+ USD 500`. The Provisional badge stays beside it. Accepted in decision 2.
- **Plus next to an unchanged balance.** `+ USD 500` above "Remaining USD 1,200" reads as an error, because Remaining counts verified money only. The "once verified" line stays with it.
- **The upload entry has no amount.** The player typed none, and inventing one would break the ledger. The line says plainly that it needs verification, and Verify stays on the closer's entry.
- **Double lines on reversal.** Handled by `reverses`, with a test.
- **Closer sees the approver through payment names.** Handled by hiding actors on payment events in Activity. The API still sends `enteredBy`, as it does today, because `full` shows it.
- **Two looks for one history.** Approvals gets the receipt and the closer and Player Detail views keep the table, by decision 4.
- **Colour contrast.** The green and red must pass in light and dark on the slip. The sign is real text, so meaning does not rest on colour.
- **Narrow screens.** The slip must fit 390px with no sideways scroll, and Verify must stay reachable.
- **Stale e2e.** `e2e/60-payments.spec.ts` line 54 still expects a Method column, removed by plan 0067, so it looks stale already. It covers `full` and stays out of this change (decision 4).

## Todo

- [x] Name link and email fallback in `approvalColumns`, with test
- [x] `reverses` and `uploads` in `lib/payments.ts`; read `used_at` in `server/payments.ts`, with tests
- [x] `ReceiptSlip` in the design system, with story, test and export (load the `frontend-design` skill first)
- [x] `review` variant renders the slip; `full` and `view` unchanged
- [x] `approvalActivity` helper, with tests
- [x] Activity history card on the detail page; modal text
- [x] Update e2e headings; run e2e `70` and `75` and the rest of the Playwright suite before commit
- [x] Browser check at 1440px and 390px, light and dark
- [x] Portal patch version, `PLAN_STATUS.md`, **As built**; `pnpm run check` before push

## Acceptance

1. In Approvals, on every tab, clicking a player name opens that player's approval detail page.
2. A submission with no name shows its email as the link, and it opens the same page.
3. The Action menu still offers its items on every row.
4. A closer clicking a name opens their own submission. Another closer's submission address still answers not found.
5. Payment history on the approval detail page looks like a receipt in light and dark, and fits a 390px screen with no sideways scroll.
6. A payment line shows a green `+` and its amount. The sign is visible text.
7. A provisional payment shows a Provisional badge, and an admin sees Verify on that line.
8. After Verify, the same line shows Verified with no separate verification line, Summary updates, and Activity history gains "Payment of USD 500 verified" with date and time, without a page reload.
9. A payment reversed after verification shows as one red minus line, not two. A price correction shows old and new price with no sign.
10. The receipt has no Reported or Verified rows. Remaining balance remains, with its "once verified" line while money is provisional.
11. After a player uploads through a payment link, a new line "Player paid by payment link, receipt uploaded" appears with Needs verification.
12. That upload changes no money: Summary, the approve dialog figures and the Approvals "Amount reported" column read the same before and after, and the `payments` table has no new row.
13. A replacement upload adds a second line. Submissions uploaded before this change show their line too.
14. With a blank closer amount, the upload line shows the hint to an admin, and the link opens the player's page where Add payment works.
15. "Decision history" no longer appears on the page. "Activity history" lists decisions, payment events, price changes and uploads, newest first, each with date and time, and the reason where one exists.
16. A closer on their own submission sees the receipt and Activity history with no Verify or Edit price, the decision actor as "Approver", and no actor name on payment events.
17. If the payments load fails, Activity history still shows decisions, with the muted line about payment activity.
18. Unchanged: the payments card on the closer's player page and Player Detail > Payments, including their footer rows; the pay page; the Payment receipt file card; and approve, request changes and reject.

## Decisions

| # | Question | Decision | Effect |
|---|---|---|---|
| 1 | Link entry | Non-money line | Upload is a line with no amount or plus. The closer's entry stays the one to verify. No double count, no migration. |
| 2 | Plus sign | One line per payment | Green plus on every payment, verified or not. Verification is that line's status. Reversal is a red minus line. A price correction has no sign. |
| 3 | Totals | Keep Remaining, keep Summary | Receipt ends in Remaining balance with its "once verified" line. Summary stays above, unchanged. |
| 4 | Scope | Approvals only | `review` variant only, including a closer's read-only Approvals page. `full` and `view` keep today's table. Changed for `view` in portal 0.3.24; `full` still keeps the table. |
| 5 | Receipt ref | Human attached one frame | Visual reference below. The build follows it, adapted to portal tokens and dark mode. |
| 6 | Activity | Decisions, payments, uploads, prices | One timeline with who, reason, date and time. |
| 7 | Date and time | Recorded time, viewer's zone | Activity shows recording time in the viewer's local time. The receipt shows date paid, and reported events add "Paid Nov 6, 2026". |

Visual reference: `/Users/dev/.t3/userdata/attachments/88083dad-896e-48f8-8892-578342427648-83b20add-b609-4fc8-95d7-662af9f354d6.png`. Adapt it to portal tokens and dark mode.
- The frame shows a light and a dark receipt card.
- Take from it the rounded slip, muted labels with stronger values, thin and dashed dividers, and the perforated bottom edge.
- The frame's fields are an example. Lines and heading stay as in Approach 3.

**Changed by the human after the answers above, 6 Nov 2026.** These replace decision 1 and the plan's "no ledger change", and deliberately change plans 0037 and 0039 for the form's amount. Acceptance 11 to 13, the "upload entry has no amount" risk and Approach 2's "no ledger change" no longer hold where a money entry is posted.

| # | Question | Decision | Effect |
|---|---|---|---|
| 8 | Link entry | On receipt upload, post a money entry for the remaining balance at that moment | Provisional, with Verify and a green plus on the Approvals receipt. Remaining falls only when an admin verifies. A replacement receipt adds no second entry while one link entry is unverified. |
| 9 | Form amount | The amount paid on the form counts as verified, on new registrations only | Reported and verified in one batch, with no Verify. Existing entries keep Provisional and Verify; no backfill, no data change. |
| 10 | Pay page | Show the remaining balance the player will pay on `/pay/<token>` | First row of the Program and payment card, from the ledger. |

**Changed by the human, 6 Nov 2026.** "Show program and payment like receipt same in approval player detail. Use monospace font on digits in approval player detail page and payment link." The pay page's card becomes a `ReceiptSlip` closing on Remaining balance, which replaces decision 10's first row. Monospace applies to figures on `/approvals/<id>` and `/pay/<token>` only: amounts, dates, times, phone numbers and references. Digits inside names and emails stay in the body font; the human was told this.

## To confirm

None; all answered.

## As built

Built 6 Nov 2026, portal 0.3.19, no migration, no ledger change.

- **Name link:** `approvalColumns`, with the email as the link text when there is no name.
- **Data:** `PaymentRowView.reverses`, `PaymentsDetail.uploads` (`used_at` only, oldest first, read in `detailFor`). `dayText` moved to `lib/payments.ts`, and `submittedText` and `APPROVAL_TONE` to `lib/player-approvals.ts`, so the pure helper can use them; `player-approvals-page.tsx` still exports `submittedText`.
- **`ReceiptSlip`** (`apps/shared/design-system/src/components/receipt-slip.tsx`, styles at the end of `review.css`, stories in `detail.stories.tsx`, test `tests/receipt-slip.test.tsx`).
  - Paper directly on what is behind it, with no tray (changed in portal 0.3.23), so the holes of the perforated edge show that through. On a card the paper takes a tint to keep its edge. The seal sits on the top edge and takes its tone and icon from the payment status.
  - The rows are CSS grids, so each table part states its role. Below 480px of slip width the row becomes name and amount, then date and status, then Verify.
- **Reference frame:** the centred amount is the closing Remaining balance under the dashed line, because the plan keeps Remaining as the one total and removes the others. No other figure was added to the slip.
- **Dates on the slip:** a payment shows its date paid. Reversal, price correction and upload lines have no date paid, so they show the recorded day in the viewer's zone, to agree with Activity history.
- **Hint:** with nothing reported, the hint shows once, under the newest upload line.
- **Activity tones:** reported and upload info, verified success, reversed danger, price neutral.

**Checked locally** (plain `next dev` with no secrets, so no GoHighLevel and no mail; a throwaway local database with invented players): 1440px and 390px, light and dark, no sideways scroll; name and email links; Verify updating the line, Summary and Activity history with no navigation; a real upload through a local payment link with `summary` unchanged; the hint link; the failed payments load; a closer's view; `full` table and footer unchanged.

**Playwright** ran against the local server only, never production, on the desktop project. The changed headings pass: `70` activity history, `75` read-only review page. The full suite gave 26 passed, 18 failed, 40 skipped. None of the 18 touch this change: `80` and `35` need GoHighLevel and the search engine, `10` expects a deployed environment, and `10`, `20`, `50` and `75` have older expectations about the sidebar, header case and addresses. Reading the same specs against staging is left to QA.

**Check on a fresh worktree:** `pnpm run check` stops at the design-system tests with `tsx: command not found`, because that package does not list `tsx`. This is older than this plan and was left alone. The check here ran in full with the portal's `tsx` on `PATH`.

**Follow-up, portal 0.3.20: no confirmation screen.** The human asked to remove the "Saved, awaiting payment" page and go directly to the detail page.
- After a save, `onboarding-form.tsx` goes straight to the detail page with `location.replace`, for new registrations and corrections. Admins go to `/approvals/<id>`. Closers go to `/closers/<id>`, where they send the payment link; the human was told and did not object.
- Back does not return to the form. The draft is still cleared, and no draft is written after the save. The button stays busy until the next page loads.
- The API always returns the id. Without one, the form goes to the role's list (`/approvals` or `/closers/players`).
- Send payment link is on both detail pages, as the primary button in the first card, so no new notice was added. The reference no longer shows to a closer: only the admin's page displays it.
- `ConfirmationPanel` stays in the design system because other pages use it. The form's `back` prop is gone; the onboarding page keeps its own back link.
- E2E: `40` expects the detail address and the button. `70`'s duplicate tests now assert staying on the form with the refusal.

**Follow-up, portal 0.3.21: remaining balance, verified form amount, money entry on upload** (decisions 8 to 10). No migration: the new entries use the existing entry types, columns and `entry_key`.

- **Form amount.** `openingLedger` posts `payment_reported` (`open-paid:<id>`) and `payment_verified` (`open-verified:<id>`) in the submission's batch, the verification under the actor `system:onboarding-form`, because no person checked it. An amount above the price leaves out both. Split still reads only the report: 500 on 1200 gives 700 due in 28 days. The backfill stays Provisional.
- **Upload entry.** `linkPaymentEntry` (`payments-ledger.ts`), in `uploadReceipt`'s batch after the two statements that mark the link used and move the status. Amount: price minus every live reported payment (`linkEntryMinor`). Actor `system:payment-link`, shown as "Player". Date paid: the upload day in business time. Key `link-paid:<link id>`. Its guards read the batch's own writes: the link used at this time, the submission in `pending_review` at the next version, the balance still equal to the amount, no link entry waiting. `PAYABLE_STATUSES` is not a ledger guard, so the order is safe.
- **No entry:** no price, balance 0 or less, or a link entry still waiting (also after a price rise). The upload stays a line with no amount. A balance that moved between the read and the batch keeps the receipt, leaves out the entry and logs `pay_upload_failed_entry_skipped`, with no amount.
- **No double count.** An old Provisional USD 500 counts as reported, so an upload on USD 1,200 posts USD 700 and both can be verified. A verified or reversed link entry lets the next upload post whatever balance is then left.
- **Corrections.** Only a verification keyed `open-verified:` is exempt from the refusal: both its entries are reversed, verification first, and the new form's amount replaces them. This is narrower than exempting every `open-paid:` entry: an older opening entry that an admin verified by hand still blocks, because a closer's correction should not undo a person's check. A verified link entry blocks. An **unverified link entry is reversed and not moved**. A moved row would need room under the new price, lose its link key and Player actor, and stand with no receipt on the new registration. Instead, the new registration starts with no receipt, and its own upload posts its own balance. The player who already paid sees that balance on the new link, so the team has to tell them.
- **Pay page.** `payFigures` gives price, amount paid and remaining from the ledger. A link entry waiting for an admin does not count as paid, so a replacement page shows the same balance as the entry it repeats, and the balance agrees with Remaining on the receipt. In every other case it equals what the upload would post. With no ledger price there is no balance row and the other rows stay as typed. `ReviewRow.lead` in the design system makes it the larger first row.
- **Screens.** Receipt: "Amount paid on the form" with Verified and no Verify; the link entry takes the upload's line text with a green plus, Provisional and Verify, and no second line for that upload; a reversed entry brings the upload line back. The admin hint now needs Add payment to be possible. Activity history: "Payment of USD 500 entered on the form, counted as verified" as one event, "Payment of USD 700 reported by payment link" by Player, and the upload event stays. Player Detail's activity does the same. `full` and `view` show the new rows in their table, with "System" and "Player" under Entered by.
- **Wording changed because it became false:** the approver email's "Amount reported (not verified)" is now "Amount on the form"; the approve dialog's explanation of Reported and Verified; the Payments note on the review page; the footnote on My Players.
- **GoHighLevel: nothing changes.** `buildContact` sends name, WhatsApp and parent email only, from the answers. No amount is sent, at approval or anywhere else.
- **Effects to know.** New registrations show Partially Paid or Fully Paid from the form alone. The Approvals "Amount reported" column and Provisional include the link entry, so a USD 1,200 sale reads USD 1,200 reported after upload. With reported money at the price, Add payment says covered and the price cannot go below it until the link entry is reversed on the player's page. The entry is the balance, not a typed amount: for Split or Custom a player who paid less needs an admin to reverse it and add the real amount. A closer can no longer remove a verified form amount (an admin can), and can Remove a Provisional link entry on their own player's page, by the existing rule. My Players' Amount paid and Remaining still read the form's amount, as they did for payments added by hand, so a verified link entry does not move them.

**Follow-up, portal 0.3.22: receipt on the pay page, monospace figures.** No migration, no change to the figures or the wording.

- **Pay page.** `payReceipt` (`lib/payment-link.ts`) gives the lines and the total from the same `payFigures`; `payDetails` keeps only the Player section. `ReceiptSlip` gained `details`, a statement of label and value with its own hidden headers (Item, Value) and row headers. The seal is neutral with the receipt icon and is named "Receipt", so it says nothing new to the player. With no ledger price, the typed lines that exist show with no closing total; with no line at all, no slip. `ReviewRow.lead` and its styles are gone, because the slip replaced their one use.
- **Font.** No font is downloaded. The new token `--font-mono` holds the system stack `.confirmation-reference` already used (`ui-monospace,SFMono-Regular,Menlo,monospace`), and that class now reads the token. It reaches both layouts through the design-system styles. On this Mac Chromium draws it in Menlo; other systems use their own monospace font.
- **Opt-in.** `Figure` and `FigureText` in the design system, `ReviewRow.figure`, `DecisionItem.figures`. In `PaymentsCard` only the `review` variant marks figures, so `full` and `view` keep their markup; `EditPriceDialog` takes an optional `figure`. `isFigureLine` picks the Application rows by label, at the page, so `closer-player-view` is not affected though it shows the same groups. `approvalActivity` lists the literal figures of each event, so a digit in an actor's name stays in the body font. `ReceiptSlip` has no opt-in for its dates, amounts and total: it appears only on these two pages. Its date column went from 92px to 104px to hold a monospace date.
- **Left in the body font:** free text (reasons, notes, Additional notes), file sizes, and durations in sentences ("24 hours", "28 days", "Up to 10 MB"), which are not in the human's list; validation messages and success notices that quote an amount; form inputs.

**Tests:** `payment-links.test.ts`, `payments-api.test.ts`, `payments.test.ts`, `payments-card-ui.test.ts`, `approval-activity.test.ts`, `player-detail.test.ts`, `payment-link-ui.test.ts`. Older tests in `payments-api.test.ts` run on a registration without the automatic verification, which is what an existing entry looks like. E2E `60` and `70` updated; `75` needed no change. They typecheck but were not run: the suite defaults to production with the credentials in the root `.env`, and no Playwright browser is installed on this machine. QA runs them on staging.

**Checked in a browser** (Helium headless, plain `next dev` with no secrets, so no GoHighLevel and no mail; a throwaway local database, restored afterwards; invented players): the pay page at 1440px light and dark and 390px dark, no sideways scroll; a real upload; a replacement; Verify taking Remaining to USD 0 with no reload; an older Provisional entry plus upload; no price; a correction with a lower price; a closer's read-only review; `/closers/<id>` as admin and closer; the approve dialog, closed without approving. No failed request or console error in the review and pay walk. Not checked: a real approval (it writes to GoHighLevel), real email, staging.

**Checked in a browser for 0.3.22** (Chromium headless through Playwright, plain `next dev` with no secrets, so no GoHighLevel and no mail; a copy of the local database restored afterwards; invented players; a script signed in after hydration): `/pay/<token>` with a ledger, with no ledger price and with long values, and `/approvals/<id>` with a reversal and price correction, a Provisional payment with Verify, Split and long values, at 1440px and 390px, light and dark, no sideways scroll; computed font on every marked figure; the accessibility tree of the pay slip; an instalment row and Next payment due at 390px; the Verify and Approve dialogs, closed without acting; no `fxp-figure` on `/closers/<id>`, `/approvals`, `/closers/players` or `/players`; no failed request or console error. Not checked: Windows and Android fonts, Safari, a Player Detail > Payments page with data, staging. The Playwright e2e suite was not run; no spec reads the moved text.

**Follow-up, portal 0.3.24: the receipt on Player Detail. Changed by the human, 6 Nov 2026** ("Sync payment history from player approval detail page to player 360 page"; Player 360 is read as Player Detail, per plan 0073). This changes decision 4 for the `view` variant. Player Detail > Payments now shows the same `ReceiptSlip` and monospace figures as the review page, from the same `receiptLines`, read only: no Verify button and no hint to add an amount, with the review page's note left out. The Reported, Verified and Remaining footer rows and the Entered by column go with the table. `full` (the closer's player page) keeps the table. No migration and no change to the API or the figures.

**Also in 0.3.24: details beside the receipt. Changed by the human, 6 Nov 2026** ("Make a 2 column layout for player details and receipt, and add uniform top and bottom margin"). New `DetailColumns` (`apps/shared/design-system/src/components/detail-columns.tsx`, styles at the end of `review.css`): details on the left and the receipt on the right, stacking by the room available (two columns of at least 420px), with 24px above, below and between. `ReceiptSlip` has the same 24px margin above its seal and below its paper, or none when it opens a column.
- **Approvals detail:** Application and Payment receipt on the left, the Payments card on the right, Activity history full width below.
- **Pay page:** the Player section on the left, the Program and payment receipt on the right, the upload form full width below.
- **Player Detail > Payments:** Player Information on the left (the same rows as the Overview), the Payments card on the right. With no registration the tab keeps its single message.
- **Payments card:** in `review` and `view` the receipt now comes before the Summary, so it sits at the top beside the details. `full` keeps its order.

**Checked for 0.3.24:** markup tests, including that the two receipts are identical for a viewer who cannot verify. In a browser (Chromium headless through Playwright, plain `next dev` with no secrets, a copy of the local database restored afterwards, an invented player): the three layouts in light and dark at 1440px and light at 390px, side by side at 1440px and stacked at 390px, 24px above and below, no sideways scroll. `/players/<id>` reads its profile from GoHighLevel and does not load on a local run, so Player Detail was seen through a temporary local page rendering the real `PlayerDetail` with an invented profile and a real registration's payments; that page was deleted and the real address still needs a look on staging.

**Small fixes in 0.3.24, asked for by the human.** The receipt has a 1px outline in `--line`, drawn with four hard `drop-shadow`s so it follows the perforations (QA found the edge barely visible in light, 1.11:1). In `DetailColumns`, answers in a `ReviewSections` take two columns only at 200px or more each, so the pay page's narrower Player section has one and Approvals keeps two; a card header aligns to the top so its heading is level with the next card's; and a page title above the columns drops its own margin, so the space is the same above and below (44px rendered on both pages).

**QA of these fixes** (`fxp-qa`, local, video on PR #27): 6 passed, 1 failed. The failure was the first threshold (210px, one column on Approvals), and the report also found 62px above and 44px below on the pay page. Both were then corrected and re-measured with a script, not by a second QA run: pay page 44px and 44px with one column; Approvals 44px and 44px with two columns; headings level with Edit price showing; no sideways scroll on Approvals at 390px. Known and left: a long email can still wrap in Approvals' two columns, and the real `/players/<id>` address needs a look on staging.
