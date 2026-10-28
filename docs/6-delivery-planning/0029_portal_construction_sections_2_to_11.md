# Plan: Portal Construction sections 2 to 11

One concise plan per section of [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0) (Admin, sections 2 to 11), using the [Portal Base blueprint](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0) as the reference for statuses, roles, data and conditions. Section 1 (Onboarding Form) is built (0017, 0022, 0025, 0027). Section 12 (AI matching) is the last stage on the timeline and is not planned here. Sections 13 and 14 follow separately. Week 3 detail for sections 3 to 6 is in `0028`; this file keeps the same decisions.

Status: proposed, not built. Each section ends with a **Todo** checklist (tick items as they are done; the first item is the decision the owner has to make). Each section was planned by its own pass against the current code; nothing here writes to the live GHL API unless the owner approves that step, and tests use fakes (as `0025`).

**Shared rules.** Admin-only unless a section says otherwise (Players, Player Approvals and Partners are admin-only; the Closer role sees only Closers (the Closer Dashboard, My Players and the onboarding form, plans 0033 and 0050) and settings). Build screens from `@fxp/design-system` with Phosphor icons. The portal lists a player when the GHL contact type is "Customer" and the contact has the `pro_pathway` tag (Base, "Existing portal conditions"). Keep the four status families separate (Base): A onboarding and asset production, B player progress, C program status, D payment and access.

## 2. Dashboard: Pending Onboarding Approvals

Same scope as `0019` §1; this section only adds what the code shows. **Current state:** the queue, review page and Jaden-only decisions are built (`0018`, `0023`: `src/app/(app)/player-approvals/`, `src/server/player-approvals.ts`, `canView`/`canDecide` in `src/lib/player-approvals.ts`), and the sidebar badge already uses `pendingApprovalCount`. The dashboard (`src/app/(app)/page.tsx`) has no approvals card; its figures are sample data except Players.

1. Add a live "Pending approvals" `StatCard` (admins only), using `pendingApprovalCount` and a link to `/player-approvals`, which opens on Pending. If the count cannot be read, show "Coming soon" as the Players card does.
2. Add a short list of the oldest pending players (name, program, submitted date) with a Review button to `/player-approvals/[id]`. Add a small read-only helper in `src/server/player-approvals.ts` and reuse the queue row type; no new table.
3. Show Review to every admin and keep Approve on the review page, where `canDecide` already limits it to the Player Approver (Jaden). Dashboard and sidebar counts must come from one query.
4. Tests with a fake D1: count and list, zero, error, non-admin sees nothing, count drops after an approval.

**Done when:** the dashboard count equals the Pending tab, a pending player opens in one click, and an approval removes it from the count.

**To confirm**
- How many pending players the dashboard lists (inferred: 5).
- Whether non-approver admins should see the card (inferred: yes, view only).

**Todo**

- [ ] Confirm how many pending players to list (5) and that non-approver admins see the card
- [ ] Add the live Pending approvals `StatCard` with link and "Coming soon" fallback
- [ ] Add the read-only helper for the oldest pending players and the list with Review buttons
- [ ] Use one query for the dashboard and sidebar counts
- [ ] Tests: count and list, zero, error, non-admin, count drops after approval
- [ ] Update `PLAN_STATUS.md` and the README

## 3. Player Portal Management: Incomplete Onboarding

Same three views and 14-day rule as `0019` §2 and `0028` item 1; this section only adds what the code shows. **Current state:** Onboarding is one flat list: `tabFilters` in `src/lib/players.ts` (`pro_pathway`, no `shortlist_completed`, no Program Status), counted by `playerCounts` in `src/server/ghl.ts`, drawn by `src/components/players-page.tsx` with no row actions. Approval (`src/server/player-approvals.ts`) tags the contact `pro_pathway`, so an approved player lands in that list at once, mixed with players who still have open steps. Pending submissions exist only in D1; `decided_at` gives the approval time. GHL holds CV, video and Transfermarkt links but no CV, video or payment status.

1. Add a view switch with counts inside the Onboarding tab. Awaiting approval reuses the Pending rows from Player Approvals and links to the review page; it does not copy them.
2. Add one server function that puts each player in one view, matched by contact id or email: Awaiting approval first, then Recently approved (`decided_at` within 14 days), then Incomplete requirements (the rest of today's list). Without it an approved player shows twice.
3. In Incomplete requirements, list what is missing per row, using fields that exist: CV link, video link, `shortlist_completed`. Payment shows "not tracked yet". Transfermarkt is not required (Base: optional unless an opportunity asks for it). All of this is inferred from Base, status family A.
4. Tests with a fake GHL and D1: no overlap, day 13 and day 15, a pending player who already has a GHL contact, counts agree with Player Approvals, non-admin denied. Read-only; no GHL writes.

**Done when:** each onboarding player is in exactly one view, and the three counts add up to the players the Onboarding tab shows today plus those awaiting approval.

**To confirm**
- Which items make a requirement incomplete (CV link, video link, shortlist tag, payment) and where each is recorded.
- Whether GHL should get Program Status "Onboarding" (Base) or the tab keeps using "no Program Status".

**Todo**

- [ ] Decide which items make a requirement incomplete (CV link, video link, shortlist tag, payment) and Program Status "Onboarding" or none
- [ ] Add the view switch with counts to the Onboarding tab
- [ ] Write the server function that puts each player in one view (Awaiting approval, Recently approved within 14 days, Incomplete requirements)
- [ ] List the missing items per row (CV, video, shortlist; payment "not tracked yet")
- [ ] Tests: no overlap, day 13 and 15, pending player with a GHL contact, counts match Player Approvals, non-admin denied
- [ ] Update `PLAN_STATUS.md` and the README

## 4. GHL: Clean Up Player Positions

Same plan as `0028` item 2; this section only adds what the code and Base show. **Current state:** the portal reads the GHL "Primary Position" and "Secondary Position" fields (`FIELD_LABELS` in `src/lib/players.ts`) and strips a trailing "(3/4)" on display with `cleanPosition`, so the Players table and filter already look clean while GHL still holds the numbers. The filter offers `POSITIONS` (GK, RB, CB, LB, CDM, CM, CAM, RW, LW, ST) and matches the cleaned values. The onboarding form and approval upsert (`src/server/onboarding-ghl.ts`) do not write positions.

1. Read-only audit: list every distinct value in both fields with the number of contacts using it, and flag any value outside `POSITIONS`. Output a mapping table (old value to clean value) for the owner to approve. Nothing is written.
2. After approval, one owner-run step in the live GHL account, never run by tests or the agent: either rename the dropdown options, or a script that updates only these two fields. It takes a backup file of old values first, runs a dry run that prints every change, then applies.
3. Keep `cleanPosition` as the safety net. Add a shared check that old and new spellings give the same filter result, and a test that every value in the approved mapping lands in `POSITIONS`.
4. Re-read GHL after the change, compare with the Players table, and update `0028`, `0009` and `PLAN_STATUS.md`.

Inferred from Base: matching an opportunity to a player compares Primary or Secondary Position with Positions Needed, so one spelling in GHL and the portal is needed before section 11.

**Done when:** no position value in GHL contains a number in parentheses and the portal shows and filters the same names.

**To confirm**
- The clean name for any value outside `POSITIONS`.
- Rename the dropdown options or update the contacts.

**Todo**

- [ ] Get the clean name for any value outside `POSITIONS`, and decide: rename dropdown options or update contacts
- [ ] Build the read-only audit (distinct values with counts, outside `POSITIONS` flagged) and the mapping table
- [ ] Owner approves the mapping
- [ ] Owner-run live step: backup, dry run, apply (never by tests or the agent)
- [ ] Add the shared old/new spelling check and the test that every mapped value lands in `POSITIONS`
- [ ] Re-read GHL, compare with the Players table, update `0028`, `0009` and `PLAN_STATUS.md`

## 5. Update Advanced Filters

Same scope as `0028` item 3; this section only adds what the code shows. **Current state:** 8 of the 9 filters exist (`AdvancedFilters` and `matchesAdvanced` in `src/lib/players.ts`, modal in `src/components/player-filters-modal.tsx`, `/api/players`). Lists match any entry and groups combine, so the acceptance example (age 18-23, EU passport, Spain preferred, no club) already works in code but has no test. Gaps:

| Filter | State | Gap |
|---|---|---|
| Passport country, preferred countries | Exists | "Italy" does not match "Italian" (a test asserts this) |
| Age, Partners, TM, Signed, EU, Non-EU | Exists | Players without a date of birth never match an age range; EU means any EU passport |
| Window / Program | Missing | Switch is always off; `Player.window` is fixed to "Single"; the onboarding program sits in D1 only |
| Combining | Partly | Filters are lost on reload and not in the URL; no chips; applies within one tab; reads at most 1000 contacts |

1. Add the acceptance test (fake GHL), plus tests for passport spelling, no date of birth and dual passports.
2. Make passport country match spellings both ways (country or demonym), then show passport country as a country name.
3. Window / Program: read it from the source the owner picks, and add the filter.
4. Put filters in the URL, show removable chips with a result count, keep Clear all, and add an "All players" scope.

**Done when:** every listed filter works alone and combined, and the acceptance example returns the right players.

**To confirm**
- Window source: new GHL field, or the D1 onboarding program (inferred from Base: Single, Double Window are plan attributes).
- Does a player with an EU and a non-EU passport count as Non-EU too?
- Should unknown date of birth show under an age filter?

**Todo**

- [ ] Decide the Window source, whether dual passports count as Non-EU, and unknown date of birth under an age filter
- [ ] Add the acceptance test plus tests for passport spelling, no date of birth, dual passports
- [ ] Make passport country match both ways (country or demonym) and show the country name
- [ ] Add the Window / Program filter
- [ ] Put filters in the URL, add removable chips with a result count, keep Clear all, add the "All players" scope
- [ ] Update `PLAN_STATUS.md` and the README

## 6. Move Visa Information to Player Profile

Same plan as `0028` item 4; this section only adds what the code shows. **Current state:** there is no visa field, column or section in the portal, and no individual player page (only `/api/players/[id]/workflow`). The Players table has just a Profile button that copies the name and CV, video and Transfermarkt links (`profileText`), and `FIELD_LABELS` in `src/lib/players.ts` has no visa entry. So there is nothing to remove from the table; the work is to build the profile.

1. Add an admin-only page `/players/[id]` opened from the player's name in a row (same admin check as the Players page). Sections 3, 5, 7, 8 and 9 reuse it.
2. Read the contact from GHL with a read-only server helper, and add a `visa` entry to `FIELD_LABELS`. Show name, positions, passport country and region, club, links, and Visa information (inferred from Base: `visa_status` sits beside passport in the Player database).
3. Keep visa out of the Players table, its filters and the Profile copy text. Show "Not provided" when empty.
4. Tests with a fake GHL: admin sees visa, staff, closer and signed-out do not, no Visa column, empty value.

**Done when:** visa details appear only on a player's profile page, and only for admins.

**To confirm**
- The GHL field that holds visa information and its values.
- Whether the legacy portal's Visa section has content to carry over.

**Todo**

- [ ] Find the GHL visa field and its values; check whether legacy Visa content needs carrying over
- [ ] Add the admin-only `/players/[id]` page opened from the name in a row
- [ ] Add the read-only contact helper and the `visa` entry in `FIELD_LABELS`
- [ ] Show profile details and Visa information ("Not provided" when empty); keep visa out of the table, filters and Profile copy
- [ ] Tests: admin sees visa; staff, closer and signed-out do not; no Visa column; empty value
- [ ] Update `PLAN_STATUS.md` and the README

## 7. Fix and Improve the CV Workflow

Week 4 of `0004`; `0021` item 06.2. **Current state:** the new portal has no CV queue, status, generator or sending code (Players only shows a GHL CV link). The CV code is in `apps/legacy-admin` (`js/cv-review.js`, Gmail import in `backend/portal-worker.js`): other statuses, and a PDF the team uploads. The generator is a hosted page (`futxperform.com/pages/admin-cv-generator-2026`) outside this repo, so its "Download PDF" button and DOB handling cannot be changed from here.

1. Add a D1 table of CV status per player and an admin CV Review tab. A player enters as For Review when the CV form is completed (legacy signal: the form email).
2. Allow only these moves: For Review, Sent to Player, Approved by Player, For Revision (mapping to Base statuses is inferred).
3. Add the eye column that opens the CV in the generator, plus a link from the section 6 profile.
4. "Send to Player" saves the CV, emails the player a link and sets Sent to Player. Tests use a fake mailer, never real email.
5. Player approves, or sends a revision note that sets For Revision; keep a history.
6. DOB: trace form, email, generator and PDF with one test player; fix what is in our code and hand over any hosted-generator defect.

**Done when:** a completed CV can be viewed, sent, approved or revised, and the CV shows the date of birth.

**To confirm**
- Who approves (inferred: the player) and how the CV is sent (email link, portal or WhatsApp).
- Who can edit the hosted generator; `0004` assumes the DOB defect is localized.

**Todo**

- [ ] Decide who approves, how the CV is sent, and who can edit the hosted generator
- [ ] Add the D1 CV status table and the admin CV Review tab
- [ ] Enforce the four moves (For Review, Sent to Player, Approved by Player, For Revision) with history
- [ ] Add the eye column and the profile link
- [ ] Build Send to Player (save, email link, set status) with a fake mailer in tests
- [ ] Build player approve and revision note
- [ ] Trace the DOB defect end to end with one test player; fix our side, hand over the generator side
- [ ] Update `PLAN_STATUS.md` and the README

## 8. Video Highlights

`0021` item 06.4. **Current state:** the new portal only shows the GHL video link in the Players table and copies it in Profile (`videoUrl` in `src/lib/players.ts`); the Highlight Editors hub (`src/lib/hubs.ts`) has no page. The workflow lives in `apps/legacy-admin` (`js/video-review.js`, `player/video-submission.html`, `docs/PLAYER-CV-VIDEO-WORKFLOW.md`): status from GHL `vh_*` tags, editor from Assigned Editor, and an admin approve button that swaps the tag.

1. Add a D1 video record per player: Drive link, status, editor, review link, final YouTube link, revision notes, history. Statuses and moves follow Base (Ready for Editor to Complete, with the revision loop), separate from CV.
2. Add a Highlight Editors queue: editors see their assignments; admins see all, assign and approve Admin Review.
3. Player side: submit a Drive link (access checked, inferred from Base), then approve or request a revision. Raw uploads are section 13.
4. Show status and final link on Players and the section 6 profile; Complete needs a final link (Base).
5. Tests with a fake GHL; no live tag writes.

**Done when:** a video moves from submitted to Complete with each step visible, and the YouTube link stays on the profile.

**To confirm**
- Whether D1 or the `vh_*` tags stay the source of truth (the tags trigger delivery messages).
- Who uploads to YouTube, and whether players use the portal or the current emails.

**Todo**

- [ ] Decide whether D1 or the `vh_*` tags are the source of truth, who uploads to YouTube, and portal or email for players (see `asset-statuses-live-in-d1`)
- [ ] Add the D1 video record with statuses, history and revision loop
- [ ] Build the Highlight Editors queue (editors see assignments; admins assign and approve)
- [ ] Build the player side: submit a Drive link, approve or request a revision
- [ ] Show status and final link on Players and the profile; Complete needs a final link
- [ ] Tests with a fake GHL; no live tag writes
- [ ] Update `PLAN_STATUS.md` and the README

## 9. Bi-Weekly Player Check-Ins

`0021` item 12.1. **Current state:** the new portal has no check-in form, record, scheduler or reminder; it only has `player_pause` (D1), the pause rules in `src/server/player-workflow.ts`, and no program start date. The old flow is in `apps/legacy-admin` (`js/biweekly-checkins.js`, `biweeklyConfig` in `backend/portal-worker.js`): anchor 2026-08-05, answers in KV. That anchor gives Oct 14 and 28, not Construction's Oct 21.

1. Schedule rule: one function from a configured anchor Wednesday, 14-day step and time zone to due dates; only Active players are due, and a pause stops new ones (Base, inferred).
2. Check-in record (D1): player, `due_at`, `submitted_at`, answers, reminder state, staff override. Questions follow the legacy form.
3. Admin Bi-Weekly Check-Ins page with the Construction columns, responses on the section 6 profile, manual send and resend.
4. Follow-up: reminder after a configurable delay, and a staff flag after repeated misses; a miss never completes a program (Base).

Tests use a fake clock and fake senders; no live sends.

**Done when:** each Active player gets one check-in per due Wednesday, and submitted and missed ones show as Completed and Overdue.

**To confirm**
- Anchor date (Oct 21 or Aug 5) and time zone.
- Who reviews responses, and who may send.
- Where answers live (D1, inferred, or legacy KV), and channel and reminder delay.

**Todo**

- [ ] Decide the anchor date (Oct 21 or Aug 5), time zone, reviewer, sender, answer store, channel and reminder delay
- [ ] Write the schedule function (anchor Wednesday, 14-day step, Active only, pause stops new ones)
- [ ] Add the D1 check-in record and the questions from the legacy form
- [ ] Build the Bi-Weekly Check-Ins admin page, profile responses and manual send/resend
- [ ] Build the reminder and the repeated-miss flag
- [ ] Tests with a fake clock and senders
- [ ] Update `PLAN_STATUS.md` and the README

## 10. Sixth-Week Player Call

`0021` item 12.2; admin side only (the player's Book Your Call and Calendar are a later track). **Current state:** the new portal has no call, queue, calendar or booking code and no program start date; the old flow is in `apps/legacy-affiliate` (`sixth_week_links` slots, `sixth_week_outcomes`, Google Calendar and Meet in `src/integrations/google.js`, `processSixthWeekPrompts`), with the due date at start + 42 calendar days and no approval step.

1. Eligibility: one function that returns the due date from active program days, reusing the section 9 day count and start-date source, so pause days do not count and a paused player is never offered a call.
2. Admin "6th Week Calls" page with the Construction columns and statuses (Upcoming, Due for Approval, Approved, Booking Link Sent, Scheduled, Completed), plus overdue. Approve is the only gate before a link goes out.
3. Jaden's availability slots (D1: slot, booked-by, reminder timestamps, as Base) and a "Jaden's Calendar" page for authorized admins showing booked calls from Monday for Friday. A booked slot leaves the pool. The slot-to-calendar sync starts behind an interface with a fake.
4. Call status, outcome notes and completion by staff; reminders for unbooked links and pre-call.

Tests use a fake clock, calendar and sender.

**Done when:** a player who reaches the sixth active week appears for approval, and an approved booking shows as Scheduled and then Completed.

**To confirm**
- Threshold: 42 active days (inferred from legacy) and whether Jaden's Google Calendar (legacy reuse) is the live source.
- Who may approve, and who marks completion.

**Todo**

- [ ] Decide the threshold (42 active days), whether Jaden's Google Calendar is the live source, and who approves and marks completion
- [ ] Add the program start date and the active-day count shared with section 9
- [ ] Write the eligibility function (pause days do not count)
- [ ] Build the 6th Week Calls page with statuses and overdue; Approve gates the booking link
- [ ] Add D1 availability slots and the Jaden's Calendar page behind a calendar interface with a fake
- [ ] Build call status, outcome notes, completion and reminders
- [ ] Tests with a fake clock, calendar and sender
- [ ] Update `PLAN_STATUS.md` and the README

## 11. Opportunities Management

`0021` item 13.1; admin side only (the player's Opportunities tabs are a later track); no AI. **Current state:** the new portal has nothing (Requests is "Soon" in `src/lib/nav.ts`; the dashboard card is sample data). `apps/legacy-affiliate` has an `opportunities` table and `/api/opportunities`, but a row is one player's GHL pipeline deal, not a posting; reuse only the status idea.

1. D1 opportunity (title, club, country, positions, age range, passport rule, extra requirements, description, posted date, optional deadline, status) and an admin form. Base also lists compensation, required documents, urgency and source (inferred).
2. Statuses Draft, Open, Closed, Archived. Closing blocks new applicants at once; a past deadline reads as closed, history kept (Base).
3. Admin list (status filter, search) and detail page.
4. One pure check, `checkEligibility(player, opportunity)`: position (one spelling, section 4), age, EU or passport (section 5), CV, video and Transfermarkt only when required. Returns matched and missing per rule; payment and program gates show "not tracked yet".
5. Applicants per opportunity, added by staff, with Base outcomes (Pending Review to Signed, Not Selected) and history.
6. Section 12 plugs in at one seam: a candidates function, here the deterministic check over active players.

Tests use fakes; no live writes or messages.

**Done when:** an admin creates, opens, closes and archives an opportunity, and the check lists who fits and what each other player lacks.

**To confirm**
- Base fields to add beyond Construction's list.
- Do paused players count as eligible (Base leaves open)?

**Todo**

- [ ] Decide the extra Base fields and whether paused players are eligible
- [ ] Add the D1 opportunity and the admin form
- [ ] Enforce the Draft, Open, Closed, Archived statuses and deadline closing
- [ ] Build the list (status filter, search) and the detail page
- [ ] Write `checkEligibility(player, opportunity)` using the section 4 and 5 rules
- [ ] Add applicants per opportunity with outcomes and history
- [ ] Leave the section 12 seam (candidates function)
- [ ] Tests with fakes; no live writes or messages
- [ ] Update `PLAN_STATUS.md` and the README

