# Plan: first four sections after Onboarding Form

Date: 2026-10-22 · Status: proposed; planning only.

Scope: top-level sections **2–5** of [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit?tab=t.0#heading=h.x1lq18evbk00), following section 1, Onboarding Form. The nested closer-registration workflow is outside this plan. Align with [Portal Base](https://docs.google.com/document/d/1FE7zL9TwigmDh-tLQgK5R46wqJRk3vBoPL5BNWUCw-A/edit?tab=t.0): keep submission approval, asset readiness, program lifecycle, player progress and payment/access separate.

## 1. Dashboard — Pending Onboarding Approvals

- Add a live pending-review counter/card to the dashboard, linking to the existing `/player-approvals` queue filtered to Pending Review. Reuse its D1 records, permissions and decision flow from [0018](0018_player_approvals.md).
- Authorized staff can inspect the queue; only Jaden’s configured approver account can decide, enforced server-side. Refresh the counter after decisions; include loading, zero and error states.
- **Done when:** dashboard and queue counts agree, approval removes a submission from the pending count, and unauthorized users cannot view or decide.

## 2. Player Portal Management — Incomplete Onboarding

- Add three onboarding views: **Incomplete requirements**, **Awaiting approval**, and **Recently approved**. Pending records come from the submission queue; incomplete requirements come from linked player readiness data. Deduplicate by player/contact identity and keep submission history.
- Proposed rule: a pending submission appears in Awaiting approval; after approval, it appears in Recently approved for 14 days from the recorded approval timestamp. If requirements remain missing after that period, show it in Incomplete requirements. Preserve approval/asset indicators so approval never implies full profile readiness.
- Show missing requirements and the appropriate next action. Keep rejected/changes-requested submissions accessible in Player Approvals. Do not delete records when the recent window expires or alter program/payment/progress states.
- **Done when:** view membership, counts and the 14-day boundary are consistent; approval does not bypass CV, highlights, shortlist or payment gates.

## 3. GHL — Clean Up Player Positions

- Audit primary/secondary position field options, stored contact values and exact-match filters. The portal already strips numeric suffixes for display; GHL data still needs reconciliation.
- Prepare a reviewed old-to-new mapping that removes only numeric parenthetical suffixes, preserves meaningful names and merges duplicates. Use the same canonical mapping for labels, saved values and filters.
- Before live changes, export affected values and check workflow dependencies; apply a controlled, retryable migration with a change log and rollback mapping. Preserve field/option identifiers where supported.
- **Done when:** GHL and portal show consistent clean positions, affected contacts retain their positions, and existing position searches still match.

## 4. Update Advanced Filters

- Extend the existing filters rather than rebuild them: Passport Country, inclusive Age range, Partners, Window / Program, Transfermarkt profile, Preferred Countries, Currently Signed with a Club, EU Passport and Non-EU Passport.
- Resolve authoritative Program/Window and partner-assignment sources first. Window is currently disabled and displayed values default to Single; do not treat that fallback as real enrollment data. Derive age from DOB and EU eligibility from all held passports; keep missing data distinct from a negative answer.
- Combine different filters with AND and multiple selections within one filter with OR. Preserve filters in the URL; support Apply/Clear, accurate counts and paging. Replace or explicitly handle the current 1,000-contact filtering cap so results are not silently incomplete.
- **Done when:** the combined example—age 18–23, EU passport, Spain preference, without a club—returns only matching records; unknown DOB/passport/club data is handled explicitly.

## Delivery and decisions

Implement in the order above through Developer; have QA check permissions, view boundaries, migration safety, combined filters, keyboard use, mobile and light/dark themes. Reuse `@fxp/design-system` and FutxPerform tokens. Run relevant tests, typecheck, lint and build.

Before implementation, confirm the proposed 14-day view rules, required readiness checklist, Program/Window ownership, partner source, and how club-signing/unknown passport data is classified. Resolve the existing GHL Customer-type handoff blocker in 0018 before relying on approved-player visibility. Live GHL writes require a separately approved migration execution.

Existing context: [Players management](0009_player_portal_management.md), [Onboarding](0017_public_onboarding_form.md), [Approvals](0018_player_approvals.md). Sources read on 2026-10-22; no application code or live data changed.
