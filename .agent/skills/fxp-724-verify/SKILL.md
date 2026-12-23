---
name: fxp-724-verify
description: Verify issue #724 (a GHL user for each Highlight Editor, used as Owner on video assignment) like a user, on a local server with a loopback GHL stub or on staging. Drives the Users pages with `ardia repl` in the FXP QA profile at desktop and phone width, proves saves after a reload and in D1, runs the named unit tests for the Owner write, and prints a pass/fail row for each of the 11 acceptance criteria with blurred screenshots. Use when asked to verify #724 or to check the GHL user setting on a user page. Refuses production.
---

# fxp-724-verify

Run from the repo root (or the worktree root) with Node 22 and `export TMPDIR=/Volumes/external-ssd/tmp/` on this Mac. Run `pnpm install` first.

```sh
export TMPDIR=/Volumes/external-ssd/tmp/ PATH="$HOME/.local/share/mise/installs/node/22.23.3/bin:$PATH"
node .agent/skills/fxp-724-verify/verify.mjs --out <DIR>                      # local: the whole matrix
node .agent/skills/fxp-724-verify/verify.mjs --out <DIR> --check              # also runs `pnpm run check` (criterion 10)
STAGING_SEED_PASSWORD="$(grep -m1 '^STAGING_SEED_PASSWORD=' <main checkout>/.env | cut -d= -f2-)" \
  node .agent/skills/fxp-724-verify/verify.mjs --target staging --yes --out <DIR>
node .agent/skills/fxp-724-verify/verify.mjs cleanup [--target staging --yes]  # removes the e724verify rows a stopped run left
```

Exit code: 0 every checked row passed, 1 a row failed, 2 a row was skipped, 3 refused. `<DIR>` gets `report.md` and `shots/`. Criterion 11 is always `WAITING` (owner).

## What it starts and touches

- **Local:** its own dev server (a temporary copy of `.agent/skills/fxp-qa/scripts/dev-no-key.sh` with `GHL_API_BASE` on a loopback GHL stub; `GHL_READ_ONLY=true` stays), local D1 only, port 3000 (`--port`). It refuses a port in use and a dotenvx key. It stops the server and the stub at the end.
- **Staging:** the deployed Worker and `portal-db-staging`. Without `--yes` nothing is written and every row that needs a write is skipped. It creates two throwaway editors `e724verify-*` with no password, links one to a real GHL user, clears it and deletes the rows at the end. Staging reads the production GHL location: the portal only reads it here, and every real name and email is blurred in the screenshots.
- **Never:** production (refused), the Personal Ardia profile, the user's own tabs, a GHL write.
- **Browser:** Ardia, profile FXP QA, one tab opened and closed by the run, driven with `ardia repl`. If `ardia windows` exits 2 (or `--no-ardia`), headless Chromium from `apps/portal` runs the same steps and the report says so.

## The contract it checks (do not change the checks to get a pass)

- User page `/users/<id>` of a staff user with the Highlight Editors workspace: a combobox labelled `GHL user`, first option `No GHL user`, then one option `<name> (<email>)` for each GHL user; a user another editor holds reads `<name> (<email>), linked to <editor name>` and can still be picked. Buttons `Save GHL user` and `Clear GHL user`. No such control for other users.
- With nothing saved, the option whose email matches the editor's portal email is pre-selected and the page says `Not saved yet`.
- `GET /api/users/<id>/ghl-users` lists the users; a failed list answers 502 and the page shows `GHL users could not be loaded`.
- `PATCH /api/users/<id>` takes `ghlUserId` (string or null). A taken user answers 409 and the message names the other editor.
- `/users` has a `GHL user` column: the linked user's name for editors, `Not linked` for an editor without one.
- D1: `account.ghl_user_id`, unique where set (migration 0129 or later).
- Unit tests in `apps/portal/tests/editor-ghl-user-724.test.ts`, with names that start `AC4:`, `AC5:`, `AC6:`, `AC7:`, `AC9 permission:`, `AC9 unknown:`, `AC9 duplicate:`, `AC9 null:`, `AC9 dropdown:`.

## Criteria and how each is checked

| AC | Check |
|---|---|
| 1 dropdown only for Highlight Editors | browser: options equal the GHL list for an editor; no control for staff without the workspace |
| 2 email match pre-selected, not stored | browser + D1 (NULL before and after a reload). Staging: local only |
| 3 duplicate refused, names editor A | browser + D1 |
| 4 Owner = saved ID | unit test `AC4:` on a fake GHL and local D1 (GHL writes are production only) |
| 5 fallback to email, warning text | unit test `AC5:` |
| 6 re-queue on save | unit test `AC6:` and, locally, rows seeded in D1 then a Save in the browser |
| 7 reassign order | unit test `AC7:` |
| 8 list fails to load | browser with the stub failing: page opens, message, saved value kept. Local only |
| 9 tests | the `AC9 …` tests exist and pass, with AC4 to AC7 |
| 10 check, version, manual, PLAN_STATUS | files read; `pnpm run check` with `--check` |
| 11 production proof | WAITING for the owner |

Every browser row also needs: no page error, no console error and no response of 400 or more, except the refused duplicate (409) and the failed list load (502). Also checked: the saved user survives a reload and is in D1, Clear sets it to NULL, nothing is stored before Save, and the user page and Users list at 1440 and 390 px do not scroll sideways.

## Gotchas

- Next 16 stops `next dev` under a coding agent to print an upgrade notice. The run starts the server without the agent variables. Never run `next upgrade`.
- The GHL user list is cached 5 minutes in the server. The failed-load step runs first, before any successful load.
- `ardia browse open` and `goto` open tabs in the Personal profile. The run opens its tab with `ardia call apply` and claims it with `ardia browse tab <ref>`.
- Sign-in is limited for each address. The run signs in once.

See `features/README.md` for the journeys.
