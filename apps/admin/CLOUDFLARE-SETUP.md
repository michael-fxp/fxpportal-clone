# Futxperform Portal — Production Setup

This guide turns the ZIP into the live portal. Complete the HighLevel setup first, then Cloudflare storage, secrets, Access, and deployment.

> **Wrangler requirement:** use Wrangler 4.20+ because this project uses array-based `assets.run_worker_first` routing.

## 1. HighLevel / GHL private integration

Create a **Private Integration** for the Futxperform sub-account/location and grant only the scopes this portal needs:

- `contacts.readonly` — find players and load profiles
- `contacts.write` — let staff updates write mapped fields back to GHL
- `locations/customFields.readonly` — resolve GHL custom-field IDs by name
- `conversations/message.write` — send the player one-time login email

Record:

- the **Private Integration Token**
- the **Location / Sub-account ID**

### Real-time GHL → portal updates

The Worker exposes `POST /api/webhooks/ghl`. When GHL sends a contact event, the Worker fetches that contact immediately and updates the Cloudflare KV player cache. The Team Players page then reads the updated cache every 10 seconds while it is visible, so direct GHL edits no longer wait for the hourly reconciliation job or a manual refresh.

Supported contact events are `ContactCreate`, `ContactUpdate`, `ContactTagUpdate`, and `ContactDelete`. This covers the contact fields, custom fields, tags, workflow states, partner assignment, payment/CV/video/shortlist values, and other player data that this portal derives from the contact.

**Preferred: signed HighLevel webhook subscription**

If your HighLevel app supports webhook subscriptions, subscribe those four contact events to:

```text
https://YOUR_PORTAL_DOMAIN/api/webhooks/ghl
```

The Worker verifies HighLevel's current `X-GHL-Signature` (Ed25519) before accepting the event. HighLevel recommends the current Ed25519 signature and documents `X-WH-Signature` as legacy/deprecated.

**Fallback: GHL Workflow custom webhook**

If you are using a GHL Workflow webhook instead of a signed app subscription, create a long random secret and save it as a Worker secret:

```bash
openssl rand -hex 32
npx wrangler secret put GHL_WEBHOOK_SECRET
```

Send the webhook to the same URL and add this request header:

```text
X-FXP-Webhook-Secret: YOUR_SECRET
```

Send JSON containing the event type, location ID, and contact ID. For example:

```json
{
  "type": "ContactUpdate",
  "locationId": "YOUR_GHL_LOCATION_ID",
  "contactId": "THE_CHANGED_CONTACT_ID"
}
```

Use GHL's field picker/merge values for the location and contact IDs. Configure the workflow trigger(s) so this request fires for every GHL change you need reflected in the portal.

### GHL custom fields

The Worker resolves fields by display name, so IDs do not need to be hardcoded.

**Required built-in contact setting:**

- `Contact Type` — eligible players must have the value configured by `REQUIRED_CONTACT_TYPE` (default `Customer`). This is HighLevel's built-in contact field, not a custom field.

**Recommended portal mappings:**

- `Partner Access`
- `Payment Status`
- `CV Status`
- `CV URL`
- `Video Status`
- `Video URL`
- `Shortlist Status`
- `Player Availability`
- `Google Drive Folder`
- `Player Position`
- `Visa Status`
- `Passport Region`
- `Passport Country`
- `TM URL` or `Transfermarkt URL`

For partner filtering, put the partner display name in `Partner Access`, for example `Cedric`. Multiple partners may be separated by commas, semicolons, or pipes.

## 2. Install and authenticate Wrangler

From the project folder:

```bash
npm install
npx wrangler login
```

## 3. Create Cloudflare KV

```bash
npx wrangler kv namespace create PORTAL_KV
```

Copy the returned namespace ID into `wrangler.jsonc`:

```json
"kv_namespaces": [
  { "binding": "PORTAL_KV", "id": "YOUR_REAL_KV_NAMESPACE_ID" }
]
```

## 4. Create the private R2 bucket

```bash
npx wrangler r2 bucket create futxperform-portal-files
```

The included `wrangler.jsonc` already binds that bucket as `PORTAL_FILES`. This bucket stores private finished CVs, player-uploaded own CVs, and payment receipt/proof files. Keep the bucket private; access is served only through permission-checked Worker routes.

## 5. Add Worker secrets

Set these with Wrangler. Do not place their real values in `wrangler.jsonc` or commit them.

```bash
npx wrangler secret put GHL_PRIVATE_TOKEN
npx wrangler secret put GHL_LOCATION_ID
npx wrangler secret put SESSION_SECRET
# Only needed for the Workflow custom-webhook fallback described above:
npx wrangler secret put GHL_WEBHOOK_SECRET
```

For `SESSION_SECRET`, generate a long random value, for example locally:

```bash
openssl rand -base64 48
```

Optional: if your GHL email setup requires an explicit sender address, add:

```bash
npx wrangler secret put OTP_FROM_EMAIL
```

If omitted, the Worker lets HighLevel use the location's configured/default email sender.

## 6. Configure Cloudflare Access for staff

Create a **Self-hosted** Access application for the team area.

Example protected path:

```text
portal.futxperform.com/team/*
```

Create an **Allow** policy for the staff identities you want to use. The included Worker also checks the `TEAM_EMAILS` setting as defense in depth.

After creating the Access app, copy its **Application Audience (AUD) tag** into:

```json
"ACCESS_TEAM_AUD": "YOUR_REAL_TEAM_AUD"
```

Update `TEAM_EMAILS` in `wrangler.jsonc` to the final comma-separated staff emails.

## 7. Configure Cloudflare Access for partners

Create a second **Self-hosted** Access application for:

```text
portal.futxperform.com/partner/*
```

Use an Allow policy that permits only your partner identities. The Worker additionally requires the authenticated email to end in `@futxperform.com`.

Copy this application's Audience (AUD) tag into:

```json
"ACCESS_PARTNER_AUD": "YOUR_REAL_PARTNER_AUD"
```

Set the Zero Trust team domain in `wrangler.jsonc`:

```json
"ACCESS_TEAM_DOMAIN": "YOUR-TEAM.cloudflareaccess.com"
```

The Worker verifies the `Cf-Access-Jwt-Assertion` signature, issuer, expiry, and expected AUD before returning staff or partner data.

### Important: how staff/partner passwords work

Cloudflare Access is the gate in front of the portal, but the **identity provider (IdP)** owns user credentials/passwords.

If you want to personally create and control passwords for addresses such as:

```text
cedric@futxperform.com
alex@futxperform.com
```

create those identities in the IdP you connect to Access (for example Google Workspace, Microsoft Entra ID, or another OIDC/SAML IdP). Access then authenticates those identities and applies your policies.

Do **not** protect `/player/*` with Access. Players use the custom GHL passwordless flow and should not consume Access seats.

## 8. Partner naming convention

The portal resolves a partner name in this order:

1. If the staff Partner Portal record has an exact matching login email, its configured partner name is used.
2. Otherwise the local part is converted to a display name. For example `cedric@futxperform.com` becomes `Cedric`, and `john.smith@futxperform.com` becomes `John Smith`.

The resulting name must match the player's GHL `Partner Access` value for that player to appear in the partner portal.

## 9. Player login behavior

The live player flow is:

1. Player enters email on `/login.html`.
2. Worker performs an exact GHL contact email search.
3. Worker requires the built-in GHL `Contact Type = Customer` (or the value configured in `REQUIRED_CONTACT_TYPE`).
4. Worker sends a 6-digit code and magic link through GHL Conversations email.
5. Code/link expires after 10 minutes and has an attempt limit.
6. Successful verification creates a signed `HttpOnly; Secure; SameSite=Lax` cookie for 12 hours.
7. `/api/player/bootstrap` rechecks the GHL contact and eligibility, then returns only that player's profile and player-owned records.

The request endpoint always returns a generic response so it does not reveal whether an arbitrary email exists in GHL.

To use a different GHL Contact Type, change the non-secret Wrangler variable:

```json
"REQUIRED_CONTACT_TYPE": "Customer"
```

## 10. Set the production domain

Deploy the Worker, then add a Worker **Custom Domain** such as:

```text
portal.futxperform.com
```

Make sure the same hostname/path values are used in the two Access applications.

## 11. Validate before launch

Run:

```bash
npm test
npm run check
```

Then deploy:

```bash
npm run deploy
```

After deployment, visit:

```text
https://portal.futxperform.com/api/config-check
```

The response should show all required items as configured. It returns booleans only; it never returns secret values.

Then perform these launch checks:

- Contact with `Contact Type = Customer` receives the GHL login email and can sign in.
- Non-customer/nonexistent contact receives only the generic login response and no session.
- Logged-in player can see only their own name/profile/data.
- Staff route redirects to Access and staff can load all eligible player contacts.
- Partner route redirects to Access and partner sees only players whose `Partner Access` includes that partner.
- Team CV upload is readable by the correct player but not by another player.
- Logout clears the player session; Access logout ends staff/partner Access session.

## 12. Data ownership summary

| Data | Source / storage |
|---|---|
| Player email, name, phone | GHL |
| Contact Type and Program Status | GHL (Contact Type controls portal eligibility) |
| Partner Access | GHL / staff mapped updates |
| Payment, CV, Video, Shortlist, availability, links | GHL mapped fields plus portal overlay where applicable |
| Opportunities, portal messages, call slots, check-ins | Cloudflare KV |
| OTP challenges and rate-limit counters | Cloudflare KV |
| Finished CV PDFs | private Cloudflare R2 |
| Player browser session | signed HttpOnly cookie |
| Staff/partner browser session | Cloudflare Access |

## Automatic CV storage cleanup

Finished CV PDFs are stored privately in R2 only while they are needed. When a GHL contact has the tag `shortlist_complete`, the Worker removes `finished-cv:<contactId>` from R2, clears the stored PDF metadata, and the player frontend stops loading/showing the PDF. A Cron Trigger runs hourly (at minute 17) to catch newly tagged contacts even if nobody opens the portal; normal player/team bootstrap also performs the cleanup. Re-uploading a finished CV for a contact already tagged `shortlist_complete` is blocked.

This keeps the R2 10 GB free storage allowance focused on active players rather than retaining completed-shortlist CVs.

## Real-time Player ↔ Partner Messaging

This build includes real-time private group chats using **Cloudflare Durable Objects + WebSocket Hibernation**.

### How rooms are created

A room is derived automatically from the existing player-to-partner assignment. If a GHL player has `Partner Access = Cedric`, the portal exposes one private room for that player and Cedric. If the player has two assigned partners, the player sees two separate rooms; partners never share a room with each other.

Players authenticate with their signed player session. Partners authenticate with Cloudflare Access. Every WebSocket upgrade is re-authorized by the parent Worker before it is routed to the Durable Object.

### Durable Object binding

`wrangler.jsonc` already contains:

- `CHAT_ROOMS` Durable Object binding
- `ChatRoom` SQLite class
- the initial SQLite Durable Object migration

No separate chat database is required. Deploy with Wrangler and Cloudflare creates the Durable Object namespace/class as part of the Worker deployment.

### Message history and real-time behavior

- Each player-partner room has its own SQLite-backed Durable Object.
- A hibernating WebSocket stays connected without keeping JavaScript compute active while idle.
- Messages are persisted before they are broadcast.
- The most recent 150 messages are loaded when the room opens.
- Typing and presence events are real-time and are not stored.
- Automatic messages are stored in the same room and shown as `Futxperform` system messages.

## Custom automatic chat messages

Open `/team/message-automations.html` as an authorized staff/admin account. This page configures system messages; staff are **not participants** in player-partner chats.

You can configure up to 50 rules. Each rule has:

- Enabled / disabled
- Rule name
- Trigger type
- Trigger value
- Exact message text

Supported triggers:

1. **GHL tag is present** — recommended when GHL workflows are the source of truth. Examples: `cv_ready`, `profile_complete`, `shortlist_complete`.
2. **Player status field equals** — CV Status, Video Status, Shortlist Status, Program Status, Payment Status, or Availability.

Supported message placeholders:

- `{{player_name}}`
- `{{partner_name}}`
- `{{cv_status}}`
- `{{video_status}}`
- `{{shortlist_status}}`
- `{{program_status}}`
- `{{payment_status}}`

Example:

`Hi {{player_name}}, your CV is ready. Your assigned partner {{partner_name}} can now review your profile.`

The default `cv_ready` and `profile_complete` examples are intentionally **disabled** until you confirm the exact GHL tags/statuses you want to use.

### When automation rules run

- A player portal bootstrap evaluates applicable rules.
- A staff/admin portal status update evaluates applicable rules immediately.
- The existing hourly scheduled maintenance scan also evaluates rules, so tags applied directly in GHL can generate messages without the player needing to open the portal first.

Every automation uses a unique per-player/per-partner identifier stored in the chat room, preventing the same rule from posting repeatedly to the same conversation.


## Partner identity privacy in player messaging

- Staff must set a **Country represented** value for each partner in Admin Portal → Partner Portal.
- Player chat APIs and screens never return/display the partner name or login email. Players see only the represented country (for example, **Spain representative**).
- Player WebSocket URLs use an HMAC-derived opaque room token instead of a partner name.
- Chat history and typing events are redacted server-side for player sockets, including historical messages that may contain a partner sender name.
- Staff retain full partner identity and player profiles. Partners retain full read-only profiles for players assigned to their account.
