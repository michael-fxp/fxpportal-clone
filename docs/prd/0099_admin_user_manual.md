# Plan: Admin User Manual (section 1: user management)

Status: built, not deployed (15 Nov 2026, branch `feat/0098-admin_user_manual`, portal 0.3.91).

Number note: written as 0098; renumbered to 0099 because plan 0098 (video card modal redesign) merged first and took portal 0.3.90.

New admin-only page with the portal manual, reached from the sidebar. First section: user management per role (admin, staff, closer, player). All manual text in ASD-STE100 Simplified Technical English. No behaviour change; the manual only describes what the code does today.

## Current state

- Sidebar: `apps/portal/src/lib/nav.ts` `GROUPS` + `visible()` + `buildNav()`. Admins see every item (`visible` returns true), so an admin-only item must sit in a group with `adminOnly: true` (pattern: the Users group). `breadcrumbsFor` has one line per path.
- Admin guard pattern: `src/app/(app)/users/layout.tsx` (`session()`, non-admin -> `redirect("/forbidden")`).
- Icons: `apps/shared/design-system/src/components/icons.tsx` (Phosphor via `@phosphor-icons/react/ssr`); no book icon yet.
- No `src/data` folder in the portal yet.
- Facts the manual documents (checked against code, 15 Nov 2026):
  - Roles: `src/lib/hubs.ts` `ROLES` admin, staff, closer, player. `MANAGED_ROLES` (admin, staff, closer) are the roles an admin can pick on invite or edit. Player accounts are never made by hand.
  - Hubs (shown as "Workspace access"): admin has all hubs (locked); closer has only Closers (locked, not stored); player has none; staff pick from Creatives, Recruitment, Highlight Editors, Administration (Closers is not offered to staff). Default for new staff: all staff hubs except Highlight Editors. Staff must have at least one.
  - Create admin/staff/closer: Users > Invite user (`users-page.tsx`, `/users/new`, `POST /api/users`). Account is `invited`, starts with the shared default password shown in the modal, must change it at first sign-in (`/change-password`), then becomes `active`. Duplicate login email is refused (409).
  - Create player: by approval of a registration (plan 0059 / 0067 `inviteApprovedPlayer`), or by GHL import / import by email / Player accounts card (plan 0097). Player gets a password-less `invited` account and an activation link by email; link is single use, valid 24 hours (`INVITE_HOURS`); a new link stops older ones. Player sets own password at `/accept-invite`.
  - Resend invite: list row menu shows "Resend invite" only for invited players (`users-page.tsx`); confirm text says new link, 24 hours. Detail page (`user-detail.tsx`) shows "Resend invitation" and "Revoke invitation" for any invited account. Non-player resend (`api/users/[id]/invitation`) opens a new 7-day invitation row and sends a password reset email to `/accept-invite`. Only `invited` accounts (409 otherwise). Needs email delivery (503 / 422 on staging refusal).
  - Reset to default password: row menu, non-players only; signs user out, forces change at next sign-in, status unchanged.
  - Edit: row "Edit" (name, login email, role, workspace access) and detail page (also Status select, Player Approver switch for active admins). Changing login email sends no email. Changing role or hubs signs the user out. Duplicate email refused.
  - Deactivate: "Disable" (row) / "Disable account" (detail) sets `disabled`, deletes sessions. Re-enable: detail Status select. Revoke invitation: cancels the invite and disables. Revoke sessions: signs out everywhere.
  - Guards: the final active admin cannot be demoted or disabled (409). The last active Player Approver cannot lose the flag without a replacement (409). Acting admin must be active and past the forced password change.
  - Access per role: from `nav.ts` and hubs (admin: everything; staff: items for their hubs, no admin-only items; closer: Closer Dashboard, Onboard Player, My Players, Approvals read-only for own submissions, Settings; player: Home `/player` and Settings).

## Scope

In: `/manual` page + layout guard, sidebar item, breadcrumb, Phosphor book icon in the DS, manual content data for section 1, a reusable DS article component if no existing DS component fits, tests, version bump, README + PLAN_STATUS.
Out: other manual sections, any role/permission/behaviour change (gaps found are listed, not fixed), non-admin manual, search, CMS, translation, production deploy, merge.

## Approach

- Route `src/app/(app)/manual/page.tsx` (server component) + `layout.tsx` copied from `users/layout.tsx` (non-admin -> `/forbidden`). Server enforces access; sidebar hiding is only convenience.
- Nav: new group `{ adminOnly: true, items: [{ label: "User Manual", icon: "book", href: "/manual", adminOnly: true }] }` (placement per Q1). `breadcrumbsFor`: `/manual` -> `[home, { label: "User Manual" }]`. Shows in navbar page search automatically (`searchPages`) for admins only.
- DS: add `book` (Phosphor `BookOpen`) to `icons.tsx`. Content renders with existing DS pieces (`Card`, headings, lists, `Badge` for role names). If a reusable layout is needed, add `ManualArticle` / `ManualSection` to `@fxp/design-system` with a Storybook story; keep app code to data + composition.
- Content: `src/data/manual/user-management.ts`, typed data (`{ id, title, intro, roles: [{ role, create, resendInvite, edit, deactivate, access }] }`), per Q3. Each step a short STE sentence (max 20 words per procedural sentence, active voice, imperative, one instruction per sentence). Role names from `roleLabels`, hub names from `HUBS`, so labels do not drift.
- Tests (`apps/portal/tests`): `manual-nav.test.ts`: admin sees User Manual, staff/closer/player do not; `breadcrumbsFor("/manual")`; `searchPages` excludes it for non-admins. Guard test: layout redirects non-admin to `/forbidden` (same style as existing guard tests). Content test: every role has all five subsections and no empty step; labels match `roleLabels`/`HUBS`. Update DS markup pins if a DS component is added.
- Version 0.3.89 -> 0.3.90 (`apps/portal/package.json`), portal README (pages list), PLAN_STATUS row.

## Risks

- Manual drifts from code. Mitigation: pull labels from `hubs.ts`; content test; "Last checked" date in the page; plan note to update the manual in later user-management plans.
- Known inconsistencies may confuse readers: non-player resend creates a 7-day invitation row but the list confirm copy for players says 24 hours (player path is 24 hours, correct); list "Resend invite" only for players while detail offers it for all invited accounts; Edit role picker lists only admin/staff/closer, also for a player row. Mitigation: per Q4; no code change here.
- Default password in the page: leaks wider if copied. Mitigation: per Q6; page is admin-only, server-guarded.
- Admin-only item in a non-adminOnly group would show to no one else but break grouping intent. Mitigation: own `adminOnly` group + nav test.

## Todo

- [x] DS: `book` icon in `icons.tsx` (+ article component and story if needed)
- [x] `src/data/manual/user-management.ts` in STE (facts above, re-checked)
- [x] `src/app/(app)/manual/layout.tsx` guard + `page.tsx`
- [x] `nav.ts` group + breadcrumb
- [x] Tests: nav, breadcrumb, search, guard, content shape
- [x] Version 0.3.90, README, PLAN_STATUS
- [x] `pnpm run check`

## Acceptance

1. Signed in as admin, the sidebar shows "User Manual" with a book icon; clicking it opens `/manual`.
2. The page title is "User Manual"; breadcrumb reads Dashboard > User Manual.
3. The page has a "User management" section with one part each for Admin, Staff, Closer and Player.
4. Each role part covers: how the account is created or invited, resend invite, edit, deactivate, and what the role can access.
5. Player part says a player account comes from approval or GHL import, never from Invite user, and that the activation link is valid for 24 hours and works once.
6. Admin/staff/closer parts say the account starts with the default password and the user must change it at first sign-in.
7. Staff part lists the workspaces an admin can give, says Highlight Editors is off by default, and says Closers cannot be given to staff.
8. Text follows STE: short sentences, imperative steps, one instruction per step, no "should"/"may" in procedures.
9. Signed in as staff, closer or player, the sidebar has no User Manual item and navbar page search does not find it.
10. Staff, closer or player opening `/manual` directly lands on `/forbidden`.
11. Users page, invite, edit, disable and resend behave exactly as before (no change).
12. Version shown is 0.3.90; `pnpm run check` passes.

## Decisions

| # | Question | Choice | Reason |
|---|---|---|---|
| 1 | Sidebar placement | Own `adminOnly` group directly under Users | Sits with user admin; uses existing adminOnly group pattern; nav test covers it |
| 2 | Route | `/manual` | Short; room for later sections as anchors or subpaths |
| 3 | Content format | Typed TS data in `src/data/manual/` | No new deps; content test can check shape and labels from `hubs.ts` |
| 4 | Gaps and inconsistencies | Document only what exists, phrased per path; gaps listed in this plan for a later fix plan | Keeps "no behaviour change"; manual stays accurate without exposing internal gaps |
| 5 | Staff access detail | One staff part with a short table per workspace | Answers what each workspace opens without four near-duplicate parts |
| 6 | Default password | Do not show the value; refer to the value shown in the Invite user window | Value stays in one place; no wider leak if the manual is copied |
| 7 | In-page table of contents | Later, when a second section exists | One section does not need it |

## To confirm

None; all decided.

## As built

- DS: `book` icon (Phosphor `BookOpen`) in `icons.tsx`. No new DS component: the page uses `Card`, `Badge`, headings, lists and one table.
- Content: `apps/portal/src/data/manual/user-management.ts` (typed, STE). Role labels from `roleLabels`, workspace names and defaults from `STAFF_HUBS` / `DEFAULT_STAFF_HUB_KEYS`. Default password value not shown.
- Route: `src/app/(app)/manual/layout.tsx` (non-admin -> `/forbidden`) and `page.tsx`.
- Nav: own `adminOnly` group under Users; breadcrumb `/manual` -> Dashboard > User Manual.
- Tests: `apps/portal/tests/manual.test.ts` (nav, search, breadcrumb, guard, content shape and STE checks: no should/may/semicolon, sentences of 25 words or fewer, no default password).
- Portal 0.3.91 (0.3.90 was taken by plan 0098). README Roles and access section.
- Gaps documented per path, not fixed (Decision 4): non-player resend opens a 7-day invitation, player link is 24 hours; list "Resend invite" only for invited players, detail page for any invited account; Edit role list has only Admin, Staff, Closer, also on a player row.
