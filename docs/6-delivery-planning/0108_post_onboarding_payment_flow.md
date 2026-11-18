# Plan: Post-onboarding payment flow (Jaden flow and Player Payment Plan)

Status: proposed (18 Nov 2026). Not built.

Issue #145. Sources: Jaden's post-onboarding flow message and the Player Payment Plan PDF (v1.0, 17 Nov 2026). The issue body below passed council review (Opus Medium 9/10, Sol High 9/10, 18 Nov 2026). The same flow section is on the Lark page "1 - Onboarding". Each delivery plan below gets its own technical spec before the build.

## Summary
This issue builds the new onboarding flow from Jaden. The full flow is in the section "New Onboarding Flow from Jaden". It follows Jaden's flow message and the Player Payment Plan PDF (version 1.0, 17 Nov 2026). Where the PDF covers a point, the PDF rule applies.

In summary:
1. The closer fills in a setup form on the call.
2. The portal generates the Acceptance Letter, creates the player account and sends the set-password link.
3. The player accepts the terms and sees only "Complete your payment".
4. Bank transfer is the default. Card is hidden behind a request. The admin reviews each card request.
5. The player uploads the proof. The status changes to "Proof uploaded" ("Payment sent, we're verifying"). Steps 1 to 5 unlock.
6. The Head of Ops or Lore ticks "Funds received". The player gets "You're in" and the Welcome Pack. Work starts.

## Current state
- D1 statuses: `awaiting_payment`, `pending_review`, `approved`, `changes_requested`, `rejected` (`apps/portal/migrations/0019`).
- `/pay/[token]`:
  - The link lasts 24h and is sent by hand (`src/server/payment-links.ts`, `pay-view.tsx`).
  - The page shows the program and the money from the ledger. It has no bank details, reference or expiry.
- A proof upload moves the submission to `pending_review` (an `approved` record stays `approved`). It adds a Provisional `payment_reported` ledger entry when an amount is still unpaid.
- Approval requires the "payment verified" tick (plan 0039). The account, the Welcome PDF and the activation email only go out on approval (`player-invite.ts`, `welcome-pdf.ts`).
- Progress steps are Player details / Payment link / Receipt / Approval (`src/lib/onboarding-progress.ts`). Player Steps 1 to 5 do not exist.
- A paid-in-full registration skips the payment link and starts at `pending_review` (`src/server/onboarding.ts`). The UI shows the stored `rejected` status as "On hold" (`src/lib/player-approvals.ts`).
- In-app notifications and Resend email exist. Nothing sends WhatsApp messages, and the portal has no cron (`wrangler.jsonc`). The `ghl-contact-sync` worker calls the daily contact sync (`/api/players/sync/cron`).

## Current onboarding flow (from Lark [1 - Onboarding](https://njpyo4dzugy8.jp.larksuite.com/wiki/UzA7wabOliODv7kEeALj5ExWpTg))
How a player gets from the onboarding form to the portal. Checked against the portal code on 6 Nov 2026.

### Steps
1. Admin or closer fills the form at /onboarding. Status: Awaiting payment.
2. Admin, or the closer who submitted it, emails the one-time payment link.
3. Player opens /pay/token and uploads the receipt, with no sign-in. Status: Pending approval.
4. Player Approver (an admin) verifies the payment and decides: Approved, Changes requested or Rejected.
5. On approval, the portal updates or creates the GHL contact, creates the player account, and emails the activation link and Welcome PDF.
6. Player opens /accept-invite and sets their own password.
7. Player logs in at /login and reaches /player.

### Rules
- One open registration per player email. A rejected or sent-back one does not block a new one.
- Payment and activation links are single use and last 24 hours. Sending a new one cancels the old one.
- Changes requested: the submitter corrects the form, which saves a new submission at Awaiting payment. The old link stops working, so the player needs a new link and uploads the receipt again.
- Rejected ends that submission.
- No password is created or emailed.
- If the invite email fails, the approval still stands. Resend it from Users.

### Where data goes
- D1: answers, status, decisions and payment entries, from step 1.
- R2 (private): receipts and Welcome PDFs.
- GHL: player contact and tags, only on approval.
- Resend: payment link and invite emails.

## Scope
**In:**
- Closer setup form with the PDF fields, the standard price calculation and the admin approval of a non-default split.
- Acceptance Letter generation, account creation and the set-password link at setup.
- Terms acceptance before the payment screen, with the timestamp and the terms version.
- Proposed routes (To confirm item 20): setup at `/onboarding`, terms and payment screen at `/player/payment`, admin review at `/approvals/[id]`.
- Payment screen: expiry, price with the saving line, bank details per currency, reference, proof upload and the "Can't pay by bank transfer?" button.
- Statuses Awaiting payment, Proof uploaded, Card requested, Card link sent and Funds received.
- Steps 1 to 5, usable from Proof uploaded.
- Card request form and the admin approval queue (approve, decline, contact first).
- Payment record (method, amount, date, Shopify order number) and the "Funds received" tick.
- Flag to the admin when a proof is not checked in 24 hours (for each payment).
- Flag to the admin when funds are not received 3 days after the proof (for each payment).
- Flag to the admin when the admin does not act on a card request in 12 hours.
- Flag to the closer: no payment near the expiry date.
- Reminders to the payer before expiry and for the second split payment. The overdue flag at 4 days.
- "You're in" email and WhatsApp. Welcome Pack at Funds received. CV and video work queued.
- Evidence log, exportable per player, with the existing player CV and video approval events. Club presentation events are added when a follow-up issue builds them (To confirm item 10).
- Monthly report.
- The wording rule in all new text.

**Out (PDF "Not in this build" and follow-ups):**
- Card checkout inside the portal.
- PayPal or a Wise integration.
- Automatic Shopify draft orders through the API.
- The go-live transition after the player approves the CV and the video (a follow-up issue). The approvals exist today.
- Club presentations and the Apply button. This issue stores only the overdue flag that they will read.
- Automatic bank reconciliation (proposal, To confirm item 21).

## New Onboarding Flow from Jaden

Sources: Jaden's flow message, and the Player Payment Plan PDF (owner Jaden Gasking, version 1.0, 17 Nov 2026). Where the PDF covers a point, the PDF rule applies. Proposals resolve differences between the sources or define behavior that the sources leave open. They are in "To confirm with Jaden". The portal does not have this flow yet.

Terms in this section:
- **Steps 1 to 5** are the five player tasks in the portal: welcome video, confirm details, tick the rules, CV information and footage. They are not the numbered flow steps below.
- **Admin** means the ops reviewer. The PDF calls this role "ops". Only the Head of Ops or Lore tick "Funds received" (PDF). (Proposal, To confirm item 23: these two people also do the proof checks, the card reviews and the evidence exports.)
- **Payer** means the person who pays (the player or a parent). The closer enters the payer on the setup form. Payment reminders go to the payer (PDF).

### Before step 1: closer setup on the call

The closer fills in the setup form on the call. The form has these fields (PDF):
- **Package:** One Window or Two Window.
- **Window(s):** as agreed on the call.
- **Payment option:** pay in full, or split.
- **Bank transfer price:** for this player, as agreed on the call. The closer enters it. The portal shows this price everywhere. The portal uses the values of each player, not a fixed price list (PDF).
- **Standard price:** the portal calculates it as the bank transfer price ÷ 0.95, rounded to the nearest €10. The closer sees it but cannot change it. Example: €2,500 gives €2,630.
- **Saving:** the standard price minus the bank transfer price, as a euro amount. Example: €130.
- **Split amounts and date:** the first amount, the second amount and the second due date. The default due date is 28 days after the first funds are received. A due date or amounts that are not the default need admin approval before the letter sends. (Proposal, To confirm item 14: the two amounts add up to the bank transfer price. The 28-day text applies to the default due date until the admin records the first payment.)
- **Offer expiry date:** as agreed with the player on the call.
- **Payer:** name, email and WhatsApp number.

When the closer submits the form, the portal does these 3 things (PDF):
1. It generates the Acceptance Letter. (Proposal, To confirm item 24: the portal sends the letter by email.)
2. It creates the player's portal account.
3. It sends the set-password link by email and by WhatsApp (channel per To confirm item 11). For a non-default split, the portal does these 3 things only after the admin approval (To confirm item 4).

The player sets a password. Then the player accepts the Program Terms and the refund policy. The payment screen opens only after this acceptance. The portal logs the timestamp and the terms version (PDF).

### Wording rule (PDF)

The rule applies to the letter, the portal, the terms and the closer script.
- Never say that card costs "extra" or "5% more".
- The standard price is the card price. The bank transfer price is a saving on the standard price.
- The letter, the default payment screen and the ordinary closer script do not mention card.
- Exceptions: the "Can't pay by bank transfer?" button, the card request screens and the closer line when the player asks about card.
- Wise is another way for a player to send a bank transfer to the FXP bank details (PDF).
- The amounts in the approved copy are the PDF example. The portal puts in the amounts and the due date of each player.

Approved copy (PDF, verbatim):
- **Acceptance Letter, pay in full:** "Your price: €2,500 by bank transfer. You save €130 on the standard price of €2,630."
- **Acceptance Letter, split payment:** "Split payment by bank transfer: €1,600 now, €1,000 by [date]. You save €130 on the standard price of €2,630."
- **Closer line (only if the player asks about card):** "Card is possible, but it's the standard price and has to be paid in full. Tap 'Can't pay by bank transfer?' on your payment screen and we'll sort it."
- **Program Terms, payment clause:** "Prices are shown as bank transfer prices, which include a saving on the standard price. Card payments are available on request, charged at the standard price and paid in full. Split payments are available by bank transfer only."

### Flow steps

1. **The player lands on "Complete your payment".** This is the only screen that the player can use. Status: Awaiting payment. The screen shows (PDF):
   - The offer expiry date, at the top.
   - The package and the bank transfer price, with the saving line. These come from the Acceptance Letter. (Proposal, To confirm item 14: for a split, the screen also shows the first amount, the second amount and the second due date.)
   - The FXP bank details. Local account details in the player's currency show when they are available, in this order: EUR, USD, GBP, AUD, CAD. (Proposal, To confirm item 17: the amount to transfer and its currency.)
   - The unique payment reference for this player, in the format FXP-[player ID] (ID per To confirm item 3). The team uses it to match the transfer immediately.
   - An "Upload proof of payment" button.
   - A small secondary button below it: "Can't pay by bank transfer?". This button starts the card request flow (see "Card request flow"). (Proposal, To confirm item 7: the button shows only in Awaiting payment, before the first payment.)
2. **The player pays and uploads the proof.** For a split, the player pays the first amount. The best case is on the call: "Do the transfer now, upload the screenshot, and you're in."
3. **The status changes to "Proof uploaded".** The player sees the text "Payment sent, we're verifying". This status unlocks Steps 1 to 5. The player starts to invest time immediately. This removes the doubt that can come after a payment. The team does not start CV and video production yet.
4. **The admin gets an alert to check the funds.**
   - Alert: the alert does not wait for Steps 1 to 5.
   - Bank check: the admin checks the bank account and finds the payment reference. The admin ticks "Funds received" only after the bank shows the funds. For a split, this is the first amount (To confirm item 9). The target is a check within 24 hours.
   - Timed flags: the portal flags the admin if the proof is not checked within 24 hours. The portal flags the admin if the funds are not received 3 days after the proof upload. For a split, these two flags apply to each payment separately.
   - Jaden's step 4 includes the tick. Step 5 starts after it.
5. **The admin ticks "Funds received". The player is in.**
   - The player gets a WhatsApp message and an email: "You're in".
   - The player gets the Welcome Pack. A payer who is a different person gets a copy (To confirm item 2).
   - Work starts. Each work item starts when its inputs are available after Funds received. This includes card players and players who send items later (To confirm item 18). The team builds the CV from the information that the player already sent. The editor gets the footage that the player already uploaded, after an admin assigns the video on the "Videos" board (To confirm item 18). If the player did Steps 1 to 5 during the check, the team has what it needs on day one.
6. **The player approves the CV and the video.** The portal has these approvals today (plans 0075 and 0076). Then the profile goes live. A follow-up issue builds the go-live transition.

Statuses (PDF):

| Status | What the player can do | Trigger |
|---|---|---|
| Awaiting payment | Payment screen only | The closer setup creates the account |
| Proof uploaded (player text: "Payment sent, we're verifying") | Steps 1 to 5 | The player uploads the bank transfer proof. The admin gets an alert |
| Card requested, then Card link sent | Payment screen only | The card request flow |
| Funds received | Full onboarding. The team starts work. The welcome message sends | The admin ticks it after a check of the bank or Shopify |

A card player unlocks Steps 1 to 5 only at Funds received (PDF status table). Live comes after step 6 (To confirm item 19).

### If the player never uploads the proof

- The payer gets reminders until the offer expiry date (times per To confirm item 5).
- As the expiry date approaches with no payment (To confirm item 5), the portal flags the closer. It does not flag the admin. The deal is still a sale, so it stays with the closer.

### Card request flow

Card is hidden. Card is pay in full only, at the standard price. The steps are (PDF):

1. The player taps "Can't pay by bank transfer?". A short form opens.
2. **Reason (dropdown):** "My bank doesn't allow international transfers", "Transfer fees are too high", "I'd prefer to pay by card" or "Other" (with a text box).
3. **Card terms shown:** "Card payment is available at the standard price of €[standard price], paid in full. Split payments are bank transfer only." For a split, the form adds: "Requesting card switches you to pay in full." The switch to pay in full occurs at the request (PDF).
4. **Two checkboxes. The player must tick both:**
   - "I agree to the FXP Program Terms and refund policy, including that card payment is at the standard price of €[standard price], paid in full, and I'll contact FXP first about any payment issue."
   - "I am the cardholder, or I have the cardholder's permission to make this payment."
5. **"Request card payment" button.** The request goes to the admin approval queue. The player sees "Card requested".
6. **The admin reviews the request within 12 hours.** The admin selects one action:
   - **Approve:** the admin creates a Shopify draft order by hand at the standard price. The admin sends the invoice link. The player sees "Card link sent".
   - **Decline:** the player gets a message with the reason. (Proposal, To confirm item 7: the status goes back to Awaiting payment.)
   - **Contact first:** for example, if the reason is fees, the admin tells the player about Wise for a low-cost bank transfer. (Proposal, To confirm item 7: this action meets the 12-hour target.)
7. **The player pays through Shopify.** The admin checks Shopify for a confirmed payment. Then the admin records the payment in the portal (method, amount, date and Shopify order number) and ticks "Funds received".

The Shopify line item reads: "FXP [package] Program, standard price, paid in full". The card statement descriptor must show FUTXPERFORM. The admin sets and checks these in Shopify. The portal does not control them.

The portal flags the admin if the admin does not act on a card request within 12 hours.

### Split payments

- Split payments are bank transfer only. The amounts and the second due date come from the closer setup.
- The second payment uses the same upload and check flow as the first payment. This includes the 24-hour proof check flag and the 3-day funds flag. The player keeps access while the admin checks the second proof (To confirm item 9).
- The payer gets reminders 7 days before the due date, 2 days before and on the due date.
- At 4 days overdue, the portal pauses the player from new club presentations and from the Apply button. Existing conversations continue (PDF). For this build, see To confirm item 10 (flag only).

### Evidence log (PDF)

The portal keeps timestamps per player for:
- Terms accepted and the terms version.
- Payment method.
- Card requests, with the reason and both ticks.
- Admin decisions.
- Proof uploads.
- Funds received.
- Every club presentation (deferred, see To confirm item 10).
- CV and video approvals (the portal has these today).
- All messages for the player, including messages to and from a separate payer (scope per To confirm item 11).

An admin can export the log per player, for use in a dispute.

### Monthly report (PDF)

The report shows:
- Card requests by reason and by country.
- Card requests approved against declined.
- The share of players who pay by bank transfer.

If one country often has the reason "My bank doesn't allow international transfers", FXP adds local account details for that currency.

### Not in this build (PDF)

- Card checkout inside the portal.
- PayPal or a Wise integration.
- Automatic Shopify draft orders through the API (a later phase, if card requests become common).

### To confirm with Jaden

These proposals resolve differences between the sources or define behavior that the sources leave open. Each item is a proposal from the development team.

1. **Status name.** Jaden's flow names the status "Payment sent, we're verifying". The PDF names it "Proof uploaded". Proposal: store "Proof uploaded" and show "Payment sent, we're verifying" to the player.
2. **Welcome Pack recipient.** Jaden's flow says "the player/parent gets the Welcome Pack". The PDF sends reminders to the payer. Proposal: send the Welcome Pack to the player. Send a copy to the payer when the payer is a different person.
3. **Player ID in the reference.** The PDF format is FXP-[player ID]. The portal uses long random IDs (UUID). Proposal: the player ID is a unique 6-character public code, for example FXP-7K2Q9M. The same reference applies to both split payments.
4. **Who approves a non-default split.** Proposal: the Head of Ops or Lore. The portal generates the letter, creates the account and sends the set-password link only after this approval.
5. **Reminder times before expiry.** Proposal: reminders to the payer 1 day and 3 days after the set-password link, and 24 hours before the offer expiry date. The closer flag shows 24 hours before the expiry date. The reminders and the closer flag stay active in Awaiting payment, Card requested and Card link sent. They stop at a proof upload or at Funds received.
6. **Expired offer.** Proposal: the offer expires at the end of the expiry date. Then the payment screen shows "Offer expired". It accepts no proof upload and no new card request for the unpaid offer. The closer can set a new expiry date. The portal does not reject the player automatically. The same rule applies in Card requested and Card link sent. At expiry, the admin cancels an unpaid Shopify invoice. Then the portal removes the link to that invoice. The expiry rules apply only to the unpaid offer. The second split payment stays payable after the offer expiry date.
7. **Split after a declined card request or Contact first.** The PDF switches a split player to pay in full at the request. Question: what happens to the split after a decline, or after Contact first ends in a return to bank transfer? Proposal: the split comes back, with its amounts and due date. Related proposals:
   - The card request stops the split reminders. (The PDF specifies only the switch to pay in full.)
   - After a decline, the status goes back to Awaiting payment and the bank transfer screen shows again.
   - After Contact first, the status stays Card requested until the admin approves, declines or returns the player to bank transfer. A return sets Awaiting payment, as a decline does. Contact first meets the 12-hour target.
   - Before approval, the admin checks the bank for a transfer with the player's reference. If a transfer is in progress, the admin returns the player to bank transfer.
   - The player can request card only in Awaiting payment, before the first payment. After the first split payment, the button does not show.
   - In Card requested and Card link sent, the proof upload is not available. It shows again when the status goes back to Awaiting payment.
   - In Card link sent, the admin can return the player to bank transfer only after the admin cancels the unpaid Shopify invoice.
   - The split comes back only after a decline or a return to bank transfer.
8. **Proof that is fake or short.** Proposal: the admin can reject a proof with a reason. For a first-payment proof, the status goes back to Awaiting payment, and Steps 1 to 5 lock again. A rejected second-payment proof leaves the player at Funds received with access (item 9). The portal keeps what the player already sent. For a short transfer, the portal blocks the "Funds received" tick. The admin records the amount received. The payer sees the amount still due.
9. **Funds received with a split.** Proposal: the admin ticks "Funds received" when the first amount arrives. The second payment does not change the status. The 24-hour and 3-day checks for the second payment stay active after the first tick. The player uploads the second proof from the payment screen. The admin checks it and records it as received. The player keeps access during this check.
10. **Overdue pause.** The portal has no club presentations and no Apply button yet. Proposal: store a "payment overdue" flag at 4 days overdue. Each feature reads the flag when it is built. The flag clears when the admin records the second payment. The portal has player CV and video approvals today, so the evidence export includes these events in this build. The evidence log adds the club presentation events when a follow-up issue builds club presentations.
11. **WhatsApp channel and message log.** Nothing in the portal sends WhatsApp today. Proposal: the portal updates the GoHighLevel (GHL) contact. A GHL workflow sends the set-password link, the reminders and "You're in". Proposal for the evidence export:
   - It captures every email that the portal sends to the player or the payer, with the content.
   - It captures every WhatsApp message that the portal asks GHL to send, with the template and the time of the request.
   - It captures every portal message between the admin and the player or the payer, for example a decline reason.
   - It captures the Shopify invoice that the admin sends by hand, with the time that the admin records in the portal.
   - Proposed exclusions: replies in WhatsApp or email that do not go through the portal, messages that the closer sends outside the portal, and call conversations.
12. **Bank details.** Proposal: the admin stores the bank details per currency in the portal settings. Jaden supplies the real account details.
13. **Players already in the old flow.** Proposal: a setting switches new records to the new flow after all 3 plans ship. Open registrations from before the switch finish through the old approval path. Only new registrations use this flow.
14. **Split amounts and due date.** The PDF example is €1,600 plus €1,000 (€2,600) for a €2,500 bank transfer price. Proposal: the two amounts add up to the bank transfer price. The default is 50/50. Display of the second due date:
   - Condition: the default due date (also when custom amounts need approval), until the admin records the first payment.
   - Text in the letter and on the payment screen: "€[second amount] due 28 days after we receive your first payment".
   - After that record, the payment screen shows the date that is 28 days after the bank received the first funds.
   - For an approved non-default date, the letter and the screen show that date immediately.
15. **Proof checked.** The 24-hour flag needs a "checked" point before the funds arrive. Proposal: the admin opens the proof and selects "Proof checked". "Funds received" (or the record of the second payment) also counts as checked. Each payment of a split has its own check.
16. **Alerts.** Proposal: the admin gets an in-app alert and an email within 1 minute of a proof upload or a card request.
17. **Report country, currency and amount.** Proposal: the closer selects the player's country on the setup form. The portal sets the settlement currency from the country, for the local account details. The monthly report uses this country. Proposals for the amount:
   - The euro price is the binding amount.
   - When local account details show, the screen shows the amount to transfer in that currency. The portal converts the euro amount at a rate that the admin sets in the portal settings. The portal rounds the result up to the next whole unit.
   - The portal fixes the rate when it first shows the payment instructions. The admin checks the transfer against this quoted amount.
   - When no local account is available for the player's currency, the EUR bank details show. The player transfers the euro amount.
18. **Board routing.** Proposal: at Funds received, the CV information moves to the "CV Review" board. The footage moves to the "Videos" board. Neither board shows player material before Funds received. Items that the player sends after Funds received appear on these boards when the player sends them. Today an admin assigns each video to an editor on the "Videos" board, and the editor then sees the footage. The new flow uses this existing assignment step after Funds received.
19. **Live status.** Proposal: in this build, a new-flow record stays at Funds received. The go-live follow-up issue maps the stored status `approved` to Live. Live comes after step 6.
20. **Browser routes.** Proposal: setup at `/onboarding`, terms and payment screen at `/player/payment` (also for the second split payment), and the admin review (proof check, card requests, Funds received) at `/approvals/[id]`.
21. **Bank reconciliation.** Proposal: automatic bank reconciliation is out of scope. The admin checks the bank by hand.
22. **Invalid proof file.** Proposal: the portal refuses an invalid file with a message, and the status does not change.
23. **Access control.** Proposal: a dedicated permission lets only the Head of Ops or Lore tick Funds received (PDF rule). Proposal: the same two people also own the proof checks, the card reviews and the evidence exports. For new-flow records, the old decision route refuses every decision.
24. **Acceptance Letter delivery.** The PDF gives the channels only for the set-password link (email and WhatsApp). Proposal: the portal emails the letter as a PDF to the player, with a copy to a separate payer. Plan 1 builds the email. Plan 3 adds a WhatsApp copy through GHL.
25. **Bank transfer record.** The PDF lists the amount, the date and the Shopify order number only for card. Proposal: for bank transfer, the "Funds received" tick also stores the amount received and the date.
26. **No duplicate sends.** Proposal: when the scheduled jobs run twice in a row, the portal sends no duplicate reminder and no duplicate flag. The plan files give the guard.

### Sequence diagram

The numbers match the flow steps above. Card steps use the labels "Card 1" to "Card 7" from "Card request flow". "Admin" is the ops reviewer. Only the Head of Ops or Lore tick Funds received.

```mermaid
sequenceDiagram
    actor C as Closer
    participant P as Portal
    actor G as Player/Guardian
    participant B as Bank
    actor A as Admin

    Note over A: Admin means the ops reviewer. Only the Head of Ops or Lore tick Funds received
    C->>P: Setup form on the call (package, bank transfer price, option, expiry, payer)
    Note over C,P: Non-default split: admin approval first (To confirm item 4)
    P->>P: Generate the Acceptance Letter and create the account
    P->>G: Acceptance Letter by email (To confirm item 24)
    P->>G: Set-password link (email and WhatsApp)
    G->>P: Set password, accept Program Terms and refund policy
    P->>G: 1. Complete your payment (price and saving, expiry, bank details, reference)
    alt Bank transfer
        opt No proof yet
            P->>G: Reminders to the payer until the offer expiry date (To confirm item 5)
            P->>C: Flag the closer (not the admin) when the unpaid offer reaches the threshold (To confirm item 5)
        end
        G->>B: 2. Transfer the bank transfer price, or the first amount for a split (best case on the call)
        G->>P: 2. Upload proof of payment
        P->>G: 3. Proof uploaded. Text: Payment sent, we're verifying. Steps 1 to 5 unlock
        par Player tasks
            G->>P: 3. Welcome video, details, rules, CV info, footage
        and Admin checks (does not wait for Steps 1 to 5)
            P->>A: 4. Alert: check the funds
            A->>B: 4. Check the bank and find the payment reference
            Note over P,A: 4. Flags to the admin: proof not checked in 24 hours, funds not received 3 days after proof (each split payment)
            A->>P: 4. Tick Funds received after the bank shows the funds (first amount for a split)
            P->>G: 5. You're in (WhatsApp and email) and Welcome Pack (copy to a separate payer)
            P->>A: 5. Work starts on each item when its inputs are available
        end
    else Card request (Can't pay by bank transfer?)
        G->>P: Card 1 to 5 (Awaiting payment only). Reason, card terms, two ticks, Request card payment (a split switches to pay in full)
        P->>A: Card 5. Alert: Card requested (approval queue). Steps 1 to 5 stay locked
        Note over P,A: Flag to the admin: no action on the card request in 12 hours
        Note over P,G: Reminders to the payer and the closer flag continue until expiry or Funds received (To confirm item 5)
        alt Approve
            A->>G: Card 6. Create and send the Shopify invoice link at the standard price
            A->>P: Card 6. Approve
            P->>G: Card 6. Card link sent
            alt Payment before expiry
                Note over G: Card 7. Pay in full through Shopify
                A->>A: Card 7. Check Shopify for a confirmed payment
                A->>P: Card 7. Record method, amount, date, order number and tick Funds received
                P->>G: 5. You're in (WhatsApp and email) and Welcome Pack (copy to a separate payer). Steps 1 to 5 unlock
                P->>A: 5. Work starts on each item when its inputs are available
            else Unpaid at expiry
                A->>A: Cancel the unpaid Shopify invoice in Shopify (To confirm item 6)
                A->>P: Record the cancelled invoice
                P->>G: Offer expired. The portal removes the invoice link
            end
        else Decline
            A->>G: Card 6. Decline with reason
            A->>P: Card 6. Decline. Status goes back to Awaiting payment. The split comes back (To confirm item 7)
        else Contact first
            A->>G: Card 6. Contact first, for example about Wise
            Note over P,A: Status stays Card requested until the admin approves, declines or returns the player to bank transfer (To confirm item 7)
            opt Return to bank transfer
                A->>P: Return to Awaiting payment. The split comes back (To confirm item 7)
            end
        end
    else No proof before expiry
        P->>G: Reminders to the payer until the offer expiry date
        P->>C: Flag the closer (not the admin) when the unpaid offer reaches the threshold (To confirm item 5). The deal stays with the closer
    end
    opt After Funds received
        G->>P: 6. Approve CV and video (exists today)
        P->>G: 6. Profile goes live (follow-up issue)
    end
```

## Approach
The plan files cover the schema, the migration and the cron mechanics. This issue gives only the shape.
- **Data:** a migration adds:
  - the PDF statuses
  - the setup fields, with the country and the settlement currency (To confirm item 17)
  - the payment reference
  - the terms acceptance
  - card requests
  - flag and reminder timestamps
  - a flow version (old or new)
  - the evidence log
  - the bank details per currency
- **Pricing:** one pure function calculates the standard price and the saving. The server always recalculates it. The form shows it read-only.
- **Access:** only the Head of Ops or Lore can tick Funds received (PDF). Proposal (To confirm item 23): the same two people own the proof checks, the card reviews and the evidence exports. A dedicated permission gives these rights. The old decision route refuses every decision for new-flow records. Legacy payment and schedule permissions keep working.
- **Components:** reuse PayView, ReceiptSlip, ProgressSteps, Card and Icon (Phosphor). Add a bank-details block and a price-with-saving block to the design system.
- **Notifications:** in-app and email alerts to the admin (To confirm item 16). WhatsApp through a GHL workflow (To confirm item 11). Resend for email.
- **Scheduled jobs:** reminders, flags and the overdue flag run on a schedule, with no duplicate sends (To confirm item 26).
- **Delivery:** 3 plans, in this order:
  1. Plan 1 builds the setup form, pricing, the letter, the account and the set-password link. It also builds terms acceptance, the payment screen, the reference and the statuses. It also builds the proof upload, the admin alert, Funds received, the Welcome Pack delivery and the evidence log. It sends the Acceptance Letter by email (To confirm item 24).
  2. Plan 2 builds the card request flow and Steps 1 to 5. Proposal (To confirm item 18): at Funds received, it moves the CV information that the player already sent to the "CV Review" board. It moves the footage that the player already sent to the "Videos" board. Material that the player sends later goes to these boards when the player sends it. An admin then assigns each video to an editor with the existing assignment step.
  3. Plan 3 builds the scheduled jobs (reminders, flags, overdue flag), the second split payment check and the monthly report. It also builds WhatsApp. This includes the WhatsApp copy of the Acceptance Letter (To confirm item 24).

  Plan verification (not browser checks):
  - The server recalculates the standard price and ignores a sent standard price.
  - Bank details, payment references and file names never appear in application logs.
  - Direct route enforcement: a direct visit to a page that the status does not allow goes to the terms page or the payment screen.
  - The old decision route refuses every decision for a new-flow record (To confirm item 23).

  Proposal (To confirm item 13): new records keep the old flow until all 3 plans ship. Then a setting switches new records to the new flow.

## Risks
- **Existing `approved` records:** today `approved` means onboarding approval. In this build, a new-flow record stays at Funds received. The go-live follow-up issue maps `approved` to Live for new-flow records (To confirm item 19). The migration keeps existing records as `approved` with the old flow version.
- **Existing status checks:** the duplicate check (`src/server/onboarding.ts`) and the closer tabs and balance (`src/server/closers.ts`) must include the new statuses for new-flow records. Legacy payment and schedule permissions (`src/lib/payments.ts`) must keep working.
- **Fake proof:** a player with a fake proof can use Steps 1 to 5 before the admin checks the bank. To confirm items 8 and 15 give the proposed reject and check actions.
- **Account before payment:** every setup creates an account, also for players who never pay. In Awaiting payment, Card requested and Card link sent, the player sees only the payment screen.
- **Wording:** new text must not say that card costs "extra" or "5% more". Review every new string against the wording rule.
- **Duplicate scheduled sends:** the plan files define the guard.
- **Bank details:** never write them to logs.
- **Mail guard:** outside production, the portal emails only the allowed test recipients in `src/lib/mail-guard.ts`. QA uses these addresses.
- **Migration:** back up D1 first. Open old-flow payment links must still work after the migration.

## Acceptance criteria
Reminder counts and access controls are checked in the browser. Direct route enforcement is in plan verification.
1. The setup form has the PDF fields. A bank transfer price of €2,500 shows a standard price of €2,630. It shows a saving of €130 (standard price minus bank transfer price). The closer cannot change the standard price. The portal uses the price that the closer enters for this player, not a fixed price list.
2. A split with the default amounts and the default due date sends the letter and the set-password link at once (To confirm item 14). A split with a non-default due date or non-default amounts needs admin approval first (To confirm item 4). The two split amounts add up to the agreed price (To confirm item 14).
3. On setup, the portal generates the Acceptance Letter and sends it by email (To confirm item 24). It creates the account. It sends the set-password link by email and WhatsApp (channel per To confirm item 11). For a non-default split, the portal does these things only after the admin approval (To confirm item 4).
4. After the player sets a password, `/player/payment` shows the Program Terms and the refund policy until the player accepts them (route per To confirm item 20). Then the payment screen opens. The portal stores the timestamp and the terms version.
5. After the player accepts the terms, in Awaiting payment, the player can open only the payment screen. The screen shows:
   - The expiry date at the top.
   - The package and the bank transfer price of the player, with the saving in euros.
   - The bank details (EUR first, then USD, GBP, AUD and CAD when available).
   - The reference FXP-[player ID] (player ID per To confirm item 3). The same reference applies to both split payments.
   - The upload button and the small "Can't pay by bank transfer?" button.
   - For a split, the split amounts and the second due date (To confirm item 14):
     - Condition: the default due date (also with custom amounts), until the admin records the first payment.
     - Text: "€[second amount] due 28 days after we receive your first payment".
     - An approved non-default date shows immediately.
   - Amount and currency (To confirm item 17): test a player with local account details. The screen shows the converted amount in that currency, at the rate fixed when the instructions first showed. Test a player with no local account. The screen shows the EUR details and the euro amount.
6. The letter text matches the PDF approved copy, with the actual amounts and due date of the player. The Program Terms contain the PDF payment clause. No new text says "extra" or "5% more" for card. The letter, the default payment screen and the ordinary closer script do not mention card. The exceptions are the "Can't pay by bank transfer?" button, the card request screens and the closer line when the player asks. For the default due date, the letter shows the 28-day text of criterion 5 (To confirm item 14). For an approved non-default date, it shows the date.
7. Two players get different payment references.
8. After a valid first-payment proof upload, the status changes to Proof uploaded. The player sees "Payment sent, we're verifying". Steps 1 to 5 unlock. Proposal (To confirm item 22): the portal refuses an invalid file with a message, and the status does not change. In Card requested and Card link sent, the upload is not available (To confirm item 7). When the admin rejects a first-payment proof (To confirm item 8), the status goes back to Awaiting payment and Steps 1 to 5 lock again. The CV information and footage that the player sent stay stored. A second proof leaves the player at Funds received, as criterion 16 requires. When the admin rejects a second-payment proof, the player stays at Funds received with access (To confirm item 9).
9. The admin gets an alert for each proof upload and for each card request (channels and time per To confirm item 16).
10. Only the Head of Ops or Lore can tick Funds received. No other user can record Funds received. For bank transfer, before the tick, the authorized reviewer checks the bank and matches the payment reference. For card, the tick needs a confirmed Shopify payment. For a short bank transfer, the portal blocks the tick. The admin records the amount received. The payer sees the amount still due (To confirm item 8). The tick stores the payment method. For card, it also stores the amount, the date and the Shopify order number (PDF). Proposal (To confirm item 25): for bank transfer, it also stores the amount and the date.
11. At Funds received, the player gets "You're in" by email and WhatsApp (channel per To confirm item 11). The Welcome Pack reaches the player, and a copy reaches a payer who is a different person (To confirm item 2). Proposal (To confirm item 18): the CV information appears on the "CV Review" board. The footage appears on the "Videos" board. Neither board shows player material before Funds received. Items that the player sends later appear when sent. After an admin assigns the video to an editor, the editor sees the footage. A card player can do Steps 1 to 5 from Funds received.
12. The card request form shows the 4 reasons, with a text box for "Other". It shows the card terms with the standard price. For a split, it shows "Requesting card switches you to pay in full." The two checkboxes show the exact PDF labels. The player must tick both boxes to submit the request.
13. Card request checks:
    - A card request sets Card requested. For a split, the request switches the player to pay in full (PDF). Proposal: the request also stops the split reminders (To confirm item 7).
    - In Card requested and Card link sent, the player can open only the payment screen.
    - The admin can approve, decline or contact first.
    - Approve sets Card link sent and sends the invoice link at the standard price. The admin creates the Shopify draft order by hand.
    - Funds received for card needs a confirmed Shopify payment. The authorized reviewer checks Shopify before the tick.
    - Decline sends the reason to the player. The status goes back to Awaiting payment (To confirm item 7).
    - Contact first keeps Card requested and meets the 12-hour target. Then the admin can return the player to bank transfer (Awaiting payment).
    - After a decline or a return to bank transfer, the split comes back with its amounts and due date (proposal, To confirm item 7).
    - If a transfer with the player's reference is in progress, the admin returns the player to bank transfer (To confirm item 7).
    - The "Can't pay by bank transfer?" button shows only in Awaiting payment before the first payment. It does not show after the first split payment (To confirm item 7).
    - In Card link sent, the portal refuses a return to bank transfer until the admin cancels the unpaid Shopify invoice (To confirm item 7).
    - After a return to Awaiting payment, the proof upload is available again.
14. The portal flags the admin when a proof is not checked within 24 hours (To confirm item 15). It flags the admin when funds are not received 3 days after the proof upload. For a split, test both flags separately for each payment. Test that no proof flag starts in Card requested or Card link sent, because the upload is not available (To confirm item 7). The first Funds received tick leaves the checks for the second payment active (To confirm item 9). The portal flags the admin when the admin does not act on a card request within 12 hours.
15. Expiry checks (To confirm items 5 and 6):
    - Reminders go to the payer 1 day and 3 days after the set-password link and 24 hours before the offer expiry date.
    - The portal flags the closer, not the admin, 24 hours before the expiry date with no payment.
    - The reminders and the flag stay active in Awaiting payment, Card requested and Card link sent. They stop at a proof upload or at Funds received.
    - The offer expires at the end of the expiry date.
    - After expiry, the payment screen shows "Offer expired". It accepts no proof upload and no new card request for the unpaid offer. The second split payment stays payable.
    - In Card link sent at expiry, the admin cancels the unpaid Shopify invoice. Then the portal removes the invoice link.
16. Second split payment checks:
    - The player uploads the second proof from `/player/payment`. The card button does not show (To confirm item 7).
    - After the first payment sets Funds received, the screen shows the second due date: 28 days after the bank received the first funds (default due date, To confirm item 14).
    - The second payment has its own 24-hour and 3-day flags.
    - The admin gets an alert for the second proof and checks it. The status stays Funds received. The player keeps access during this check.
    - The payer gets reminders 7 days before, 2 days before and on the due date. At 4 days overdue, the portal sets the overdue flag (To confirm item 10). The flag clears when the admin records the second payment.
17. Proposal (To confirm item 26): when the scheduled jobs run twice in a row, the portal sends no duplicate reminder or flag.
18. An admin can export the evidence log per player. The export includes a timestamp for every in-scope event:
    - Terms accepted, with the terms version.
    - Payment method.
    - Card request, with the reason and both ticks.
    - Admin decision.
    - Proof upload.
    - Funds received.
    - Shopify invoice sent by hand (proposal, To confirm item 11).
    - CV approval and video approval.
    - All messages for the player, including messages to and from a separate payer. The export captures the messages in To confirm item 11 and leaves out its proposed exclusions.

    Club presentation events are added when a follow-up issue builds them (To confirm item 10).
19. The monthly report shows these 3 measures (country per To confirm item 17):
    - Card requests by reason and by country.
    - Card requests approved against declined.
    - The share of players who pay by bank transfer.

    Test it with one country that has many "My bank doesn't allow international transfers" requests. The report shows the correct count for that country and reason.
20. Old-flow records keep the old approval path. An old payment link that is valid and unused still works after the migration.

Ops checklist (not a browser check): the ops team checks the Shopify line item text and the FUTXPERFORM card statement descriptor in Shopify.

## Decisions (Senior Developer)
| # | Question | Decision |
|---|---|---|
| 1 | Price source | PDF: the closer enters the bank transfer price. The portal calculates the standard price and the saving |
| 2 | Account timing | PDF: the account is created at closer setup. The set-password link goes by email and WhatsApp |
| 3 | Statuses | PDF statuses in D1: `awaiting_payment`, `proof_uploaded`, `card_requested`, `card_link_sent`, `funds_received`. The player sees "Payment sent, we're verifying" for `proof_uploaded` (To confirm item 1). In this build, a new-flow record stays at Funds received. The go-live follow-up maps `approved` to Live (To confirm item 19) |
| 4 | Who ticks Funds received | PDF: the Head of Ops or Lore only. Proposal: a dedicated permission (To confirm item 23) |
| 5 | Reference format | PDF: FXP-[player ID]. Proposal: the player ID is a 6-character public code (To confirm item 3). The same reference applies to both split payments |
| 6 | Bank details | Per currency in D1 settings. **Needs human:** the real account details (To confirm item 12) |
| 7 | Card payments | PDF: the admin reviews each card request and creates a manual Shopify draft order at the standard price. Automatic Shopify draft orders via API are out of scope |
| 8 | WhatsApp channel | GHL workflow. **Needs human:** it changes live GHL and messages real players (To confirm item 11) |
| 9 | Scheduled jobs | Run on a schedule with no duplicate sends (To confirm item 26). The plan files give the mechanics |
| 10 | Go-live | The go-live transition is out. A follow-up issue covers it, with the `approved` to Live mapping (To confirm item 19). The existing CV and video approvals go into the evidence export now |
| 11 | Split into plans | 3 plans, as in Delivery. Proposal: new records switch to the new flow after all 3 plans ship (To confirm item 13) |




## Demo video (after the build)

When this flow is on staging, make a demo of the full flow, from the closer setup form to the player.

- Tool: HyperFrames only.
- Length: about 2 minutes, with narration.
- A progress stepper of the full flow shows for the whole video. The current step is at full opacity. The other steps are at 25% opacity.
- Proposed steps: Closer setup, Terms, Complete your payment, Proof uploaded, Steps 1 to 5, Funds received, You're in, CV and video approval. Match the labels to the built flow.
