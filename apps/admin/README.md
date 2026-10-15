# Futxperform Portal — Cloudflare + HighLevel

This is the deployable Futxperform Team, Player, and Partner portal built from the approved demo UI.

> **Wrangler requirement:** use Wrangler 4.20+ because this project uses array-based `assets.run_worker_first` routing.

## Authentication model

- **Players:** custom passwordless login handled by the Cloudflare Worker. The player enters their email, the Worker searches the Futxperform HighLevel (GHL) sub-account, requires the built-in GHL Contact Type configured by `REQUIRED_CONTACT_TYPE` (default `Customer`), sends a one-time code + magic link through HighLevel email, then creates a signed HttpOnly session cookie. Player bootstrap data is scoped to that GHL contact only.
- **Staff:** Cloudflare Access protects `/team/*`. The Worker also verifies the Access JWT and can enforce the `TEAM_EMAILS` allowlist.
- **Partners:** Cloudflare Access protects `/partner/*`. The Worker requires an authenticated `@futxperform.com` identity and returns only players assigned to that partner.

Players are intentionally **not** Cloudflare Access users, so player logins do not consume Cloudflare Zero Trust user seats.

## Storage

- **GHL:** source of truth for contact identity and mapped CRM fields such as Program Status, Payment Status, Partner Access, CV/Video/Shortlist status, availability, and links.
- **Cloudflare KV (`PORTAL_KV`):** OTP challenges, rate-limit counters, portal workflow state, opportunities, messages, bookings, and per-player portal overlays.
- **Cloudflare R2 (`PORTAL_FILES`):** private portal files including Futxperform-produced CV PDFs, player-uploaded own CVs, and player payment receipts/proof. Player file access is restricted to their own contact ID; staff can review files; assigned partners can read CV PDFs only (never payment receipts).
- **Cloudflare Static Assets:** serves the approved HTML/CSS/JS frontend from the same Worker deployment.

## Start here

Read **[CLOUDFLARE-SETUP.md](./CLOUDFLARE-SETUP.md)** before deploying. It contains the exact resource creation commands, GHL scopes/custom fields, Access application setup, secrets, and deployment checklist.

## Local commands

```bash
npm install
npm test
npm run dev
```

`npm test` runs a mocked end-to-end player authentication smoke test covering GHL eligibility, OTP email dispatch, signed session creation, and player-only bootstrap scoping.

## Production endpoints

- `GET /api/health`
- `GET /api/config-check`
- `POST /api/auth/player/request`
- `POST /api/auth/player/verify`
- `GET /api/auth/player/verify?token=...`
- `POST /api/auth/player/logout`
- `GET /api/player/bootstrap`
- `POST /api/player/sync`
- `GET /team/api/bootstrap`
- `POST /team/api/sync`
- `PATCH /team/api/player/:contactId`
- `PUT|GET|DELETE /team/api/files/:key`
- `PUT|GET /api/player/files/:key` (player-owned CV and payment-proof uploads; own files only)
- `GET /partner/api/bootstrap`
- `GET /partner/api/files/:key` (assigned-player CV PDFs only)

## Notes

- `REQUIRED_CONTACT_TYPE` is the sole player eligibility rule; it defaults to the built-in GHL Contact Type `Customer` and comparison is case-insensitive.
- The staff/partner bootstrap currently requests up to `GHL_PAGE_LIMIT` contacts (default `100`) per load. If the player database grows beyond that, add cursor pagination before relying on the list as exhaustive.
- `docs/LEGACY-DEMO-WORKFLOW.md` and `backend/legacy/` are retained only as reference from the original approved demo. They are not deployed.

## Player-owned CVs, video links, and payment proof

- A player can upload their own CV PDF and either request Futxperform assessment or use it directly on their profile. The PDF remains private in R2.
- A player can submit an existing video link and either request assessment or use it directly on their profile.
- Assigned partners can open an approved/selected player CV through a permission-checked partner file route. Payment proof is never exposed to partner routes.
- Players can upload payment proof as PDF/JPG/PNG/WebP. Admin Payments shows pending receipts for manual review; marking a receipt received does not automatically mark the account fully paid.
- The programme includes one video edit. Revision requests made after a video has been marked complete are treated as a new video edit and may be charged separately.

## Automatic CV storage cleanup

Finished CV PDFs are stored privately in R2 only while they are needed. When a GHL contact has the tag `shortlist_complete`, the Worker removes `finished-cv:<contactId>` from R2, clears the stored PDF metadata, and the player frontend stops loading/showing the PDF. A Cron Trigger runs hourly (at minute 17) to catch newly tagged contacts even if nobody opens the portal; normal player/team bootstrap also performs the cleanup. Re-uploading a finished CV for a contact already tagged `shortlist_complete` is blocked.

This keeps the R2 10 GB free storage allowance focused on active players rather than retaining completed-shortlist CVs.

### Real-time messaging

The portal now includes player ↔ partner real-time group chat. See `CLOUDFLARE-SETUP.md` for the `CHAT_ROOMS` Durable Object architecture, WebSocket routes, privacy model, and customizable message automations.


## Partner identity privacy in player messaging

- Staff must set a **Country represented** value for each partner in Admin Portal → Partner Portal.
- Player chat APIs and screens never return/display the partner name or login email. Players see only the represented country (for example, **Spain representative**).
- Player WebSocket URLs use an HMAC-derived opaque room token instead of a partner name.
- Chat history and typing events are redacted server-side for player sockets, including historical messages that may contain a partner sender name.
- Staff retain full partner identity and player profiles. Partners retain full read-only profiles for players assigned to their account.

## Payments management

The Admin Portal includes a **Payments** tab directly below **Player Portal**. Players currently shown in the Player Portal **Onboarding** workflow are included automatically. Staff can also use **Add Player** to search Go High Level by name, email, or phone and add a GHL contact to the Payments list without changing that contact's GHL Contact Type. A separate Payments search filters the current list by player details and notes.

The **Paid**, **Remaining**, Payments-only **Notes**, and **Follow-up / Reminder** date values are entered manually and stored in the portal KV ledger. **Player Notes** uses the same GHL `Payment Notes` field used by the Onboarding view, so edits from Payments are available in Onboarding on the next refresh. Onboarding `Payment Status` is read-only and reflects the synchronized payment status rather than being manually editable from the Onboarding table.

**Mark Fully Paid** updates the GHL `Payment Status` field to `Fully paid`, sets the portal payment overlay to the same status, and sets the Payments-page Remaining amount to `0`, so Player Portal sees the updated payment status on its next load. The **Remove** action only removes a contact from the Payments view; it does not delete or modify the Player Portal/GHL contact, and it is unavailable once a player is fully paid. Contacts tagged `Shortlist_complete` or `Shortlist_completed` in GHL are excluded from Payments and cannot be re-added while the tag remains.
