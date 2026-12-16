# Player home

A player's own hub: home, check-in, market, membership, messages, opportunities, profile.

## Sub-features

- `player-home` `/player/home`.
- `player-checkin` `/player/check-in`.
- `player-profile` `/player/profile`.

## How to get to it (user POV)

- Sign in as a player → lands on `/player/home`; nav to the others.

## Driving it with Playwright (unproven)

Preconditions: a player account. Fresh DB has none; create via onboarding + approval, or the repo's `verify:launch-seed`. Say which in the report.

- **Open.** Sign in as the player; URL `/player/home`.
- **Proof.** Screenshot per sub-page visited.

## Gotchas

- An admin opening `/player/*` is not the player's view; sign in as the player.
- Payment pages (`/player/payment`) call Airwallex: not checked in no-key mode.
