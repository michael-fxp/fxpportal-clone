# Two-source portal delivery checklist

**Scope:** Planning and tracking for the new portal only. This file reconciles the exact `t.0` exports of [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0) and [Portal Base blueprint](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0). Legacy demos, sample dashboard data, and seeded values are not evidence of delivery.

**Status rule:** `[x] Complete` means every acceptance criterion in that subtask is implemented and verified. `Partial` means implementation or verification is incomplete; `Pending` means not implemented; `Blocked` means a policy/source decision is required before safe implementation. Local test evidence does not equal production verification. No task below is production-verified as of 2026-10-23.

## Source sections and governing model

- **Construction:** use the linked `t.0` document and the named numbered section in each task: Onboarding Form; Closer Registration and Player Onboarding Workflow §§1–8; dashboard pending onboarding approvals; incomplete onboarding; GHL position cleanup; Advanced Filters; visa profile placement; CV workflow; Video Highlights; bi-weekly check-ins; sixth-week call; Opportunities Management; AI Eligibility and Shortlisting; CV and Video Database; dashboard reminders; WhatsApp reminders; Automation Center; phased priorities.
- **Blueprint:** use the linked `t.0` document, headings **Decision hierarchy for developers**, **Status architecture — keep these separate** (A–D), **What to retain from the current build**, and **What must be improved in the blueprint**. These rules govern all tasks: do not merge onboarding/asset readiness, player placement progress, program lifecycle, or payment/access into one status; make transitions event-driven and auditable; specify source-of-truth and field ownership.
- Construction expresses both automatic GHL update on onboarding submission and an approval-first closer workflow where GHL is updated after approval. The blueprint calls for GHL synchronization as an integration input but does not settle which submission types write when. Track that as a decision, not an inferred rule.

## 01. Public onboarding and handoff — [ ] Partial

**Sources:** [Construction — Onboarding Form](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — status architecture A, D; decision hierarchy](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 02–05 for closer-sale intake; decision 15.1 for GHL write timing and source of truth.

- [ ] **01.1 Partial — Align intake scope.** Acceptance: the public form collects the approved player/guardian identity and program fields; any required sale/payment data is captured in the authorized closer flow; accepted data has a defined portal/GHL handoff. Evidence: `/onboarding` currently collects first/last name, program, player/guardian email, WhatsApp and payment method plus required receipt, with consent; it writes pending data to D1 and does not call GHL. It is not the full Construction player profile, and receipt/payment method are not the closer payment ledger. Gap: resolve overlap and sequencing with the closer workflow and decide which source is authoritative.
- [x] **01.2 Complete locally — Public submit protections and receipt persistence.** Acceptance: signed-out submit validates input, enforces origin/rate/bot/body/file controls, stores receipt privately, persists a pending record, and reports success without leaking file keys. Evidence: `apps/portal/src/server/onboarding.ts`, migrations 0007–0008, and 95 passing portal tests (including receipt, abuse controls and cleanup on database failure). Production Turnstile, R2 and deployment behavior remain unverified.
- [ ] **01.3 Pending — Full onboarding/profile data.** Acceptance: the approved schema captures required football profile, CV/media, clubs, playing profile and other approved fields; server validation and storage match it; the player can review the saved submission. Current form intentionally stores only the first onboarding step; these fields and authenticated player profile flow are absent.

## 02. Closer access, dashboard, attribution and GHL player search — [ ] Pending

**Sources:** [Construction — Closer Portal, Closer Dashboard, Registration Form §A, Player Tracking, workflow steps 1–3, priority 1](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — User Roles, Databases, source of truth](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 15.1 role/identity and GHL ownership decisions.

- [ ] **02.1 Pending — Role and row-level access.** Acceptance: a closer can sign in, see only self-attributed players and permitted commissions, and cannot access another closer’s records; admins can see all; permission tests cover APIs and pages. Current account schema is admin/staff with hub access; a “Closers” hub is navigation/access grouping, not a closer role or row-level record authorization.
- [ ] **02.2 Pending — Registration dashboard and attribution.** Acceptance: closer sees player, program, agreed price, verified paid amount, balance, next due date, registration/invoice statuses and allowed actions; each submitted sale retains immutable closer attribution; admins can audit permitted reassignment.
- [ ] **02.3 Pending — Add-player form and duplicate-safe GHL lookup.** Acceptance: required name, WhatsApp, email, program and identifying masked contact details are validated; search spans portal registrations and GHL; no name-only auto-selection; selected existing GHL Contact ID is retained; “create new” works when no match; duplicate/race cases have deterministic outcomes. Current GHL integration lists existing player contacts but has no closer search/autofill or registration record.

## 03. Sale payment records, schedules and verification — [ ] Pending

**Sources:** [Construction — Registration Form §B, Payment Agreement Logic, Approval Rules, workflow steps 3–5, priority 2](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Payment & Access Status D; Databases and source of truth](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 02; decision 15.2 (currency, amount semantics, payment verification and schedule rules).

- [ ] **03.1 Pending — Payment ledger and proof.** Acceptance: currency, contract price, agreement type, reported payment, date, method, evidence and notes are recorded with actor/time; reported amounts remain provisional until admin verification; only verified payments contribute to balance. Current onboarding receipt is evidence for review, not a payment transaction or verified amount.
- [ ] **03.2 Pending — Full, split and custom schedules.** Acceptance: full payment, 28-calendar-day split due date and admin-approved custom installments calculate outstanding amounts reproducibly; schedule changes are versioned/audited; overdue status follows an approved date/time-zone rule. No payment schedule/ledger exists.
- [ ] **03.3 Blocked — Payment states and gate policy.** Acceptance: tests prove distinct reported, verified, partial, full, overdue and commitment states, and exact access effects. Blocker: blueprint says payment commitment/completion and opportunity/apply access are separate gates but does not define which plans unlock which actions, whether partial payments qualify, or override authority.

## 04. Registration review and player account activation — [ ] Partial

**Sources:** [Construction — Closer Submission & Admin Approval, Player Portal Login Automation, workflow steps 4–5 and 8, priority 2–3](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — User Roles, Workflows, audit events](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 02–03; 05.2 for invoice/account gate decision; 15.1 for approver ownership.

- [x] **04.1 Complete locally — Existing public-submission review mechanics.** Acceptance: authorized reviewer sees queue/details, approves/rejects/requests changes with reasons where required, records actor/time/history, and stale/duplicate decisions are refused. Evidence: `src/server/player-approvals.ts`, migrations 0007–0008 and API tests. This reviews public onboarding submissions; it does not implement the separate closer-sale approval.
- [ ] **04.2 Pending — Closer-sale approval workflow.** Acceptance: admin queue exposes sale/program/proof and provisional amount; admin can approve, reject with explanation or request changes; closer can edit/resubmit; each action is durable and auditable; actual payment is verified beyond screenshot alone. Existing approval queue has no closer submission/payment model.
- [ ] **04.3 Pending — Secure activation and onboarding handoff.** Acceptance: approved sale creates/activates the correct player account, sends expiring one-time activation link (never permanent password), tracks send/delivery/use where supported, and gates the player’s profile flow correctly. Existing invitations/password resets serve staff account administration; no sale-triggered player activation exists.

## 05. Invoices and closer commissions — [ ] Blocked

**Sources:** [Construction — Admin Invoicing Approval, Closer Dashboard, workflow steps 6–7, priorities 3–4](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Payment & Access Status D; source-of-truth and ownership requirements](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 03, 04; decisions 15.2–15.3.

- [ ] **05.1 Blocked — Invoice content, numbering and lifecycle.** Acceptance: draft reflects approved player/program/price/currency/payment plan; invoice number, issue date, status history and player linkage are unique and auditable; approved invoice is sent and delivery/status recorded. Blocker: Construction explicitly asks whether invoice should represent full contract, each installment or receipts, and accounting/tax requirements are not provided. No invoice model or workflow exists.
- [ ] **05.2 Blocked — Invoice approval versus player activation.** Acceptance: account activation and invoice send obey one explicit, tested prerequisite order. Conflict: Construction says activation need not wait for invoice approval unless the team requires it; another workflow orders invoice approval/sending before activation. No policy chooses between them.
- [ ] **05.3 Blocked — Commission policy and visibility.** Acceptance: commission amount/rule, ownership, adjustments, earned/paid states and role visibility are defined and auditable. Construction says commissions are visible “if permitted” but gives no calculation or payout policy; no implementation exists.

## 06. Onboarding / asset readiness and player profile — [ ] Pending

**Sources:** [Construction — Player Portal Login Automation, incomplete onboarding, visa profile, CV workflow, Video Highlights, CV and Video Database §§13A–B](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Status architecture A; retain CV/video loops and shortlist approval](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 01.3; 15.1 source-of-truth and 15.4 retention/consent decisions.

- [ ] **06.1 Pending — Separate readiness checklist and gates.** Acceptance: CV, highlight, shortlist, profile setup and payment commitment/completion are independently visible; readiness is derived from explicit requirements and never inferred from onboarding approval or placement status. Current portal has no player-facing asset checklist/readiness model.
- [ ] **06.2 Pending — Player CV and revision loop.** Acceptance: player and authorized staff access the current CV; statuses include For Review, Sent to Player, Approved by Player, For Revision; staff can open editable CV, send it for review, capture player response and revision history; DOB appears correctly in generated CV. Current player management only displays external CV URLs; no CV generator/review flow exists in this portal.
- [ ] **06.3 Pending — Visa in individual player profile.** Acceptance: visa details are absent from management list and available to authorized reviewers on that player’s profile, with field-level access and audit. Neither a visa profile page nor player detail route exists.
- [ ] **06.4 Pending — Highlight/video production states.** Acceptance: uploads/review/revision/shortlist/production and completion are tracked separately; player/admin status and actions agree; highlight YouTube link is retained on profile. Existing Players page displays an external video URL only.

## 07. Player Progress placement journey — [ ] Pending

**Sources:** [Blueprint — Status architecture B; What must be improved (explicit event-driven transitions and reversals)](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0); [Construction — CV, Opportunities and AI shortlisting](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0).
**Depends on:** 06 readiness; 13 opportunity lifecycle; 15.1 transition/source-of-truth decision.

- [ ] **07.1 Pending — Explicit progress states and events.** Acceptance: Profile Live → Actively Being Presented → In Discussions → Offer Stage → Signed are stored independently from asset and program states; every transition has authorized actor/trigger, preconditions, timestamp, notification, audit entry and reversal/override behavior. Current GHL tabs/tags (Active, Completed, Paused, Onboarding) conflate lifecycle concepts and do not model this journey.
- [ ] **07.2 Pending — Offer/trial and placement history.** Acceptance: opportunity requests, trial/offer details and placement outcomes attach to player and history without overwriting prior events; signed is a progress outcome, not program completion_reason. No such records/routes exist.

## 08. Program lifecycle, pause/resume and extensions — [ ] Partial

**Sources:** [Blueprint — Status architecture C; What to retain (pause/resume, frozen active-program days); What must be improved](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0); [Construction — Player Tracking](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0).
**Depends on:** 15.1 for authoritative program dates/state and permissions.

- [ ] **08.1 Partial — Separate program status from progress and extension metadata.** Acceptance: Onboarding, Active, Paused, Completed plus completion_reason are stored separately from progress and payment/access; extensions update program_end_date/extension metadata and never become a competing primary status. Current portal delegates status tabs/workflow to GHL tags/custom fields and has no canonical program record or completion_reason.
- [x] **08.2 Complete locally — Existing pause/resume audit slice.** Acceptance: pause requires a reason, repeated/invalid actions are safe/refused, open pause history is unique, and actor/time are recorded. Evidence: migration 0006 and `player-workflow.test.ts`. This does not prove frozen active-program-day arithmetic or a full program lifecycle.
- [ ] **08.3 Pending — Frozen program days, completion and renewal.** Acceptance: active duration excludes paused calendar time; completion records a reason; renewal/extension preserves history and updates end date under an authorized rule. Current workflow toggles GHL tags/status but does not calculate frozen days or persist completion reason/end-date extensions.

## 09. Payment/access status and opportunity gate — [ ] Blocked

**Sources:** [Blueprint — Status architecture D; What must be improved (separate payment gates and field ownership)](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0); [Construction — payments, opportunities, reminders](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0).
**Depends on:** 03; decision 15.2.

- [ ] **09.1 Blocked — Commercial state and feature gates.** Acceptance: plan, commitment date, payment completion and opportunity/apply access are distinct; an authorization matrix and automated tests prove each gate, manual override and audit. Blocker: the blueprint identifies these dimensions but does not specify the threshold or treatment of custom schedules, overdue balance, refunds or exceptions. No payment/access gate exists.
- [ ] **09.2 Pending — Payment reminders.** Acceptance: reminders use verified ledger/schedule data, deduplicate sends, stop when paid/cancelled, honor consent/channel rules and record delivery/failure. No payment reminder system exists.

## 10. Player management, GHL normalization and advanced filters — [ ] Partial

**Sources:** [Construction — GHL Clean Up Player Positions; Advanced Filters; visa profile; incomplete onboarding](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Databases, GHL synchronization, separate statuses and sources of truth](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 15.1 for authoritative program/window, partner, passport and club fields; live GHL change needs approved migration procedure.

- [ ] **10.1 Partial — Combined filters.** Acceptance: passport country, age, partners, program/window, TM presence, preferred countries, signed/free-agent and EU/non-EU combine reproducibly, with unknown DOB/passport/club distinct from negative; example 18–23 + EU + Spain + no club returns only valid matches. Current filters implement country, age, partner, preferred, TM, club and EU/non-EU; Window is disabled because no authoritative field exists and mapped rows default to “Single”.
- [ ] **10.2 Partial — Position normalization.** Acceptance: cleaned position options and affected contact values match between portal and GHL without losing position meaning; searches remain correct. Portal strips a trailing parenthesized suffix for display only; source values have not been migrated/verified, and displayed normalization is not a GHL cleanup.
- [ ] **10.3 Pending — Profile visibility and incomplete/onboarding views.** Acceptance: management separates incomplete requirements, submitted/awaiting approval and recently approved players; each view links to profile and preserves submission history; visa is profile-only. Existing tabs are GHL status/tag filters and public submission approvals are separate; these views are not implemented here. The Construction suggestion of “around 2 weeks” needs an approved window before implementation.
- [ ] **10.4 Pending — GHL synchronization ownership and monitoring.** Acceptance: each portal/GHL field has an authoritative writer, sync direction, conflict/retry policy and observable error state; contacts are not silently overwritten or duplicated. Existing reads and selected writes are live integrations, but no complete sync ledger/monitor or field-ownership map exists.

## 11. Video upload, storage, deletion and retention — [ ] Blocked

**Sources:** [Construction — Video Highlights; CV and Video Database §§13B–C](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Onboarding / Asset Production Status A; retention/source-of-truth requirements](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 06.4; decisions 15.4 storage, retention and player consent.

- [ ] **11.1 Pending — Player raw video uploads.** Acceptance: multiple large files upload with progress, validation, resumable/error handling and confirmation to designated private storage; authorized staff/coaches can access with audit. Current R2 binding is used for onboarding receipts only; no video upload workflow exists.
- [ ] **11.2 Blocked — Safe deletion and YouTube retention.** Acceptance: shortlist warning and explicit acknowledgement are recorded; raw media is deleted only after production confirms not needed; completed highlights remain until a verified YouTube upload, whose link is saved; deletion job is retry-safe and auditable. Blocker: retention duration for enrolled players and completed highlight “temporarily” retained are unspecified; no storage provider, deletion SLA or authority is configured.

## 12. Bi-weekly check-ins and sixth-week calls — [ ] Pending

**Sources:** [Construction — Bi-Weekly Player Check-Ins; Sixth-Week Player Call; Important Dates dashboard](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Calendar Events; retain check-in history and sixth-week scheduling](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 08 program start date and active status; 14 automation; 15.5 schedule/calendar decisions.

- [ ] **12.1 Pending — Check-in cycle, form and history.** Acceptance: configured every-other-Wednesday schedule starts from the approved date/time zone; active-player recipients are deduplicated; submissions are saved to player history and reviewable by authorized staff; pending/completed/overdue and manual resend work. Current portal has no check-in route, form, response model or scheduler.
- [ ] **12.2 Pending — Sixth-week call lifecycle.** Acceptance: due date derives from official program start date; admin approval gates booking-link send; booking status/date and completion are recorded; unscheduled players can be reminded; authorized staff can access the real calendar. Current portal has no call scheduler, booking integration or admin queue.

## 13. Opportunities and AI eligibility/shortlisting — [ ] Pending

**Sources:** [Construction — Opportunities Management; AI-Powered Opportunity Eligibility and Shortlisting](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Player Progress B; shortlist approval before opportunity access](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 06 readiness, 07 progress, 09 access gate, 10 authoritative profile data; 15.6 AI and notification policy.

- [ ] **13.1 Pending — Admin opportunity lifecycle and player discovery.** Acceptance: admins create/edit Draft/Open/Closed/Archived opportunities with stated eligibility/deadline fields; manual close immediately blocks new interest; players see separate New This Week (last seven days) and all open opportunities; request/interest history persists. No opportunity model, routes or UI exist in `apps/portal`.
- [ ] **13.2 Pending — Explainable eligibility review.** Acceptance: matching uses approved profile fields; each candidate shows matched/missing requirements and uncertainty; missing/uncertain data routes to admin review, mandatory failures cannot directly apply, and AI output never makes final shortlist decisions. Admin approval precedes notification; player yes/no records interest; final shortlist remains admin-controlled. The referenced AI eligibility guide is not present in either provided source export; do not implement inferred AI rules.

## 14. Action dashboard, inactive follow-up and automation center — [ ] Partial

**Sources:** [Construction — Dashboard Pending Onboarding Approvals; Important Dates and Follow-Up Reminders; WhatsApp Reminders; Recommended Automation Center](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Workflows, Calendar Events, notification/audit requirements](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** 03, 06, 09, 11–13; decisions 15.5–15.7.

- [ ] **14.1 Partial — Pending approval count.** Acceptance: live pending onboarding count links to the corresponding authorized queue, matches queue membership, and falls after a decision. Existing app layout exposes a pending counter/badge for the public onboarding approval queue, but dashboard `dashboard-sample.ts` contains demo values and the new closer-registration queue is absent. The new Construction requirement specifically asks for Jaden’s approval list; reviewer ownership is unresolved.
- [ ] **14.2 Pending — Action Required lists.** Acceptance: counters and drill-down lists cover upcoming/due/overdue payments, 30-day inactivity, incomplete CV/revision, missing raw video, check-ins and sixth-week calls; filter by date/program/status/assigned staff; links target individual profiles. Current dashboard metric fixture is sample/demo-only; no live unified action service exists.
- [ ] **14.3 Pending — Editable automation center and delivery history.** Acceptance: authorized admins can edit/preview/test/enable/disable templates and schedules; each send has dedupe key, consent/channel decision, provider result and history; completing a requirement stops reminders; delivery status is shown where supported. No automation center, scheduler, WhatsApp sender or delivery history exists.

## 15. Decisions and production evidence required — [ ] Blocked

**Sources:** [Construction — notes in payment/invoice workflow, CV sending, video deletion, AI guide reference, reminders and phases](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0); [Blueprint — Decision hierarchy; What must be improved](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0).
**Depends on:** business/operations decisions; not resolved by implementation inference.

- [ ] **15.1 Blocked — Sources of truth, roles and event ownership.** Record who owns each identity, contact, program/window, partner, progress, asset, payment, approval and status field; define GHL read/write direction, closer/approver identity, manual override, reversal and audit rule. Required by blueprint; no complete ownership matrix exists.
- [ ] **15.2 Blocked — Payment, access, refund and invoice policy.** Decide what counts as commitment/completion, access gates for opportunities/apply, partial/custom/overdue treatment, verification authority, refunds/cancellations and invoice representation/tax rules. See 03, 05 and 09.
- [ ] **15.3 Blocked — Activation and approval ordering.** Decide whether invoice approval/send is required before player activation, and reconcile public onboarding’s GHL timing with closer approval-first GHL sync. See 01, 04 and 05.
- [ ] **15.4 Blocked — Data/privacy/media policy.** Approve privacy/consent language, guardian/minor requirements, CV/receipt/video access roles, retention/deletion periods, raw media deletion authority and confirmed YouTube verification rule. See 01, 06 and 11.
- [ ] **15.5 Blocked — Calendar and messaging operations.** Confirm business time zone, check-in start/cadence, active-player definition, reminder delays, Jaden calendar provider/access, consent, WhatsApp approved sender/templates, retries and delivery expectations. See 12 and 14.
- [ ] **15.6 Blocked — AI and eligibility rules.** Supply the separately referenced AI guide; identify mandatory vs advisory criteria, explainability, data quality behavior and human approval authority. See 13.
- [ ] **15.7 Pending — Production verification register.** For each deployed workflow, record deployment/version, production configuration readiness without secrets, live provider/API evidence, live role/access checks, and operational owner. Current status: no production behavior verified by the local portal suite. Required production checks include GHL contact upsert/search/tag/field behavior, D1/R2 bindings and policies, Turnstile keys, invitation/email delivery, invoice/payment provider if selected, WhatsApp/calendar integrations, scheduler reliability, and real-data reconciliation.

## Current evidence and gaps

- **Local verification:** `pnpm --filter @fxp/portal test` passed 95/95 on 2026-10-23. It covers local/mocked onboarding, receipt storage, public approval decisions, role access, player filters and pause workflow. It does not verify live integrations.
- **Production verification:** none recorded for this checklist. Prior planning notes mention live read-only GHL inspection for some existing fields; that is not evidence that new writes, policies, or production workflows in this checklist are complete.
- **Current portal boundaries inspected:** D1 migrations 0001–0008; `src/app` routes and APIs; `src/server` onboarding, approvals, GHL and player workflow; `src/lib` player mapping/filters; portal tests; and `@fxp/design-system` exports/components. Existing portal is Next.js + D1 with GHL player reads/writes and private R2 receipt storage. Shared system exports form, upload, table, navigation, review, dashboard and icon components, but none of the missing domain workflows become complete merely because reusable UI exists.
- **Explicit scope gap:** the exact linked Blueprint `t.0` export provides the consolidated blueprint notes and four status categories; it does not include a detailed field-by-field schema, event catalogue, or referenced separate AI eligibility guide. Obtain those source decisions before marking dependent tasks complete.
