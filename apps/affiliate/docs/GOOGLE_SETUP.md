# Google Calendar / Meet / Gmail Setup

The portal includes a server-side OAuth connection flow for the Futxperform Google account.

## Intended account

Default login hint and default meeting attendee:

```text
futxperform@gmail.com
```

The account owner must explicitly authorize the app. Do not put a personal Google password into the password vault as a substitute for OAuth.

## Google Cloud project

Create an OAuth 2.0 Web application and configure redirect URIs.

Local:

```text
http://localhost:8787/oauth/google/callback
```

Production example:

```text
https://affiliate.futxperform.com/oauth/google/callback
```

Add to `.dev.vars` locally:

```text
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_LOGIN_HINT=futxperform@gmail.com
GOOGLE_CALENDAR_ID=primary
```

In production, store the client secret as a Cloudflare secret.

## Connect from the portal

Jaden/Admin can use the **Connect Jaden Google (futxperform@gmail.com)** button. The Worker requests offline access and stores encrypted token data in D1 so scheduled jobs can refresh access without the user being online.

## Meeting behavior

The calendar form asks for:
- Player (autocomplete from GHL/local mirror)
- Player email
- Futxperform email, default `futxperform@gmail.com`
- Meeting type
- Start date and time
- Player meeting timezone

The backend derives a 60-minute end time, creates the Calendar event, requests a Google Meet conference, and sends Calendar attendee updates when Google is connected.

Without a connected Google account, local development returns a demo Meet URL so frontend testing can continue.

## Reminder email behavior

6th-week and payment Send Reminder actions first try Gmail using the connected Google account. GHL can remain a fallback provider if configured.

Editable templates are stored in D1 (`email_templates`).
