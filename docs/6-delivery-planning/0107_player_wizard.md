# Plan: Player portal as a step wizard

Status: 0.3.116, on staging, not merged ( branch `feat/player-wizard`, PR #144).

The contract is GitHub issue #143 and its comment on the notification bell (Spec, Acceptance criteria, Decisions Q1 to Q11). This file records what was built.

## As built

- Design system: `WizardLayout` (top bar with logo, `actions` and the X link; step column with the brand illustration on a soft gradient; content area), `WizardPanel` (heading, description, body, one wide action) and `StepList` (states current, pending, done, locked; below 760px a "Step N of M" bar with a dropdown). Illustration: static `assets/wizard-illustration.svg`, hidden below 760px. New icon `circle-dashed` (Phosphor `CircleDashed`). CSS `styles/wizard-layout.css`. Markup tests `tests/wizard-layout.test.tsx`.
- Step logic: pure `src/lib/player-wizard.ts` with unit tests. Data: `getOwnPlayerDetail` adds `journey` (registration status, video status, the open payment link's provider Pay now URL). No table, no migration, no GHL write, no mail.
- Steps reuse `CvCard` (CV step) and the video forms (`PlayerVideoStepView`, the same `SubmissionForm` and `PlayerVideoDetail`, in the content area instead of a modal). Waiting states show a status panel and no Continue; Continue shows only on a done step.

## Deviations

- Acceptance "a button to `/pay/[token]`": not possible without a schema or flow change. `payment_links` stores only the SHA-256 of the token, so the portal cannot build the link. Step 1 tells the player to use the emailed payment link, and shows Pay now when the sender added a provider payment URL. Needs an owner decision (for example: a signed-in route that issues a fresh link).
- A player with no registration in the portal (onboarded before it) has step 1 done. A GHL highlight video link (from before the portal) marks the video step done, as the board shows it complete.

## Change, 17 Nov 2026: the wizard is on Home

Owner request: "Put the step by step wizard on Home page." The wizard moved from a full-screen page at `/player` to the player's Home at `/player/home`, inside the portal shell. This replaces Q1 (b).

- `WizardLayout` has an `embedded` mode: no top bar, logo or X; no second `main` landmark. The shell holds the notifications bell and My profile (sidebar).
- `/player` redirects to `/player/home` and keeps `?step=` and `?tab=`, so old links, emails and notifications still open the right step. Sign-in and the dashboard send players to Home.
- The slim Home card and the wizard's own top bar are removed. Portal 0.3.111.
- As built now: the wizard is embedded at `/player/home` inside the portal shell; `/player` redirects there and keeps the query; the shell has the bell and My profile. Links in notifications, CV mail and My profile go to `/player/home?step=cv|video`. Step 1 reads the newest payment link's state and says one of: no link yet, pay with the Pay now button below, open the emailed link, the link is no longer valid, or the link has expired. The Receipt row and the review message come from D1 (`files_json`): a fully paid registration without a receipt shows "None on file" and "The team is checking your registration". After a step change, focus moves to the step heading. A valid `?step=` wins over an old profile `?tab=`. Without a valid `?step=` (none, an old `?tab=` or an unknown value) the page writes the shown step into the URL, so a refresh after a CV or video action keeps the step. Activation and password reset send players to `/player/home`. The CV step uses the player's prefilled CV form address. Merged with main; portal 0.3.112.

## Change, 18 Nov 2026: the steps are in the sidebar

Owner request: sidebar shows "FUTXPERFORM", the steps at the top, no Home item, My profile above Settings; the main area shows the forms.

- Players' sidebar: brand text "FUTXPERFORM" (other roles keep "FutXPerform"); the brand opens `/player/home`. Under the brand, the five wizard steps (DS `StepList` with `variant="sidebar"`: always the full list, markers only while the sidebar is collapsed to icons). Then My profile and Settings, pinned to the bottom in that order. No Home item: the brand, the Home crumb and the steps open Home. Admins do not see My profile (nav item flag `hideForAdmin`).
- The layout computes the steps with `getOwnPlayerSteps`: the same gate as Home (`resolveOwnContact`: linked, valid contact, email match, portal-only check) and the same D1 status columns, without the rest of the record. The profile is the D1 contact copy; GHL is read only when a player has no copy, as on Home. A test checks that the sidebar's steps equal Home's for each account state. If the steps cannot be read, the sidebar shows no step list. A shared layout is not re-rendered on in-app navigation, so Home compares its steps with the sidebar's and refreshes once when they differ (not when Home's own read failed).
- A step on Home changes only `?step=` (no page load) and focus goes to the step heading; the step already on screen also focuses its heading. From My profile or Settings a step opens `/player/home?step=<id>` and focus goes to the heading there too. The step tooltip shows only while the sidebar is collapsed to icons. Home is not in the navbar's "Go to page" search any more. Back and Forward also move focus to the heading.
- Main area: `WizardLayout` without `steps` has no step column and no illustration; it shows only the selected step's content and Continue. One `main` landmark (the shell's).
- Below 900px the sidebar is the shell's drawer (Open menu); pressing a step closes it (`data-close-drawer`, handled by `AppShell`). The 760px "Step N of M" dropdown is not used on Home.
- One contact resolve per request: the layout and the page share it (React `cache`, keyed by account id, email and name), so a page load reads the profile once. It is quiet; the page (Home or My profile) logs a refusal once, the layout alone does not. A failed sidebar read (no list) also makes Home refresh once, which brings the list back.
- Owner request, 18 Nov: no card in the main area. Embedded `WizardLayout` has no border, shadow, radius or card background, and no inner padding; the step's content sits on the page.
- Owner request, 18 Nov: the CV upload step has no visible heading, description or "Your CV" title (the heading stays for assistive technology and focus; `WizardPanel` `headerHidden`). The CV progress is in one card and the upload, form or review in a second card (DS `Card`), both full width (`wide`) and left aligned.
- Portal 0.3.113; council round 6 fixes, portal 0.3.114; the card removed, portal 0.3.115; CV step in two cards, portal 0.3.116.

## History

Replaced by the 17 Nov change (above):

- Portal routes: `/player` moved to the `(wizard)` route group (same sign-in checks as `(app)`, no shell). `/player/home` (slim Home: current step, Continue setup, My profile) and `/player/profile` (Overview, Intake, Activity) are in `(app)`. Players' sidebar: Home and My profile. Old `/player?tab=overview|intake|activity` redirects to My profile; `/player/profile?tab=cv|assets|video` redirects to the wizard step.
- Notifications: the existing bell sits in the wizard top bar, directly left of X. Old notification links `/player?tab=video` open the Video highlights step.
