# Plan: Audit of Portal Base section 1 (Asset Creation / Onboarding)

Audit of what already exists for [Portal Base](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0), **section 1**. The blueprint has no numbered chapters, so section 1 is taken as its first numbered items: **"1. Asset Creation / Onboarding Phase"** (status definitions) and **"1. Player Onboarding / Asset Creation"** (the eight-step workflow), plus the Forms and Player Assets rules they depend on. Confirm this reading below.

Status: **audit complete** (26 Oct 2026). Evidence is from reading the new portal (`apps/portal`) and the legacy apps (`apps/legacy-admin`, `apps/legacy-affiliate`), plus the checks under "Verification". Nothing was run against live GHL, and the legacy apps were read, not run. What remains are the build todos below, which this plan only schedules.

## Method

1. **Fix the scope:** the eight workflow steps, the CV, Video / Highlights and Shortlist status sets, Program Status (Onboarding, Active, Paused, Completed), and the Shortlist, CV and Highlight forms.
2. **Per item, find the evidence** in the new portal first, then in the legacy apps, and note the file. Classify as **Done** (built and checked in the new portal), **Partial**, **Legacy only** (works in a legacy app, not in the new portal) or **Missing**.
3. **Check the Base rules the item must follow:** statuses stay in their own families (A onboarding and asset production, B player progress, C program, D payment and access); `profile_live` and `can_apply` are separate flags; shortlist approval is a staff decision.
4. **Verify the Done items in a browser** where they have a screen, and mark them unverified otherwise.
5. **Output:** the table below kept up to date, the todo list, and a row in `PLAN_STATUS.md`.

## Result: what is done and what remains

| Base item | In the new portal | Legacy | Verdict |
|---|---|---|---|
| 1. Create or link the player and program enrollment | Approval finds or creates the GHL contact and adds the `pro_pathway` tag (`0025`, `0027`). No portal player or enrollment record. | GHL contact is the record | **Done** (GHL-based) |
| 2. Capture program plan and payment arrangement | Onboarding form stores program, payment method, plan, currency, price, amount, date and notes in D1; only name, WhatsApp and parent email go to GHL. No window or committed payment date. | Payment Status (split, Full) and notes saved to GHL | **Partial** |
| 3. CV: submit, review, revise, complete | None | CV queue and `cv_status` in `legacy-admin`; generator is a hosted page | **Legacy only** |
| 4. Highlights: Drive link, editor, admin review, delivery, player review | None (the Players table shows the video link) | `vh_*` tags and Assigned Editor in `legacy-admin`; Highlight Editors hub has no page | **Legacy only** |
| 5. Payment and profile access gate | None. Player Approvals gates entry to Player Management only. No `profile_live` or `can_apply` flags. | Payment overlay and Mark Fully Paid in `legacy-admin` | **Missing** |
| 6. Player completes the shortlist and profile form | None | Shortlist handling and the `shortlist_complete` tag in `legacy-admin` | **Legacy only** |
| 7. Staff approves the shortlist | None. Player Approvals approves onboarding submissions, not shortlists. | Staff sets the tag | **Legacy only** |
| 8. Profile activated, Player Progress is Profile Live | None. The Profile Live figure on the dashboard is sample data. | None | **Missing** |
| Status sets: CV (5), Video (10), Shortlist (4) | None | Different statuses in legacy | **Missing** |
| Program Status | Four tabs from GHL tags; complete, pause and renew actions (`0009`, `0016`). Tab rule reads the `shortlist_completed` tag. | Same tags | **Done** (not yet run against a live contact) |
| Forms: Shortlist, CV, Highlight | None (only the onboarding form exists) | Legacy forms | **Missing** |

**Tally:** 2 done, 1 partial, 4 legacy only, 4 missing. The new portal covers the entry step (onboarding to approval to GHL contact); the asset and activation steps still live in the legacy apps or do not exist.

## Verification of the Done items

| Item | Check | Result |
|---|---|---|
| Step 1, create or link the player | Browser run of the onboarding approval against a fake GHL on loopback (the `0027` QA): the request log shows the contact search, the update or create, then `POST /contacts/c-jane/tags {"tags":["pro_pathway"]}` | Passes. Not run against live GHL. |
| Program Status | `tests/players.test.ts` and `tests/player-workflow.test.ts` (21 tests, 21 pass): tab filters use Program Status and tags, complete, pause and renew rules, retry on 429/5xx, dashboard counts | Passes at rule level. No browser run: the fake GHL ignores filters, so a tab view would prove nothing. Needs one run against a real test contact. |

## Findings from the legacy read

- **Video statuses already match Base.** Legacy `legacy-admin` derives the same 10 video states from `vh_*` tags (Ready for Editor to Complete, with the revision loop), and admin approval is a tag swap (`vh_review` to `vh_ready_delivery`). Todo 4 is a port of a known state machine, not a design task.
- **CV statuses differ from Base.** Legacy has Not submitted, Form Filled, Submitted, For assessment, Revision requested, Own CV and Complete in the `CV Status` custom field. Base defines 5. The mapping needs a decision (todo 1).
- **Window exists in legacy.** `Single` or `Double`, saved to a portal record from Team, Payments and shown in the Onboarding and Active tabs. This answers part of todo 2: the value is not a GHL field in the new portal, so it has to be carried over or recaptured.
- **Both shortlist tags are read.** Legacy accepts `shortlist_complete` and `shortlist_completed`; the new portal's complete action accepts both, but the Active and Onboarding tab filters use only `shortlist_completed`, so a contact with only the old tag would show under Onboarding. Check that no live contact has only the old tag.
- **Legacy is tag and custom-field driven.** GHL is the source of truth, with a Cloudflare overlay as a fallback. That favours GHL tags for todo 1, unless the owner wants D1.

## Remaining todos, in order

1. **Source of truth: decided, D1 (26 Oct 2026, owner).** CV, Video and Shortlist statuses are stored in D1, one table per family so the families stay separate. Follow-ups this creates: (a) a one-time import of the current state from the GHL tags and `CV Status` field for existing players; (b) whether the portal still writes the `vh_*` and `shortlist_completed` tags to GHL, because the legacy first-cut and revised-video delivery messages are triggered by those tags (`vh_ready_delivery`, `vh_revision_delivery_ready`); (c) Program Status stays on GHL tags for now (it is Done and not part of this decision).
2. **Close the onboarding gaps (step 2):** capture the Single or Double window (legacy has it) and a committed payment date, or confirm they stay in GHL.
3. **CV flow (step 3):** port the queue, statuses and approval loop; see `0029` §7.
4. **Highlights flow (step 4):** editor queue and the Base video path; see `0029` §8.
5. **Gates (step 5):** add `profile_live` and `can_apply` as separate flags, with Gate A and Gate B from Base's Payment Gating.
6. **Shortlist form and staff approval (steps 6 and 7):** form, review item, approval that unlocks step 8.
7. **Profile activation (step 8):** record the activation event and set Player Progress to Profile Live; replace the sample figure on the dashboard.
8. **Verify the legacy behavior** that is being ported by running the legacy apps (read-only), before rebuilding it. The code read is done; a live run is not.
9. **Run Program Status once against a real test contact** and check that no contact has only `shortlist_complete`.

**Done when:** every Base section 1 item is classified with evidence, the Done items are checked, and the todo list is agreed and scheduled. The first two are met; the third waits on the owner.

**To confirm**
- That "section 1" means the two numbered items above. If you meant another chapter of Portal Base (for example Glossary), the audit scope changes.
- Whether the legacy apps should also be run, or read only (read only so far).
- Asset statuses live in D1 (decided). Still open: do GHL tags keep being written for the delivery automations, and is the existing state imported once from GHL? Does Program Status stay on GHL?
