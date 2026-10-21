# Futxperform Payment Reminders → GHL “Paid in Full”

This patch adds a **Fully paid** button to each unpaid row on **Payment Reminders**.

When clicked and confirmed, the server:

1. Finds the player's GHL contact (uses the saved GHL contact ID; if missing, it tries an exact email match in GHL).
2. Finds the GHL **Payment Status** contact custom field.
3. Updates that GHL field to the exact dropdown value **Paid in Full**.
4. Only after the GHL update succeeds, changes the local Futxperform payment status to `paid`.
5. Clears the promised-payment date and stops future automatic payment reminders for that schedule.
6. Writes an audit entry (`payment.paid_in_full`).

## Files to replace

Copy these files into the same paths in your existing project:

- `public/app.js`
- `src/index.js`
- `src/integrations/ghl.js`
- `.dev.vars.example` (optional; this only documents the optional field-ID setting)

No database migration is required for this patch.

## GHL custom field

The patch auto-detects a **contact** custom field named exactly `Payment Status` and writes the value:

`Paid in Full`

This matches the dropdown option shown in your GHL screenshot.

Optional: if auto-detection ever fails, set the field's GHL custom-field ID as a Worker secret/variable named:

`GHL_PAYMENT_STATUS_FIELD_ID`

The app still requires the existing `GHL_ACCESS_TOKEN` and `GHL_LOCATION_ID` configuration.

## Test locally

```powershell
npm run syntax
npm run dev
```

Open Payment Reminders, use a test player that exists in GHL, click **Fully paid**, and confirm. Then open that contact in GHL and verify **Payment Information → Payment Status** now says **Paid in Full**.

## Deploy

```powershell
npm run check
npm run deploy
```

There is no `db:remote` step for this patch because it adds no migration.
