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
| Referral rewards, what was paid or used of them, and paid upgrades | To confirm | The reward being paid out, used or expired | Issue #796. Proof of what was owed and paid. No name, email or phone. To confirm with the owner's accountant. | To confirm |
| Invoices, payment ledger and amounts | To confirm | The invoice date | Tax and accounting law. The owner's accountant must confirm the period. | To confirm |
| Privacy consent records (`privacy_consents`, `account_consents`) | To confirm | The end of the relationship | Proof of consent. The set-password tick (issue #791) is in `account_consents`: the player, who ticked, player or guardian, the policy version and the time. | To confirm |
| Deletion requests and their log | To confirm | The request being handled | Proof that the request was handled. | To confirm |
| Sign-in history (IP address, device) | To confirm | The sign-in | Account security. | To confirm |

## Deletion on request

A player can ask to delete their account from Settings ("Ask to delete my account"). An admin then anonymises the player by hand from **Privacy requests**. Nothing is deleted automatically.

"Anonymise player" removes:

- Names, emails, phone numbers and registration answers.
- The next window settings (placed, and the player's own price), and their values in the activity log. The log rows stay.
- CV answers, guardian details, sign-in history, sessions and the password (the login stops working).
- The reason an admin typed when they removed a referral reward of this player or of a friend's plan of this player.
- The email and phone on their applications through a referral link: the applications of their own GHL contacts and of the lead the closer picked for them. The code, the referrer and the time stay for the rewards.
- Files in R2: receipts, the Acceptance Letter, CV files, CV photos and video files.

"Anonymise player" keeps:

- Payment amounts (`plan_payments`, `payments`), invoices (`plan_invoices`, `invoice_details` and the invoice PDFs) and payment proofs.
- The privacy consent records.
- Referral rewards (`referral_rewards`), what was paid or used of them (`referral_settlements`) and paid upgrades (`membership_upgrade_payments`). They hold ids, amounts and dates only.
- Every date, and the account row under the name "Deleted player" (disabled).

GHL is not changed. Staff must update or delete the GHL contact by hand.

## A friend with no portal account (issue #795)

A friend who applied through a referral link and never got an account can also ask for a copy or an erasure. Their email, phone and GHL contact ID are in `referral_applications`. There is no page for this yet (#797 builds the admin page), so the developer who has Cloudflare access runs the statements below. How long the portal keeps these rows without a request is the owner's open decision (the table above).

1. An admin checks that the request comes from the person: a reply to the email address, or a call to the phone, of the application.
2. The developer finds the applications with the first statement below.
3. For an erasure, an admin looks at every row of the same `ghl_contact_id`. Families can share one GHL contact. The admin also opens the contact in GHL and looks at its form submissions, because an application without a referral code is not in the portal. The admin deletes the contact in GHL only when **every** row and **every** submission on it is the requester's. If one is another person's, the admin keeps the contact and removes only the requester's own details from it.
4. The developer runs the copy or the erase statement for each `id` of the requester.

How to run a statement, from `apps/portal`: save it in a new file `applicant.sql`, then run the line below. The file keeps the shell from changing characters such as `$` in an email. Delete the file at the end.

`pnpm exec wrangler d1 execute portal-db-production --remote --command "$(cat applicant.sql)"`

Do not use `--file`: with `--remote` it prints no rows. In the file, replace `<EMAIL>` with the email, and `<PHONE>` with the digits of the phone, country code first (`+44 (0)7700 900123` is `447700900123`). If the person gave only one of them, put `none` for the other. Double each `'` in an email.

Find (read only). It lists the rows with this email or phone, and every other row on the same GHL contacts. It also finds a phone that was typed without its country: two numbers match when one ends with the other and the shorter has at least 8 digits. So check that a row found only by its phone is this person's.

```sql
SELECT id, ghl_contact_id, email, phone, applied_at FROM referral_applications WHERE ghl_contact_id IN (SELECT ghl_contact_id FROM referral_applications WHERE email = lower(trim('<EMAIL>')) OR phone = '<PHONE>'
  OR (min(length(phone), length('<PHONE>')) >= 8 AND (substr(phone, -length('<PHONE>')) = '<PHONE>' OR substr('<PHONE>', -length(phone)) = phone))) ORDER BY ghl_contact_id, applied_at;
```

Copy (read only), once for each `id`. Send the person the result. It does not name the player who referred them, and the answer must not either.

```sql
SELECT email, phone, ghl_contact_id, applied_at FROM referral_applications WHERE id = '<ID>';
```

Erase, once for each `id`. The submission ID, the code, the referrer and the time stay, so the rewards still work and a notice that is sent again cannot record the person again. Then run the first statement again: it must list no row of this person. Rows of other people, such as a brother or sister with the same phone, stay. If the GHL contact was kept, run the first statement again after 30 days, because a late notice can still record an application of this person until then. Erase what it finds.

```sql
UPDATE referral_applications SET email = NULL, phone = NULL, ghl_contact_id = 'erased-' || id WHERE id = '<ID>';
```

Cloudflare D1 Time Travel can still restore the erased values for up to 30 days.
