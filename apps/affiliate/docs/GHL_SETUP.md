# HighLevel / GHL Setup

Futxperform Affiliate treats GHL as the CRM source for players and opportunities.

## Required values

Add these to local `.dev.vars` for development and Cloudflare secrets/vars for production:

```text
GHL_ACCESS_TOKEN=
GHL_LOCATION_ID=
GHL_PIPELINE_ID=
GHL_OPEN_STAGE_ID=
GHL_CLOSED_STAGE_ID=
GHL_SIGNED_STAGE_ID=
GHL_LOST_STAGE_ID=
VERIFY_GHL_WEBHOOKS=true
```

Do not commit a live access token.

## Player autocomplete

The calendar player field calls `/api/players/search?q=...`.

When GHL credentials are configured, the Worker queries GHL contact search and mirrors matches into local player records. Without GHL credentials, the field uses the local D1 player mirror, which keeps local UI testing usable.

## Opportunities

The Player Activity → Opportunities tab can create/update/delete portal opportunity records. When configured, create/update syncs to the mapped GHL pipeline/stage IDs.

## Webhooks

Point GHL webhooks to:

```text
https://YOUR-AFFILIATE-DOMAIN/webhooks/ghl
```

Recommended event groups are contact changes and opportunity changes. Keep webhook signature verification enabled in production.

## Data mapping

Keep these stable IDs in the mirror:
- `players.ghl_contact_id`
- `opportunities.ghl_opportunity_id`
- pipeline/stage IDs

Do not use player names as synchronization keys.
