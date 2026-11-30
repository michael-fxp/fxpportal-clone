# Goal: Sign-in sessions

**Status:** Implemented locally; migration applied. All 35 tests, TypeScript, and lint pass. Verified login-history recording in the local browser; filter and pagination behavior covered by tests.

Show the signed-in user's login history in a **Sign in Sessions** card on Settings, matching the reference with shared design-system components.

- Add a separate D1 `sign_in_sessions` table: ID, nullable account ID, location, device/browser, IP address, timestamp, and status (`success` / `failure`). Index account ID and timestamp; keep authentication sessions separate.
- Update login to record successful and failed attempts, including rate-limited attempts. Link known accounts; never store passwords or session tokens, or reveal account existence in login responses.
- Read location/IP from trusted Cloudflare request metadata; derive browser/OS from User-Agent. Show **Unknown** when unavailable.
- Table columns: **Location**, **Device**, **IP Address**, **Time**, **Status**. Newest first, relative time with exact timestamp available, and success/failure indicators.
- Add time filter: **1 hour** (default), **24 hours**, **7 days**, **30 days**; pagination and loading/empty/error states.
- Protect the history API with authentication; return only the current account's records, including failures linked to that account.

**Done when:** Login attempts appear with accurate metadata/status; filters and pagination work; users cannot access another account's history; existing login behavior remains intact.
