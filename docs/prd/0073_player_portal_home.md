# Plan: Player Portal Home and guardian settings

Status: built, not deployed (portal 0.3.17). QA browser check still to do.

Later change: plan 0091 (`0091_player_cv_tab_video_board.md`, portal 0.3.75) replaced the player's Assets tab with CV Upload and Video Highlights tabs; `?tab=assets` opens CV Upload.

After a player sets their password, Home shows their own Player Detail page (the owner's "Player 360"; the name appears nowhere else in the repo, so it is read as plan 0068's page). The sidebar has Home and Settings.
Players aged 16 or under manage their guardian in Settings; older players see it disabled. This opens a staff page to a new audience and adds the portal's first player-owned write.

Branch `feat/0073-player_portal_home`. Size large.

## Current state

- **Landing:** players set a password at `/accept-invite`. `src/server/account-auth.ts:156-159` answers `redirectTo: "/player"` and `src/components/reset-password-form.tsx` follows it. `(app)/page.tsx:14` also sends players to `/player`. Players do not use the default password (`src/server/reset-default-password.ts`), so no redirect changes. `(app)/player/page.tsx` is a placeholder.
- **Player Detail:** `(app)/players/[id]/page.tsx` and `api/players/[id]/route.ts` are admin only. `src/server/player-detail.ts` (`getPlayerDetail`, by GHL contact ID), `src/lib/player-detail.ts`, `src/components/player-detail.tsx` (a client component, so everything passed to it reaches the browser).
- **Staff-only content in that page:**
  - Back to Players link; disabled Send Message and Edit.
  - Next Action: admin wording and `/approvals` links (`nextActionFor`).
  - Assigned Staff: `closer.name` falls back to the submitter's email.
  - Activity: "Registration submitted by <closer or email>"; "Paused: <reason>" (`activityFrom`; an empty reason already gives "Paused").
  - `pause.reason` in the data, though the page does not render it.
  - Opportunities: the partner list. Badge: raw Program Status, or "Not in a list" (`programBadge`).
  - Payments tab: `PaymentsCard` calls a closer route that answers 403 to a player.
- **Mixed records:** `getPlayerDetail` reads every submission with that contact ID or the contact's email. Approval stores a contact found through the guardian's email (`findContact` in `src/server/player-approvals.ts`), and that record "may be the guardian's own or a sibling's" (`src/server/onboarding-ghl.ts`). `matchedBy` is not stored. Such a contact keeps its own email, because `buildContact` sends no email for it.
- **Account to contact:** `onboarding_submissions.player_account_id` (migration 0018, set in `inviteApprovedPlayer`) and `ghl_contact_id` (required when approved, migration 0008). The account has no contact ID.
- **Sidebar:** `src/lib/nav.ts`. A player gets only Settings. `visible` returns true for admins on every item, so a player-only item needs a `hideForAdmin` group. `breadcrumbsFor` already receives the role (`portal-shell.tsx:26`). Icon `home` (Phosphor `House`) is in the design-system map.
- **Settings:** `(app)/settings/page.tsx`, shared by all roles, no GHL read, no guardian UI.
- **Guardian data:**
  - `guardian_contacts` (name, email, phone, relationship, all NOT NULL; one per profile) and `player_profiles` (`user_id` unique, `date_of_birth` NOT NULL): migration 0001, kept by 0018, unused in `src`. Checked by applying all migrations: the foreign key points at `account` and an insert works.
  - `answers_json.parentName` and `guardianEmail`, kept only when `respondentRole` is `guardian` (`src/lib/onboarding.ts:121-126`). A player-submitted registration has no guardian data.
  - GHL Parent Email: written at approval only, for guardians. Parent Name is never sent.
- **Age:** GHL `dateOfBirth` through `ageFrom` (UTC) and `birthDate` (`src/lib/players.ts`). The onboarding form does not collect it and approval does not write it, so **a contact created by approval has no date of birth until someone adds it in GHL**. The share of contacts with one was not measured.
- **Staging:** `GHL_READ_ONLY` skips writes and `createContact` returns a fake `skipped-` ID. `playerContact` answers undefined for an unknown ID (GHL 400 or 404), so a staging-approved player has no 360. `GHL_API_BASE` works only for localhost (`localBaseUrl`).
- **Tests that pin this:** `tests/player-access.test.ts` (player nav equals `["Settings"]`; every non-public API route gives a player 403, with `OWN_ACCOUNT` as the exception list), `tests/dashboard.test.ts`, `tests/player-detail-ui.test.ts`, `tests/player-detail-api.test.ts`.

## Scope

**In**

- Player-safe Player Detail as Home at `/player`.
- Sidebar Home and Settings for players; Home in the breadcrumb.
- Guardian card in Settings for players, with the age rule enforced on the server.
- One new player API route. Tests, README, `PLAN_STATUS.md`, portal version bump.
- One read-only Guardian row on the admin Player Detail (`/players/<id>`), the only admin page change (decision 7).

**Out**

- Guardian login or access, inviting guardians by email (spec section 13).
- Enabling Send Message or Edit; real Documents or Social Media content.
- The onboarding checklist home (spec section 8); the invite and activation flow.
- Closer and `/approvals` pages. Admin pages, except the one Guardian row above.
- A tool to relink a submission to another contact; production release.

## Approach

Written for the owner's answers in **Decisions**.

**Defaults, no decision needed**

- URL stays `/player` (smallest; the redirects already point there). Sidebar label and root breadcrumb read Home.
- Age uses `ageFrom` (UTC), the same value as the page's header, so the page never shows one age and applies another. Near a birthday this can differ from Manila by up to 8 hours.
- Cutoff is one named constant, `GUARDIAN_MAX_AGE = 16`, in `src/lib/guardian.ts`.

**Own record (server only)**

- New `getOwnPlayerDetail(config, database, account)` in `src/server/player-detail.ts`. It takes the session's account and never a URL or client ID.
- Contact: newest submission where `player_account_id = account.id`. `getPlayer` loads it. The contact's email must equal the account email, ignoring case.
- Result: `ready` with the detail, or `not_linked`, `not_ready` (not found or not the required contact type) or `mismatch`. Each logs an event name only.
- D1 rows are limited to submissions with this `player_account_id`, not all rows for the contact, so a sibling's registration on a shared contact never shows.
- Share the composition with `getPlayerDetail` by extracting it. Apart from the Guardian row (decision 7), admin output does not change; the existing tests prove it.
- New pure `toPlayerView` in `src/lib/player-detail.ts`, applied on the server:
  - `partners` empty, `pause` null, staff name from `account.name` only (never the email).
  - Activity without "by <name>", and pauses with an empty reason.
  - Badge shown only when the player is in a list; raw Program Status is not sent.
- New `playerNextAction` in player words, with no links to staff pages:
  - Payment owed: "Payment outstanding", "Contact the FutXPerform team if you have questions."
  - CV or video missing: "<item> missing", "Send it to the FutXPerform team."
  - Otherwise: "No pending action", "Nothing is needed from you right now."

**Home page**

- `(app)/player/page.tsx` keeps its role check and calls `getOwnPlayerDetail`.
- `PlayerDetailView` gets an `audience` prop, default `"admin"`, so admin markup and `tests/player-detail-ui.test.ts` stay as they are, apart from the Guardian row.
- For `"player"`: no back link, no Send Message or Edit, tabs Overview, Assets, Activity. `?tab=` with any other value shows Overview. Assigned Staff stays; Payment Status stays as one row. `useCrumbTitle` is not called, so the crumb stays Home.
- `ready` false: `page-title` plus `Card`, "Your profile is being set up", with the existing contact-the-team sentence. GHL failure: `Alert` tone error with `GhlError.message`. Layout and sidebar always render.

**Sidebar (`src/lib/nav.ts`)**

- New first group: `{ hideForAdmin: true, items: [{ label: "Home", icon: "home", href: "/player", roles: ["player"] }] }`.
- `breadcrumbsFor`: `home` becomes `{ label: "Home", href: "/player" }` when the role is `player`; `/player` gives `[{ label: "Home" }]`. Other roles do not change.

**Guardian rule (`src/lib/guardian.ts`, pure)**

- `guardianAccess(age)` gives `eligible` (0 to 16), `over_age` (17 and up) or `unknown` (null).
- `guardianSchema` (zod, strict): name, email (`emailOk`), phone (`validatePhone`), relationship (`Parent`, `Legal guardian`, `Other`). All required.

**Guardian data (`src/server/guardian.ts`), no migration**

- Read: `guardian_contacts` through `player_profiles.user_id = account.id`.
- Prefill: when no row exists and the newest linked submission has `respondentRole = guardian`, `parentName` and `guardianEmail` fill the form. Nothing is stored until Save.
- Save, one D1 batch:
  - Upsert `player_profiles`, with `date_of_birth` from GHL at that moment.
  - Upsert `guardian_contacts`.
  - Insert `audit_events` with action `player.guardian_saved` and empty metadata (no names or addresses).
- Eligibility always comes from the live GHL date, never from the stored copy.
- No GHL write, no email.

**API: `PUT /api/player/guardian`**

- Copy `api/players/[id]/workflow/route.ts`: `requireSameOrigin`, session, active status, `mustChangePassword` refused, `cache-control: no-store`.
- Role must be `player`. Contact and age are resolved on the server. `over_age` or `unknown` answers 403 and writes nothing. GHL failure answers its `GhlError` status and writes nothing.
- A body with extra fields, such as a contact or account ID, answers 400.
- Add `/^player\/guardian\//` to `OWN_ACCOUNT` in the scan test.

**Settings**

- For the player role only, `settings/page.tsx` renders `src/components/guardian-card.tsx` as the first card. Other roles make no new read and see the same page.
- Reuses `Card`, `FormField`, `Input`, `PhoneField`, `Button`, `Alert` (under the Save button).
- `eligible`: form. `over_age`: fields disabled, saved values shown, "Guardian details can be managed by players aged 16 or under." `unknown`: fields disabled, "We do not have your date of birth yet. Contact the FutXPerform team to add it."
- If GHL or the contact fails, only this card shows an error; the rest of Settings works.

**Admin row (decision 7)**

- `getPlayerDetail` adds `guardian`, found through the submission's `player_account_id`. Player Information gets one read-only Guardian row on `/players/<id>`, and `GET /api/players/<id>` carries it.

**Tests**

- `tests/player-detail-player.test.ts` (new, real local D1, GHL stub):
  - Two accounts see only their own record; a mismatched email gives `mismatch` and no detail.
  - A sibling's submission on the same contact stays out of the result.
  - Serialized output has no seeded pause reason, partner name or submitter email.
- `tests/player-guardian-api.test.ts` (new): ages 15, 16, 17 and missing date; admin, staff, closer and signed out refused; cross-origin 403; extra fields 400; GHL down writes nothing; audit row has no values; the stub saw no GHL write.
- `tests/player-access.test.ts`: nav equals `["Home", "Settings"]`, the exception added, `/players/[id]` rule kept.
- `tests/dashboard.test.ts`: player breadcrumbs; admin, staff and closer nav and crumbs unchanged.
- `tests/player-detail-ui.test.ts`: player markup has no back link, buttons or hidden tabs.
- Browser QA runs locally with a small GHL stub on localhost through `GHL_API_BASE`, because a staging-approved player has a fake contact.

**Docs:** `apps/portal/README.md` (roles paragraph at the top, a new Player Portal section), this plan's As built, `PLAN_STATUS.md`, portal version bump.

## Risks

- **A player sees someone else's data.** Mitigation: contact from the session only, the email check, D1 rows by `player_account_id`, and filtering on the server, tested on serialized output.
- **Minors are the likeliest to fail the email check.** A guardian's registration matched through the guardian's email links to a contact with the guardian's address. That player sees "being set up" and a disabled guardian card, with no in-portal fix because relinking is out of scope. Mitigation: the `player_home_contact_mismatch` log; the owner may want a follow-up.
- **Guardian card disabled for new players.** Approval does not write a date of birth, so the card stays disabled until someone fills it in GHL. The first players may all see this. The owner needs a way to get the date into GHL.
- **Shared login email.** A parent using one email for two children has one account (`account.email` is unique). Newest submission wins, and the other child is not reachable.
- **GHL and D1 differ.** With D1 only, GHL Parent Email can go stale. The rule goes in the README.
- **Age boundary.** A player turning 17 loses edit on the next load, up to 8 hours off Manila time. A guardian saved earlier stays.
- **Page load.** Home and a player's Settings each read GHL (10-second timeout, retries). Other roles' Settings make no new call, and a failure stays inside the card.
- **Testing rule.** Nothing here writes to GHL or sends mail.
- **Spec conflict.** Section 13 calls parent involvement mandatory for ages 17 to 20 and says access should not be fixed to one age. It describes parent access, not this contact record; the owner kept the cutoff at 16 (decision 6).

## Todo

- [x] `lib/guardian.ts`: `GUARDIAN_MAX_AGE`, `guardianAccess`, schema.
- [x] `lib/player-detail.ts`: `toPlayerView`, `playerNextAction`.
- [x] `server/player-detail.ts`: extract composition, `getOwnPlayerDetail`.
- [x] `lib/nav.ts`: Home group, player breadcrumbs.
- [x] `components/player-detail.tsx`: `audience` prop; `(app)/player/page.tsx`: Home and its fallbacks.
- [x] `server/guardian.ts`; `api/player/guardian/route.ts`.
- [x] `components/guardian-card.tsx`; `settings/page.tsx`.
- [x] Admin Guardian row.
- [x] Tests as listed; update `player-access` and `dashboard`.
- [x] README, portal version bump, `PLAN_STATUS.md`, As built.
- [x] `pnpm run check`.
- [ ] Browser check with `fxp-qa`: QA's step.

## Acceptance

Each uses a test player whose contact is served by a local GHL stub.

1. A player opening their activation link and setting a password lands on `/player` showing their own name, position and age in the Player Detail header.
2. The sidebar shows exactly Home and Settings. The breadcrumb reads Home on `/player` and Home › Settings on `/settings`; Home links to `/player`.
3. Home shows tabs Overview, Assets and Activity only. `/player?tab=payments` shows Overview.
4. Home has no Back to Players link, no Send Message, no Edit, no partner list and no link to `/approvals`.
5. A paused player sees "Paused" and never the reason, in the page or in the page's HTML and data payload. The submitter's email appears nowhere; Assigned Staff shows a real name or "Not recorded".
6. Next Action uses player wording and offers no button to a staff page.
7. Player A cannot reach player B's record. Changing the URL or query has no effect; `/players/<B's id>` redirects to `/forbidden`; `/api/players/<B's id>` answers 403.
8. A player whose linked contact has a different email (for example the guardian's) sees "Your profile is being set up" and none of that contact's data.
9. With no linked submission, or a contact not of the required type, Home shows the same message. With GHL down, Home shows an error. In all three cases the sidebar and Settings work.
10. Settings for a 15-year-old and a 16-year-old: the Guardian card is enabled. Saving valid details shows a success alert under Save, and they are still there after reload.
11. A registration submitted by a guardian prefills name and email for a player with no saved guardian. The player can change them.
12. Invalid email, invalid phone or an empty field shows an error under Save and stores nothing.
13. A 17-year-old sees the Guardian card greyed with the age reason, and any saved values read only. Password, theme and sign-in history still work.
14. A player with no date of birth sees the card greyed with the "contact the team" message.
15. `PUT /api/player/guardian` as a 17-year-old or a player with no date answers 403 and changes nothing. Admin, staff and closer get 403; signed out gets 401; a request from another origin gets 403; a body with a contact ID gets 400.
16. An admin opening that player's `/players/<id>` sees a read-only Guardian row with the saved values. Everything else on the page is as before.
17. Unchanged: admin, staff and closer sidebars, breadcrumbs and Settings; `/approvals`; closer pages; the activation flow. Saving a guardian changes no GHL contact and sends no email; the stub log shows only reads.

## As built

Built 5 Nov 2026, portal 0.3.17, no migration. As planned, with these details the plan left open:

- **`src/server/own-contact.ts` (new):** `resolveOwnContact`, shared by Home and the guardian code. `CONTACT_ID` moved there and is still exported from `server/player-detail.ts`. This avoids an import cycle, since `server/player-detail.ts` also reads the guardian.
- **D1 rows on Home** are limited to `player_account_id` and also the contact, one step tighter than the plan: with a shared login across two contacts, the older child's rows stay out too.
- **`toPlayerView`** takes the composed detail plus the raw activity input and rebuilds the activity, because the name and reason are already inside the finished titles. It also sends `submission: null` (no page part on Home uses it) and treats a submitter account name containing `@` as Not recorded.
- **Phone:** one `phone` field in the API, the full number with its calling code, as `guardian_contacts` has one column. `splitPhone` turns it back into country and number for `PhoneField`; a shared calling code opens on its main country (+1 is United States), which changes only the flag. The form opens on Philippines.
- **Relationship** uses the design-system `Dropdown`, the portal's control for a fixed list; the plan's list of reused components did not name one.
- **`PhoneField`** (design system): the country button is now disabled along with the input. A one-attribute change, so the disabled card has no working control.
- **A player with no usable contact** (`not_linked`, `not_ready`, `mismatch`) sees the card disabled with its saved values, if any, and an error alert saying the profile is being set up, not the date-of-birth message. The API answers 403 for them. Prefill shows only when the card is enabled.
- **`useCrumbTitle`** is a hook, so it cannot be skipped by audience: a player's page passes an empty title, which leaves the crumb at Home.
- **Admin test updates:** the Guardian row and the `guardian` key are the only changes to `tests/player-detail-ui.test.ts` and `tests/player-detail-api.test.ts`.
- **No Playwright spec:** the plan lists none. `e2e/` runs against production with real accounts, and these checks need a local GHL stub, which is QA's browser step.

## Decisions

Owner's answers, 5 Nov 2026. All are the recommended option.

| # | Question | Decision | Note |
|---|---|---|---|
| 1 | Home tabs | Overview, Assets, Activity | Payment status stays as one Overview row; no new payment route |
| 2 | Staff, pause | Staff name, plain Paused | A real name or "Not recorded", never an email; no pause reason |
| 3 | Contact link | Submission link, email check | Newest linked submission; no migration. A minor linked through a guardian's email gets no 360 until fixed |
| 4 | No 360 state | Message, Settings works | "Your profile is being set up"; an error alert when GHL is down |
| 5 | Missing DOB | Disabled until on file | Card greyed, says to contact the team. New contacts have no date until someone fills it in GHL |
| 6 | Over 16 | Greyed with reason, cutoff 16 | A saved guardian stays visible read only at 17; the rest of Settings works |
| 7 | Data store | D1, admin read row | Existing tables, no migration, no GHL write. The owner accepted one read-only Guardian row on the admin Player Detail as the only admin page change. GHL Parent Email can go stale |
| 8 | Manage rules | One, add and edit | All four fields required to save, having a guardian optional; no remove; saves at once with an audit entry, no review, no email. A parent's registration prefills the form |

## To confirm

None; all answered.
