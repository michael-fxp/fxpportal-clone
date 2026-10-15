# FUTXPERFORM — Operations & Portal Specs

Source: [FXP Portal & Command Center Specs](https://claude.ai/public/artifacts/0e9bd8c5-2a05-458c-ac85-91e5d76e71e9)

Extracted: 2026-10-15

This document preserves the original Markdown content from all four tabs of the source artifact. Headings are nested under the document title; source wording is unchanged.

Tabs, in source order:

1. **Command Center** — Ops hub admin concept
2. **Player Portal** — Player-facing feature spec
3. **Club Officials** — Coach/club sector spec
4. **Partners** — Partner sector brief

---

## FXP Operations Hub — Command Center Spec

Working spec for turning the Player Management tab into a full admin command center that aggregates player management, opportunities/requests, inboxes, and editor pipeline status in one view, without merging role-scoped workspaces together.

### Core principle

The command center is an aggregated view for roles that need cross-module visibility. It is not a shared workspace where editors, affiliates, and player managers all see the same screen. Editors keep their own scoped tab. Affiliates keep their own scoped tab. The command center sits above those, pulling status from each without exposing the underlying detail to people who don't need it.

### Three separate mechanisms (do not collapse these into one)

1. **Permissions (hard, enforced server-side)** — what an account is allowed to see or touch, checked at the data layer, not just hidden in the UI. This is the security boundary.
2. **Toggles (soft, personal)** — what a permitted account chooses to display on their own home screen. Doesn't restrict access, just reduces noise. Analogy: your cable subscription decides which channels you can watch, your favorites list decides which ones show up when you turn the TV on.
3. **Trust flags (per-person override within a role)** — a role defines the ceiling of what's possible (e.g. Player Managers can eventually post opportunity requests), a trust flag decides whether a specific person currently has that switched on. New Player Managers start with it off; flip it on once they've proven out. This avoids an all-or-nothing role rebuild every time someone earns more responsibility.

### Severity overrides toggles for alerts

Every event across every module gets tagged info / warning / critical at the source. Toggle state controls whether a module's live feed appears on the home screen. Severity controls whether an individual event forces its way into the alerts panel regardless of toggle state. These are two independent filters stacked on top of each other.

Examples:

- Editor pipeline toggled off, normal turnaround → nothing surfaces
- Editor pipeline toggled off, assignment overdue past deadline → critical, punches through anyway
- Affiliate feed toggled off, routine placement update → nothing surfaces
- Affiliate feed toggled off, partner payment request pending too long → warning, punches through anyway

### Master access = elevate action, not a separate login

Rather than maintaining two separate accounts for the owner, master access should be a single account with an explicit "elevate" step (re-confirm, PIN, whatever's lightweight) that unlocks financials, staff activity, audit logs, and system/permission settings. Default daily view stays scoped to operational work. Same pattern as a sysadmin's regular account versus root access — same person, deliberate extra step before touching the sensitive layer.

### Modules

#### 1. Player Management
- Full roster with five-state status tracker (Profile Live, Actively Being Presented, In Discussions, Offer Stage, Signed)
- CV and highlight video asset status per player
- Payment status (deposit paid, second payment due date, split payment gate)
- Position, passport/visa flags, tier (mid pro, low pro, semi pro, low semi pro, amateur)
- Direct link into each player's event log

#### 2. Opportunities & Requests
- Live feed of open coach/club requests and partner-submitted opportunities in one list, tagged by source
- Filterable by country, league, urgency, SLA status
- Auto-match suggestions surfaced inline
- SLA breach flags visible directly in the feed
- Notify-team alerts for unmatched opportunities

#### 3. Inboxes / Communications — status-only for v1
- Shows conversation state only (e.g. "no reply in 4 days, flagged"), links out to the actual app (WhatsApp/IG/Gmail) to reply
- Full read/reply inside the dashboard was considered and explicitly deprioritized: it means building and maintaining three live messaging integrations instead of one status layer, for a fraction of the added value. Revisit only if status-only proves insufficient.

#### 4. Editor / Highlights pipeline
- Assignment queue with stage (raw footage in, first cut, review, delivered)
- Turnaround time flags for assignments sitting too long

- Delivery status tied back to the player record

#### 5. Affiliates / Partners
- Assigned regions/players per partner
- Pending partner requests (access expansion, payment requests for billable events)
- Placement count per partner

#### 6. Cross-cutting layer
- KPI strip: active players, open opportunities, SLA breaches, editor backlog
- Alerts panel: warning/critical events only, independent of toggle state
- Global search across players, clubs, contacts
- Task queue: everything assigned to a person or awaiting a decision, filterable by owner

### Roles and capability matrix

| Capability | Master (elevated) | Owner daily | Player Manager |
|---|---|---|---|
| Player profiles, status, CVs, videos | Full | Full | Full |
| Player financial/payment status | Full | Full | Full |
| Opportunities feed (view) | Full | Full | Full |
| Post new opportunity requests | Full | Full | Off by default, trust-flag override |
| Coach/partner submitted requests | Full | Full | Full |
| Editor pipeline status | Full | Full | Full |
| Editor assignment/reassignment | Full | Full | Full |
| Affiliate/partner management | Full | View only | No |
| Financial/commission data (business-level) | Full | No | No |
| Push notifications to players | Full | Full | Full |
| Staff accounts, audit logs, permission settings | Full | No | No |

Roles not yet mapped in detail but need the same treatment before build: Editors, Affiliates/Partners, Closers, Partnerships & Sourcing Manager.

### Open questions before this is build-ready


1. Does the FXP Operations Hub share a backend with Lore's player-facing portal (target launch mid-October)? Confirm with Aydelore directly, since it affects sequencing.
2. Should the alerts panel be clickable straight through to the source record, or is a text summary sufficient for v1?
3. Are severity rules (what counts as critical vs warning per event type) fixed now, or tunable later per event type?
4. Trust flags for Player Managers: is this a single on/off per person, or a graded set (can post requests, can reassign editors, can approve custom payment dates, etc. — each unlocked independently)?

### Build sequencing note

Aydelore has finished the Operations Hub frontend and is starting backend work (auth, GHL data connection). The command center aggregation layer depends on that backend being solid across all data sources first. Recommended order: nail auth and core data connections, then build the aggregation/command center layer on top, keeping inboxes as status-only to avoid the highest-risk integration work competing for time with the core build.

---

## FUTXPERFORM Player Portal — Feature Spec

Consolidated spec for the player-facing side of the portal. Covers everything agreed across the Nicole/Lore/Aydelore build sessions plus new features scoped for handoff. Discord is being fully retired, this portal replaces it.

Target launch: October 5, live mid-October.

---

### 1. Account Creation & Access Approval

Signup is decoupled from payment method so Jaden isn't locked into one payment channel (bank transfer, Shopify, Zoho invoice, or anything else).

* Player signs up and fills a full intake form. This form doubles as the CV data source, no re-entering the same info later.
* Account sits in a pending queue after signup, no platform access yet.
* Admin manually checks payment happened (cross-referenced against Zoho/Shopify records tied to that player's name or email) and hits approve or deny.
* Approve/deny should reuse the same lightweight interface pattern already built for CV and video approval, not a new UI concept.

---

### 2. Player Profile


Player-editable, faces clubs and scouts. Two approval speeds, no auto-approve on either tier.

**Fast lane** (same day review target): photo, recent club, basic bio text.
**Slow lane** (no fixed SLA, reviewed properly before going live): highlights video link, or anything that changes what a club actually sees or judges.

Every pending edit shows a clear "pending approval" state on the player's own view, so they never mistake an unapproved change for a live one.

**Data integrity rules (build these into the form itself, not patched in after):**

* Position field capped at max 3.
* Positions grouped into families: Attack, Midfield, Defense, Goalkeeper.
* Selecting positions from incompatible families (e.g. Striker and Center Back, or Goalkeeper and any outfield position) triggers an inline message asking the player to pick more similar positions, rather than silently allowing it.
* Passport/visa field is checkbox or dropdown only (EU / Non-EU), never free text. Fixes the comma-parsing bug from the earlier build.
* Profile completeness meter, a percentage or checklist showing what's missing (video, recent club, positions finalized). Utility feature, not gamification, directly reduces the risk of an incomplete or contradictory profile going out to a club.

---

### 3. Opportunities Tab

Replaces the Discord group chat where club requests currently get posted. Cleaner, trackable, and gives every player a request history.

* Jaden posts opportunities himself. Partner-submitted opportunities get formatted and posted by the Player Manager/Success Manager.
* Every player sees every live opportunity in full detail, no hiding what's available.
* Apply button on each opportunity, with a disclaimer checkbox before submission: player confirms to the best of their knowledge they meet the requirements. Text should make clear that knowingly requesting something they don't meet the requirements for may lead to losing access to the feature.
* Soft warning before a mismatched apply. If profile data conflicts with a stated requirement (e.g. opportunity needs EU passport, player profile shows Non-EU), show a confirmation prompt before they can submit, not just a block after the fact.
* Repeated mismatched requests after warnings trigger escalating consequences, eventually loss of request access, to filter spam and protect staff time.
* Full receipt/event log per player: every opportunity they were shown, whether they applied, and outcome. This protects the team from "why didn't I get anything" complaints and gives staff evidence of engagement level.
* Split payment players see all opportunities in full. Clicking Apply triggers a popup requiring the remaining payment before they can proceed. This is a payment gate on the Apply action specifically, separate from the profile-live gate below.
* New opportunity match alert: when a new live opportunity matches a player's tagged position, level, and passport, they get a specific notification through the portal's chat/messaging function, not just a generic notification badge.

---


### 4. Payment Gating (two separate flags, not one combined status)

**Gate A: Profile activation.** Tied to committing a payment date, not to actually paying. Preset options of 2 weeks, 4 weeks, or custom. Custom requires manual staff approval before it counts as locked in. Until a date is committed, the rest of the profile isn't fully active.

Lock screen at this gate needs a nudge sequence, not a static form: explain why the date needs approval, then an automatic reminder if the player hasn't resubmitted within 48 hours. Avoids players sitting silently locked out for a week after the moment (CV and video delivery) that made the program feel real to them.

**Gate B: Opportunity access.** Tied to the payment actually being completed, not just a date being committed. This is what unlocks the Apply button on the Opportunities tab.

**Two-window payment structure:** full access granted after first payment. Second payment due 2 to 6 weeks after the first, exact date still required and tracked the same way as a standard split payment.

Build these as two independent flags on the player record. A player can clear Gate A (profile live) while still blocked at Gate B (can't apply yet).

---

### 5. Status Tracker

Player-facing five-state rollup: Profile Live, Actively Being Presented, In Discussions, Offer Stage, Signed. Sits on top of a fuller internal event log staff and partners can see.

* Auto-reverts backward only below "In Discussions," floored at "Actively Being Presented" (never drops back to Profile Live).
* Reversals at or above Offer Stage require a manual staff change, no auto-downgrade.
* Driven by rules off real events, not manual staff updates.

---

### 6. Feedback Tab

Sits alongside the status tracker. Club/scout feedback curated by staff into four categories: Technical, Physical Profile, Video/Presentation, Fit for League. Rewritten into constructive summaries, never shown as raw quotes.

---

### 7. Document Vault


Contract, invoices/receipts, highlights video file, CV PDF, all in one place per player.

---

### 8. Home Dashboard, "What do I do right now"

The single most important screen for driving behavior rather than passive viewing. Shows the player's current required action, if any: submit new footage, confirm a payment date, respond to a club question, whatever applies. Especially critical during onboarding week, but should persist as a permanent home screen element, not just a first-run experience.

Separately, an onboarding checklist appears on first login: CV submitted, video submitted, payment date confirmed, profile live. Disappears once complete.

---

### 9. FUTXSales Upsell Tab

Gated tab, opens to a strong reveal of the program, what's included, price. Clicking through sends the player directly to the FUTXSales VSL page on the website. No native checkout inside the portal, keeps this build simple.

---

### 10. Referral Program

Built as an always-on incentive engine, not a one-off campaign feature.

* Players can see who they referred and what stage that person is at.
* Admin side needs a schedulable campaign tool: start date, end date, reward override, audience (all players or specific tiers). Supports queuing multiple incentive periods in advance (e.g. boosted reward this week, back to normal next week, a tier-specific reward the week after) without manual code edits each time.
* Goal is a constantly running mechanism that keeps players motivated to bring in more players, not a static referral page.

---

### 11. Messaging / Chat

Fully replaces Discord, this is the live communication channel going forward.


* Direct messaging between player and FXP team.
* Opportunity requests live in their own tab (Section 3), not mixed into general chat.
* New opportunity match alerts (Section 3) surface through this same messaging function.

---

### 12. Notifications

Center covering status changes, new feedback, new opportunity matches, invoice/payment reminders, video ready. Should push or alert, not rely on the player checking manually.

---

### 13. Parent/Guardian Access

Not a fixed universal rule. Available on a case-by-case basis, either FXP decides to offer it for a specific player, or a parent requests to be kept in the loop. Most relevant for the 17 to 20 age bracket where parent involvement is already mandatory per the call vetting SOP, but the mechanism should exist generally rather than being hardcoded to that age range only.

Access delivered via email invite. Scope of what a parent can see still needs defining (likely payment status and general stage, not full feedback or personal messages) before build.

---

### 14. Downloadable Player One-Pager

Branded PDF the player can download, pulling from their CV, video link, and transfer market field. Must be FUTXPERFORM branded, not generic. Low build cost, gives the player something tangible to show family or others.

---

### 15. Alumni Access & Reactivation

Portal access does not end at Signed. Keep the door open for referrals and any future placement need.

* Alumni retain access to referral program and general portal presence.
* "Request reactivation" button for alumni whose contract ends and who need a new placement. Routes directly to a success manager, not back through ads or the booking funnel from cold.


---

### 16. FAQ / Help Tab

Static help content covering common questions already answered on intro calls, reduces repeat questions to staff.

---

### Explicitly cut or deferred

* Player community/chat between players. Not included, risk of unhealthy comparison between players at different stages.
* Gamification (badges, streaks, leaderboards). Not included.
* Aggregate placement counter on the home page (e.g. "14 players placed this month"). Not included.
* Multi-language support. English only for now.

---

### Open items still needing a decision before or during build

* Exact scope of what a parent/guardian sees once granted access.
* Whether the "custom" payment date approval has any outer limit (e.g. can a player request 6 months out, or does that need automatic escalation to Jaden).
* Confirm whether the receipt/event log for opportunities is visible to the player themselves in full, or only referenced by staff when a complaint comes in.

---

## Club Officials Sector — Player Portal Feature Spec

**Sector:** External club officials (coaches, sporting directors, presidents, scouts acting on behalf of a club)
**Status:** Locked for developer handoff, pending final review
**Owner:** Jaden Gasking, FUTXPERFORM

---


### 1. Purpose

This sector exists to reduce FXP's dependency on paid placement partners by building a direct, structured pipeline between clubs and FXP's own player pool. Every request handled through this sector instead of a partner is margin retained. It also converts scattered WhatsApp/spreadsheet outreach into queryable, structured data that can drive matching and demand intelligence over time.

### 2. Non-negotiable rule

**Club officials never get open browse access to the player database, at any trust tier, at any point.** No exceptions for long-standing or high-value relationships. Reputational risk from a single bad suggestion is not offset by prior good placements, every submission is judged fresh by the club receiving it. The product FXP sells to clubs is a curated introduction, not a directory. Removing that curation removes the reason FXP exists in this relationship.

### 3. Identity model

Person and club are tracked as **separate, linked records**, not one combined entity.

- A coach's login, personal request history, and trust record follow **the person**, not the club they currently work for. If they move to a bigger club, that track record travels with them, this is a relationship asset for FXP, not a liability to reset.
- A club's placement history and relationship health status stays with **the club**, independent of staff turnover. A new coach walking into an existing partner club inherits that club's standing history for FXP's internal reference.
- Every request is stamped with both: "submitted by contact X, on behalf of club Y, at the time of submission." Nothing becomes orphaned when a contact changes jobs.

### 4. Access and authentication

- No password-based accounts. Authentication is WhatsApp-number matching, consistent with how FXP already communicates with clubs.
- **First-time submitter:** completes the full request form, including their own contact details (name, role, club, league, country, WhatsApp, email).
- **Returning submitter:** enters WhatsApp number, system matches against the existing contact record, pre-fills known details, submitter confirms rather than re-entering everything.
- No public browsing of any kind is exposed at this login layer. The only things a coach can reach are: submit a new request, view their own request history, view AI-approved shortlists tied to their own requests.

### 5. Request intake

One request form, used for direct/cold submissions. Partners use a separate, lighter intake form (out of scope for this sector, tracked separately).

**Structured fields:**
- Club name, league, country
- Contact name, role, WhatsApp
- **Position(s) needed:** multi-select checkbox, not free text (GK, RB, CB, LB, CDM, CM, CAM, RW, LW, ST, etc, matching the same controlled position list used on the player side). If more than one position is ticked, a follow-up toggle asks whether this is **one flexible player who can cover any of the ticked positions** (common for a single visa/roster slot with no fixed position requirement) or **separate players needed for each position ticked**. This distinction changes how the AI Match Engine should query the player pool, a flexible-slot request should match a player who plays *any* of the ticked positions, a separate-players request should return distinct candidates *per* position, not one pooled list.

- Age range
- **Player eligibility:** controlled single-select, not a EU/Non-EU dropdown, that assumption only makes sense for European clubs and is meaningless to, say, an Australian club. Options: Domestic only (must hold local passport/citizenship, club specifies which country), EU passport required, Visa-eligible/open to any qualifying nationality (club can optionally specify a visa category, e.g. Australia's 417/462), or Other (free text). The club self-describes their own eligibility need in their own terms rather than being forced into a Euro-centric default.
- Number of players needed
- Urgency
- Expected arrival date

**Removed:** Loan vs permanent. FXP does not deal in loan deals, all placements are transfers, this field should not appear on the form at all.

**Free-text fields:**
- Description box: height, level, playstyle, and anything not captured structurally
- **Compensation, restructured as three parts rather than one free-text line:**
  - Salary amount (free text, club instructed to include currency, e.g. "€1,200") paired with a frequency selector: per week / per month / per game, since clubs phrase this differently depending on league and country
  - Accommodation: single-select (Apartment provided / Shared room / No accommodation offered)
  - Other extras offered: free text (car, meals, sign-on bonus, anything else), optional, left blank if not applicable

**On submission:**
- Auto-confirmation sent via WhatsApp ("Request received, our team will follow up shortly")
- Contact record created or updated automatically, this doubles as a database update every time
- Request enters status `New`

### 6. AI Match Engine

Two distinct tools, different risk profiles, must be built and gated separately.

#### 6a. Internal match-assist (staff-facing)
- Reads the structured fields and free-text description of a new request
- Cross-references FXP's player database
- Surfaces candidate players to the internal admin queue, with reasoning (e.g. "matches position, age range, and passport requirement; height data unavailable")
- Output is never shown externally. This is a research aid for staff, not a decision-maker.
- **Build this first.** Lowest risk, highest immediate time-saving for staff.

#### 6b. Coach-facing suggested shortlist

- Same underlying matching logic, but output is intended to eventually reach the coach
- **Every suggested match must pass through the Gatekeeper Approval step (Section 7) before a coach ever sees it.** No exceptions, regardless of AI confidence score or club trust tier.
- Once approved, the coach sees an **anonymized profile only** (position, age, passport/visa eligibility, height, playstyle notes, highlight video with no name overlay). No player identity or contact details until FXP makes the introduction.
- Coach can mark a profile **Interested**. This flags to the admin queue; admin then makes the introduction (speaks to the player, or hands player contact to the coach, per internal judgment).
- Coach can also mark a profile as not a fit. This does not display a blunt rejection anywhere. Internally it logs the real reason if the coach provides one (optional reason box). Staff judge whether that reason is substantive enough to become a curated entry in the player's Feedback Tab (see cross-sector note in Section 10). The player-facing status never reflects a raw pass, per the existing status tracker floor/ceiling rules already defined for the player sector.

### 7. Gatekeeper Approval

A permission, not a person. Must be built as a reassignable role, not hardcoded to any individual, so it can move from Jaden to a trained Player Success Manager without touching the underlying logic.

- **Setting 1:** "Outbound club requests require gatekeeper approval" — on/off toggle.
- **Setting 2:** Defines who currently holds the gatekeeper role. Defaults to Jaden. Reassignable at any time, in either direction.
- When the setting is on, staff can build and stage a shortlist for a request, but nothing is released to the coach until the gatekeeper approves it.
- This applies uniformly, there is no trust-tier exception that bypasses the gate (see Section 2).

### 8. Coach dashboard

Deliberately simple. Two things only:

1. **Submit a new request** (Section 5 form)
2. **My requests** — a status view of requests this specific contact has submitted, matched to their identity (Section 3), not their current club

Status lifecycle visible to the coach, in plain language:
- Request received
- Reviewing matches
- Matches ready for your review *(only appears once gatekeeper-approved)*
- Awaiting your response
- Closed

No open catalog browsing exists anywhere in this dashboard, per Section 2.

### 9. SLA and escalation


- Any request left unactioned by staff for 48 hours surfaces prominently in the internal queue, flagged as urgent if the coach marked it urgent.
- All outbound approvals currently route through Jaden as gatekeeper by design decision, this is a temporary operational reality while staff are trained, not a permanent architectural constraint (see Section 7).

### 10. Cross-sector dependency

This sector is the primary source of curated feedback for the player-facing Feedback Tab (see Player sector spec). A coach's decline reason, when judged substantive by staff, should be capturable here and routed there without requiring duplicate data entry. Build the "not interested + optional reason" capture with this downstream destination in mind from the start.

### 11. Explicitly out of scope for this sector

- Open or tiered browse access of any kind
- WhatsApp group chats or direct messaging channel with clubs (researched separately, not part of this build)
- Payment-reliability tracking per club (deferred, needs Zoho integration)
- Automated Jaden-bypass for high-trust clubs (explicitly rejected, see Section 2)

### 12. Open items for build scoping

- Exact SLA/expiry windows per urgency tier (starting values exist in the broader Opportunity Request spec, not finalized)
- Whether the coach-facing form lives on futxperform.com, inside the portal, or both
- Visa eligibility lookup logic for country-specific rules (e.g. Australia 417/462) needs its own structured logic, not a single dropdown

---

## FXP Partners Sector — Portal Spec

Covers the partner-facing side of the player portal: partners like Mateusz (Poland), Ben (Czechia), and Alex (Sweden), contracted to source and place players in their assigned regions on a per-opportunity fee basis.

Design principle for the whole sector: the portal should be faster than WhatsApp for every action a partner needs, so it becomes the default and WhatsApp stays a genuine last resort rather than the habit it is today.

---

### 1. Identity and access model


- Partners get individual logins (not anonymous form links, not WhatsApp matching like the external club side).
- A partner can be assigned to multiple countries, set by admin.
- Multiple partners can be assigned to the same country (no exclusivity requirement). Each partner works their own clubs within that country, so there's no risk of two partners double-claiming the same signing.
- Assignment is admin-controlled and should be modeled as a proper many-to-many relationship (partner ↔ country), not hardcoded 1:1, since the roster is already growing past the original three.

### 2. Player-partner visibility

- At onboarding, players fill in a preference form listing countries they'd like to explore.
- This is advisory only, not binding. Players don't always know what's realistic, so admin/success manager can route a player to a partner regardless of stated preference.
- A toggle (admin-controlled) governs which partners can access which players, informed by but not dictated by player preference.

### 3. Partner dashboard (what they see on login)

Four sections, same shape as a regional sales rep's CRM home:

- **My players** — the player list they're currently working from (weighted toward players targeting their region, not exclusively limited to it — see matching below).
- **My opportunities** — opportunities they've logged and their status.
- **Matches waiting on me** — auto-suggested player-opportunity fits needing action.
- **My payments** — claims submitted, their status, and running total paid/owed.

### 4. Opportunity submission (partner-side form)

Lighter version of the club-side request form, same backend. Fields:

- Country (partner can specify; not locked to their assigned region since match pool is wider — see below)
- Team name
- Team region (where in the country the club is based)
- Positions needed
- Passport requirement (EU / non-EU / open)
- Salary range / offer
- Trial or direct signing
- Opportunity tier: mid pro, low pro, semi pro, low semi pro, amateur


Note: the tier field should also be added to the external club-side request form (see companion club/coach brief) so demand-intelligence data stays consistent across both sourcing channels, not lopsided toward partner-sourced countries.

### 5. Auto-matching

- When a partner logs an opportunity, the system surfaces any good-fit player from the full pool, not just players formally targeting that country. A strong-fit player elsewhere should still be in the mix.
- Matching uses position, age, passport eligibility, and opportunity tier against the player's assigned tier.
- If no fit is found, a notify button alerts both Jaden and the admin team (not a named individual), consistent with how other flagged items route in the portal.

### 6. Player tiering

- Tiers: mid pro, low pro, semi pro, low semi pro, amateur.
- Staff-only. Players never see their own tier — it's an internal working assessment, not something to be shown or argued over.
- Tier is set on initial review of newly onboarded players and can be adjusted later.
- **Review queue**: any player onboarded without a tier assigned appears on a queue (visible on both the player-record admin side and directly to Jaden) so tiering doesn't rely on him remembering to check. Once tiered, the player drops off the queue.

### 7. Payment requests (partner claims)

- Partners can submit a claim for any billable event: trial arranged, signing, signing bonus, etc. Free text on amount and description — partners type what they believe they're owed.
- Every claim requires manual gatekeeper approval before it's marked payable. Gatekeeper is Jaden initially, extendable to a Player Success Manager later.
- No structured/enforced fee schedule for now — approval is a manual eyeball check against the partner's known contract terms. Volume is low enough that this doesn't need to be automated or airtight; simplicity wins over building enforcement logic upfront.
- Contract terms vary by partner (e.g. Alex has a trial fee plus a separate 50 EUR signing bonus conditional on the player signing in Sweden Division 2 or above), so claims must reference the specific player and event, not just a lump sum.
- Structured as a running ledger per player-partner pairing, not a single request per player. A partner can return and add further entries against the same player over time (e.g. trial fee logged first, signing bonus added later once that outcome happens).
- Claim status flow: Submitted → Approved → Paid, feeding the same payday process as the rest of the org's commission tracking.

### 8. Contact provenance workaround

- Partners won't hand over their own club contacts to the central database — that's their leverage and expected.
- Workaround: at the point of a signing, the system checks whether FXP already has a contact on file for that specific club.
  - If no contact exists yet, flag the post-signing conversation to ask the player for their coach's or club contact's number.
  - If a contact already exists for that club, skip the ask — no need to repeatedly ask different players for the same person's number.
- This preserves the relationship if a partner ever leaves, without requiring partners to give up their network directly.

- Edge case accepted as-is: if two players sign at different new clubs around the same time, or a contact gets added the same week another signing happens elsewhere, the check runs off whatever the database shows at that moment. A slightly redundant ask is a minor annoyance, not worth building retroactive logic to prevent.

### 9. What partners do NOT get

- No open access to the full player database.
- No visibility into other partners' player lists, commission terms, or payout amounts.
- Instead, an **inbox/request tab**: partners can ask for more assigned players, request expanded access, flag an issue, or ask a question. Requests route to admin, get actioned, and stay auditable — not another WhatsApp thread to track.

### 10. Open items for later

- Whether the fee/claim system ever needs to become structured (a formal per-partner fee schedule) if partner volume or claim disputes grow — flagged as a future revisit, not needed now.
- Long-term ownership of the gatekeeper approval role once/if a Player Success Manager is fully ramped up.
