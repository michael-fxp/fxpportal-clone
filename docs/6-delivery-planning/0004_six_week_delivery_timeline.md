# Six-week delivery timeline — one developer

Target: **1 full-time developer · 30 days · 6 weeks**. Monday–Friday; holidays/leave extend dates. Six-week pilot, dependent on verified existing auth, APIs, components and generators. Previous full implementation estimate: 45 days; this plan narrows implementation depth, not a validated reduction in effort. No spare contingency.

Scope: [Portal Construction](https://docs.google.com/document/d/1m0I15Zif4G3VDHY-NGladEHJVCTADUEoP23UuIm7uWk/edit) onboarding/player-management/CV updates + [internal AI matching](../1-operations-and-portal-specs/fxp-portal-specs.md).

## Feature Timeline

Weekly allocations are target timeboxes, not guaranteed effort caps. Exceeding a timebox requires scope/date revision.

| Feature | Included Work | Target Window |
| --- | --- | --- |
| Platform validation | Confirm existing auth/APIs, Cloudflare bindings, staging deployment | Week 1 |
| Dashboard rework in Next.js | Port core admin shell/roster using existing components; reuse permissions/API logic | Week 1 |
| Onboarding form + GHL | Connect existing form, player/guardian fields, contact upsert, existing private proof/payment path | Week 2 |
| Pending onboarding approvals | Reuse approval interface; count/list, approve/reject/request changes, audit trail | Week 2 |
| Incomplete onboarding groups | Incomplete / awaiting approval / recently approved; two-week recent view | Week 3 |
| GHL position cleanup | Approved mapping; remove parenthetical numbers; verify existing records | Week 3 |
| Advanced filters | Combine passport, age, partner, program, TM, preferences, signed status, EU/non-EU using existing fields | Week 3 |
| Visa information move | Move existing visa UI into individual profile | Week 3 |
| CV workflow + DOB fix | Reuse generator/sending; auto review queue, four statuses, View CV, approve/revise, DOB tracing | Week 4 |
| AI match engine — internal pilot | Existing structured request intake; deterministic filters; Workers AI ranking/reasons; small agreed evaluation set | Week 5 |
| QA, fixes, release | Integrated flows, permissions, sync, CV/DOB, AI acceptance, limited migration, rollback/handover | Week 6 |
| **Total** | **Sequential pilot delivery** | **6 weeks** |

## Milestones 1–6

Milestones group feature estimates; no additional allocation.

| Milestone | Scope | Completion Check | Schedule |
| --- | --- | --- | --- |
| 1 — Foundation and Dashboard | Validation (1 day), Next.js dashboard (4 days) | Existing auth/APIs pass audit; staging dashboard/roster usable with correct access | Days 1–5 · Week 1 |
| 2 — Onboarding and Approvals | Onboarding/GHL (3 days), approvals (2 days) | Test contact create/update; private evidence; admin decisions and audit trail working | Days 6–10 · Week 2 |
| 3 — Player Management | Groups (1 day), positions (1 day), filters (2 days), visa move (1 day) | Groups distinct; position values consistent; combined filters correct; visa inside profile | Days 11–15 · Week 3 |
| 4 — CV Workflow | Queue, statuses, generator/sending integration, DOB fix | View/edit/send/approve/revise works; generated CV retains DOB | Days 16–20 · Week 4 |
| 5 — Internal AI Matching | Structured matching and AI ranking pilot | Agreed staff-scored examples pass; reasons/missing data shown; output staff-only | Days 21–25 · Week 5 |
| 6 — QA and Release | UAT, fixes, migration checks, release, handover | Acceptance checks pass; no unresolved release blockers; rollback/handover ready | Days 26–30 · Week 6 |
| **Total** | **One developer** | **Conditional six-week pilot** | **6 weeks** |

## Delivery Conditions

- Day 1 checkpoint: verify reusable auth, APIs, GHL mappings, approval controls, CV generator/sending and deployment. Any failed dependency triggers re-estimation; no backend rewrite included.
- Dashboard: core admin views only; existing player screens retained. No full visual redesign or all-role Next.js migration.
- Onboarding: existing payment verification and upload services reused. New closer portal, commissions, invoice automation, custom installments and provider reconciliation excluded.
- AI: internal prototype/pilot only; existing structured intake, agreed rules, small staff-scored test set supplied before week 5. No new request portal, broad free-text extraction, semantic search infrastructure, model training or automated selection. Further evaluation/tuning may require follow-up work.
- Coach-facing shortlists, anonymization workflow, full partner portal, new chat and guardian accounts excluded.
- CV: existing editor/template/email path reused. DOB timebox assumes localized defect; deeper migration/template issues trigger scope/date review.
- Feature checks included; final QA week 6. No contingency beyond QA allocation. Unfinished features must be explicitly deferred or date extended; never release failed acceptance checks to preserve schedule.
