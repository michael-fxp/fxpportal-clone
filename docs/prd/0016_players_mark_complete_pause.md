# Players: mark complete and pause

Status: implemented, with the recommended decisions below. Verified with mocked GHL tests, typecheck, lint and build; **not yet exercised against a live GHL contact** (step 4 in a signed-in browser is still to do, with the risks below in mind). Players table phase 2 (see 0009).


Update (plan 0038, 27 Oct 2026): the page is now **Approved Players** at `/approved-players` (the old `/players` redirects) and its API is `/api/approved-players`; the paths below are historical.

Update (plan 0083 PR B, 9 Nov 2026): **superseded for the writes.** The actions now change the player's status in D1 (`player_contacts`) only, with no GHL tag or Program Status write; a new **activate** action (Onboarding to Active) replaces the `shortlist_completed` tag. Each action reads the status, checks the from-status, and runs one `db.batch` (status UPDATE guarded on the status it read, then the pause and the audit row, guarded on `last_write_id`); a stale status is 409. The GHL preconditions, `planWorkflow` over tags and the cache clearing below are historical. See plan 0083, decision 7.

As built: `POST /api/players/[id]/workflow` (`src/app/api/players/[id]/workflow/route.ts`), logic in `src/server/player-workflow.ts` and `planWorkflow` in `src/lib/players.ts`, GHL writes in `src/server/ghl.ts`, migration `0006_player_pause.sql`, `ConfirmModal` and `ReasonModal` in the design system. Beyond the table below: pausing a completed player is refused (409, renew first); completing a paused player also clears Program Status and closes the pause record; unpause also accepts a player with Program Status Pause but no tag. Each action is repeatable, so retrying after a half-applied call finishes it.

## Goal

An admin or Player Management staff user can mark a player complete, pause them (with a required reason), unpause, and renew a completed player, from the Players table. Each action updates GHL, shows the new state in the right tab straight away, and is audited. Same behaviour as the legacy admin, without its KV overlay.

## Legacy reference

`apps/legacy-admin/backend/portal-worker.js` `teamPlayerWorkflowAction` (`POST /team/api/player/{id}/workflow`, body `{ action, reason? }`); UI in `js/team-players.js` (`runWorkflowAction`, `openPauseModal`). It changes GHL tags through `POST` or `DELETE /contacts/{id}/tags`:

| Action | Precondition | GHL change |
|---|---|---|
| complete | tag `shortlist_completed` | add `program_completed`; remove `program_paused` |
| pause | tag `shortlist_completed`; reason required, max 1000 characters | add `program_paused` |
| unpause | tag `program_paused` | remove `program_paused` |
| renew | tag `program_completed` | remove `program_completed` |

Legacy also keeps the pause reason, start date and history in KV (not in GHL) and sends a team notification. The legacy Paused tab reads the tag `program_paused`.

## Decisions to confirm

1. **Paused source of truth.** The new Paused tab uses GHL custom field Program Status = "Pause", not the `program_paused` tag. Recommended: on pause, write both the tag (legacy compatibility) and Program Status = Pause; on unpause, remove the tag and clear Program Status. The Active tab already excludes Program Status Pause.
2. **Pause reason and history.** No KV in the new portal. Recommended: a D1 table `player_pause (contact_id, reason, started_at, resumed_at, actor)`, which also serves as the audit trail. Show the reason as a tooltip on Paused rows.
3. **Who can act.** Admins and staff with the Player Management hub (same as viewing).

## Steps

1. **Server.** `POST /api/players/[id]/workflow`, body `{ action: complete | pause | unpause | renew, reason? }`. Session, role or hub check, same-origin, zod validation. Load the contact, check the precondition (409 on mismatch), call the GHL tag and field updates (`src/server/ghl.ts`: add `updateTags`, `setProgramStatus`; timeout and retry on 429/5xx; generic error to the client, details in the log). Write the D1 pause row and an `audit_events` entry. Clear the `listPlayers`, `playerCounts` and `playerFacets` caches so the tabs and counts refresh.
2. **UI.** Enable the ✓ and ⏸ buttons by tab: Active shows ✓ and ⏸; Paused shows Unpause; Completed shows Renew; Onboarding stays as is for now. Complete, unpause and renew use the design-system confirm dialog; pause uses a `Modal` with a required reason field (counter, 1000 characters). Buttons show a busy state, errors show inline, and on success the row leaves the tab and counts update. Tooltips replace "coming soon".
3. **Tests.** Mocked GHL fetch: each action's calls and preconditions, 400 without a reason, 401/403, GHL failure leaves no D1 write. Migration test for `player_pause`.
4. **Verify.** Typecheck, lint, tests, build. In a signed-in browser on a test contact: pause, check the Paused tab and counts, unpause, complete, renew; staff with and without the hub. Update the portal README and 0009.

## Out of scope

Window, partners and visibility writes; the Onboarding "shortlist-complete" action and its payment check; partner-list removal on pause; team notifications; the biweekly-responses cleanup.

## Risks

- Writes hit live GHL data and may trigger GHL workflows on tag changes. Test on one contact first and confirm no automation sends messages.
- Tag and Program Status can disagree if one call fails: apply the tag first, then the field, and make the action retry-safe (idempotent).
