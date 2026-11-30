# Plan: Welcome Pack delivery

Status: Built, not deployed (27 Nov 2026, branch `feat/307-welcome-pack`, portal 0.70.0, migration 0076).

The contract is GitHub issue #307: the Technical Writer's acceptance criteria and the owner and Senior Developer decisions D1 to D5. Where this plan and the issue differ, the issue wins.

## What changes

- One Welcome Pack PDF, uploaded by an admin in Settings (`welcomePack.manage`, admins only). Each upload is a new version (`welcome_pack_versions`); the newest is the current one. Old versions and their files stay. Preview and Download for admins only (`GET /api/welcome-pack/[id]`).
- The file is in PORTAL_FILES (private R2) at `welcome-pack/<versionId>.pdf`. The public `/welcome/` route serves only `welcome/<32 hex>.pdf`, so it cannot serve these.
- At Funds received, the player's "You're in" and the parent's "You're in" carry the current pack as the attachment `FUTXPERFORM-Welcome-Pack.pdf`. The payer's copy and the WhatsApp request carry no pack and no link. The welcome step no longer calls the welcome-pdf Worker's `/generate`.
- At most one automatic pack per recipient per registration (`welcome_pack_sends`, partial unique index on `(submission_id, recipient)` for kinds other than `resend`). A retry never sends a second pack. The second payment sends nothing (`welcome_sent_at` is already stamped).
- A parent invited after Funds received gets the pack on the set-password email (`kind = 'parent_invite'`). A parent who already has a login gets the short Welcome Pack email once (D4).
- Admins resend the pack to the player or the parent from the registration (`POST /api/approvals/[id]/welcome-pack/resend`), after Funds received. A `resend` row and a `welcome_pack_resent` event.
- Activity log: source `welcome_pack` ("Welcome Pack v<label> uploaded", `/activity` only); plan events `welcome_pack_missing` and `welcome_pack_resent`.

## When the pack is missing

- No version uploaded (D2): the emails go at once without the pack. Settings shows "No Welcome Pack uploaded".
- A version whose file cannot be read: the emails wait. The `welcomes` job (every 15 minutes) retries, and a try that only waited for the pack does not count toward `WELCOME_MAX_ATTEMPTS`. From 60 minutes after Funds received the emails go without the pack.
- Either way: a `missing` row per recipient, one `welcome_pack_missing` event, and a portal notification "Welcome Pack not attached for <player>" to every active admin (D3). The registration shows "Welcome Pack not attached" with the Resend buttons.

## Not in this plan

- D1: `/generate`, its template, `/welcome/[file]` and `lib/welcome-link.ts` stay. The legacy approval email (`inviteApprovedPlayer`) still uses `/generate`. Remove them in a follow-up after 30 days.
- D2: the real v1.0 file is not committed and there is no seed script. The owner uploads it in Settings on staging and production after the deploy.
- D3: Lore gets the alert once Lore has a portal account.
- D5: no backfill for players who paid before the release; admins use Resend on request.

## Deploy

1. Apply migration `0076_welcome_pack.sql` (staging, then production).
2. Deploy the portal.
3. An admin opens Settings, Welcome Pack, and uploads "FXP Welcome Pack.pdf" as version 1.0 (staging, then production). Until then welcomes go without the pack and admins are told.
