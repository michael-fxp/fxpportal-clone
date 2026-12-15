# Onboarding

Admin or closer registers a player (Onboard Player); the submission goes to Approvals.

## Sub-features

- `onboard-form` player details form on `/onboarding`.
- `onboard-submit` submit → request 200, entry appears in Approvals.

## How to get to it (user POV)

- Sidebar Players → `Onboard Player`, or `/onboarding` (roles admin, closer).

## Driving it with Playwright (unproven)

Preconditions: signed in as admin or closer.

- **Open.** `page.goto("http://localhost:3000/onboarding")`; form visible.
- **Submit.** Fill required fields with `getByLabel`, submit; expect 200 and a confirmation.
- **Proof.** Screenshot of filled form and confirmation; second view `/approvals` lists the player.

## Gotchas

- Submission writes contacts to GHL in key mode: never submit with the key present (SKILL.md Rules). In no-key mode GHL calls hit a dead port and may fail: report a GHL-caused failure as "not checked: external", not as an app FAIL.
