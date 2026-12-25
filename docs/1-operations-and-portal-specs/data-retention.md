# Data retention

Issue #279 (GDPR basics). This table says what personal data the portal keeps, how long, and why.

**Status: draft.** The owner (FXP) must confirm each period. A row that says "to confirm" has no period yet. The portal does not delete data for a row that says "to confirm".

The periods are in one config module: `apps/portal/src/lib/retention.ts`. When the owner confirms a period, change the value in that module and in this table together.

| What | How long | From | Why | Status |
| --- | --- | --- | --- | --- |
| On hold applications (answers, emails, receipts) | 180 days | The On hold decision | Issue #85, owner decision 12 Nov 2026. The daily sync runs `server/on-hold-purge.ts`. | Confirmed |
| Unpaid offers (registration, plan, letter) | To confirm | The offer expiry | To confirm with the owner. | To confirm |
| Paid players' profile, CV, photos and clips | To confirm | The end of the program | To confirm with the owner. | To confirm |
| Applications through a referral link (email, phone, who referred them) | To confirm | The application | Issue #795. Needed for the referral rewards, friends who never join included. To confirm with the owner. | To confirm |
| Invoices, payment ledger and amounts | To confirm | The invoice date | Tax and accounting law. The owner's accountant must confirm the period. | To confirm |
| Privacy consent records | To confirm | The end of the relationship | Proof of consent. | To confirm |
| Deletion requests and their log | To confirm | The request being handled | Proof that the request was handled. | To confirm |
| Sign-in history (IP address, device) | To confirm | The sign-in | Account security. | To confirm |

## Deletion on request

A player can ask to delete their account from Settings ("Ask to delete my account"). An admin then anonymises the player by hand from **Privacy requests**. Nothing is deleted automatically.

"Anonymise player" removes:

- Names, emails, phone numbers and registration answers.
- CV answers, guardian details, sign-in history, sessions and the password (the login stops working).
- The email and phone on their applications through a referral link. The code, the referrer and the time stay for the rewards.
- Files in R2: receipts, the Acceptance Letter, CV files, CV photos and video files.

"Anonymise player" keeps:

- Payment amounts (`plan_payments`, `payments`), invoices (`plan_invoices`, `invoice_details` and the invoice PDFs) and payment proofs.
- Every date, and the account row under the name "Deleted player" (disabled).

GHL is not changed. Staff must update or delete the GHL contact by hand.
