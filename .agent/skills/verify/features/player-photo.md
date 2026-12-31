# Profile photo and the fallbacks

The player portal shows the player's own profile photo. Without one, the round avatars show initials and the trading-card face shows the gold silhouette. No screen of the player portal draws a Lorelei face (#906). Clubs and partners never see this photo: they see the CV photo.

## Sub-features

- `photo-fallbacks` initials beside the greeting on the live Home and in the staff header; the silhouette on the pre-live face (Messages, Settings).
- `photo-change` Add photo, Change and Remove in the Profile photo row on Me. Remove asks first. The old file leaves storage.
- `photo-refused` another type, a file over 10 MB and a file that is not a whole image (a cut-off one too): the reason shows under the button and nothing is saved.
- `photo-guardian` a guardian does the same for the child on screen.
- `photo-readonly` a Completed player sees the photo with no buttons; the route answers 409.
- `photo-access` the photo's address answers the player, their guardians and staff who can open that player's page (`playerPageProfile`, on a contact that is the player's own). A signed-out visitor and a partner get 401, everyone else gets 403.
- `photo-clubs` the club card on Me, the share page, the CV, the partner pages and the Opportunity Bank never hold it.
- `photo-anonymise` Anonymise player deletes the file.
- `photo-sweep` the 15-minute cron (`/api/payment-flow/cron`, `sweepPlayerPhotos`) deletes the files nothing points to after an hour, and every file of a disabled account. Its count is `photosSwept`. The walk runs it for a disabled account; the hour is proven in `tests/player-photo-906.test.ts`.
- `closer-avatar` the closer in the contacts card: the photo, else initials.

## How to get to it (user POV)

- Player or guardian: Me (`/player/profile`), the Profile photo row above Settings.
- Staff: Player Detail (`/players/<contact>`), the header. Staff with only a hub have a page without that header.
- Admin: Privacy requests (`/privacy-requests`), Anonymise player.

## Driving it with Playwright

Preconditions: a fresh `launch.mjs`.

- **All sub-features.** Run `walks/player-photo.mjs`. It draws its pictures, adds its accounts by SQL, reads the local file store after each change, prints one PASS or FAIL line per check with the acceptance criterion of #906, and removes its rows and files.
- **By hand.** `getByRole("button", { name: "Add photo" })`, `"Change profile photo"` and `"Remove profile photo"`. The first two open a file chooser.
- **Second view.** `SELECT image FROM account WHERE id = '<account>'` and the keys under `player-photos/<account>/`.

Status: proven locally on 2026-12-31 with its walk.

## Gotchas

- A player whose contact is not a `skipped-` one needs GHL: without the key, Home and Me say "Player data is unavailable".
- Me's own face ("How clubs see you", when the full card could not be built) always keeps the silhouette, also with a profile photo.
- After a removal `account.image` holds `removed:<random>`, not NULL: each write leaves a new value, so an upload on its way at that moment is refused.
- The staff header shows the photo only on the player's own contact: by login link or, with none, by the email the page shows (read from GHL when D1 has no copy). A registration on the contact proves nothing: it can be matched to a sibling's contact (#722).
- Rows removed by SQL leave their files in the local store. The walk deletes them.
