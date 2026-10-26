# Plan status

Last updated: 26 Oct 2026. Update the row here whenever a plan is implemented, and keep the plan's own `Status:` line in step.

**Status:** Done = built and checked as the plan describes. Partly = some of it built. Proposed = written, not built. Reference = a brief, checklist or progress log, not something to build.
**In prod:** the code is on `main` and the deploy workflow passed (latest successful deploy: `893867e`, 23 Oct 2026). "Not committed" means it exists only in the working tree.

| Plan | Status | In prod | What is left |
|---|---|---|---|
| 0001 Onboarding design-system extraction | Done | Yes | None |
| 0002 Portal admin QA progress | Reference | n/a | Provider email, wider accessibility and cross-browser checks |
| 0003 Portal admin build plan | Reference | n/a | Superseded by 0006 and 0007 (single player/guardian role dropped) |
| 0004 Six-week delivery timeline | Reference | n/a | CV workflow and advanced filters not started |
| 0005 Design-system React rebuild | Done | Yes | None |
| 0006 Replace Better Auth | Done | Yes | Retire legacy storage |
| 0007 Admin / Staff roles and hub access | Done | Yes | Closer role added by 0026 |
| 0008 Dashboard home and sidebar | Done | Yes | Dashboard figures are still sample data |
| 0009 Player portal management | Partly | Yes | Window and Partners edits; live-GHL check of writes |
| 0010 Settings: change password | Done | Yes | None |
| 0011 Reset user password to default | Done | Yes | None |
| 0012 Sign-in sessions | Done | Yes | None |
| 0013 Dashboard dark mode | Done | Yes | None |
| 0014 Reusable component brochure | Done | Yes | None |
| 0015 Floating table of contents | Done | Yes | None |
| 0016 Players: mark complete and pause | Done | Yes | Not yet run against a live GHL contact |
| 0017 Public onboarding form | Done | Yes | Form is now admin-only (0022); GHL parts replaced by 0018 and 0025 |
| 0018 Player Approvals | Done | Yes | Live-GHL check and the open questions in the plan |
| 0019 Post-onboarding sections | Proposed | No | Everything |
| 0020 Two-source portal tasks (brief) | Reference | n/a | None; produced 0021 |
| 0021 Two-source delivery checklist | Partly | Partly | About 4 subtasks complete; the rest partial, pending or blocked |
| 0022 Admin-only player onboarding | Done | Yes | Drafts still in browser storage; privacy wording is a placeholder |
| 0023 Admin approver setting | Done | Yes | Not checked in a signed-in browser |
| 0024 Closer Management workspace | Proposed | No | Everything; name and defaults to confirm |
| 0025 Approval: update or create the GHL contact | Done | Yes | First real approval is the owner's check; mapping to be trimmed by 0027 |
| 0026 Closer role | Done | No (not committed) | Browser check of the closer flow, production-data check of migration 0011, commit and deploy |
| 0027 Email lookup and trimmed GHL save | Proposed | No | Everything; GHL field name for Parent Email to confirm |

Progress logs kept alongside the plans: `BROCHURE_PROGRESS.md` (0014), `SNOW_UI_PROGRESS.md` (reusable chart, card and dashboard components), `STORYBOOK_PROGRESS.md` (Storybook for the design system, done), `0015_floating_toc_progress.md` (0015).

Also shipped without a numbered plan: Players, Player Approvals and Partners are admin-only now that the Player Management and Affiliates hubs are gone (`893867e`), and the players list retries once and never shows a platform error page (`37d9520`).
