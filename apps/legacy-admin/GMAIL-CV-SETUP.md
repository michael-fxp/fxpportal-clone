# Gmail CV Review connection

This update lets **Player Management → CV Review** import CV-form submission links from the Gmail mailbox that receives your CV form notifications.

## What the importer does

- Uses the Gmail API with **read-only** access.
- Searches the full Gmail inbox for CV-review notification messages using `GMAIL_CV_QUERY`, paging through all matching results up to the configured safety limit.
- Reads the `Player:` / `Player Name:` line and matches it exactly to a portal player name. Email-address and full-message name matching remain as fallbacks.
- Prioritizes the FUTXPERFORM **prefilled CV editor** link from the email, with CV/Google Drive/Google Docs/PDF/JPG links as fallbacks.
- Stores only the matched link and small message metadata in Cloudflare KV. It does **not** store the Gmail message body.
- Shows the player as **Form Filled** in CV Review and adds an **Open CV** button in the Submission column.
- Runs automatically during the existing hourly scheduled maintenance after Gmail has been connected. Staff can also click **Import Gmail CVs** at any time.

## 1. Create a Google OAuth web client

In Google Cloud Console:

1. Create or choose the Google Cloud project used by FUTXPERFORM.
2. Enable the **Gmail API**.
3. Configure the OAuth consent screen.
4. Add this Gmail scope:
   `https://www.googleapis.com/auth/gmail.readonly`
5. Create an OAuth 2.0 Client ID with application type **Web application**.
6. Add this Authorized redirect URI:
   `https://YOUR-PORTAL-DOMAIN/team/api/cv/gmail/oauth/callback`
7. Copy the OAuth Client ID and Client Secret.

If the OAuth app is still in testing mode, add the Gmail account that receives the CV submissions as a test user.

## 2. Add the Cloudflare secrets

From the project root:

```powershell
npx wrangler secret put GMAIL_CLIENT_ID
npx wrangler secret put GMAIL_CLIENT_SECRET
```

Paste the Google values when Wrangler asks for them.

You do **not** need to create a Gmail refresh token manually. The CV Review page has a **Connect Gmail** button that completes OAuth and stores the resulting refresh token privately in the existing `PORTAL_KV` namespace.

## 3. Deploy

```powershell
npm ci
npm test
npm run check
npx wrangler whoami
npm run deploy
```

## 4. Connect the Gmail mailbox

After deployment:

1. Open **Player Management → CV Review**.
2. Click **Connect Gmail**.
3. Sign in to the Gmail account that receives the player CV form submissions.
4. Approve read-only Gmail access.
5. You will return to CV Review.
6. Click **Import Gmail CVs** for the first import.

After that, the existing Cloudflare hourly scheduled task also checks Gmail automatically.

## Gmail search query

The default query in `wrangler.jsonc` searches the full inbox without a date restriction:

```text
in:inbox {subject:"Football CV ready for review" subject:"CV ready for review"}
```

If the real CV submission emails use a specific subject or sender, make this query more exact. For example:

```text
newer_than:365d subject:"FUTXPERFORM CV Submission"
```

or:

```text
newer_than:365d from:forms-receipts-noreply@google.com "FUTXPERFORM"
```

Then redeploy.

## Optional fixed refresh-token setup

If you prefer to provision the refresh token yourself instead of using the Connect Gmail button, set:

```powershell
npx wrangler secret put GMAIL_REFRESH_TOKEN
```

When this secret exists, it takes precedence over the OAuth connection saved in KV.

## CV Review statuses

- Player uploads their own CV for assessment → **For assessment** + **Open CV**.
- Player completes the FUTXPERFORM CV form → **Form Filled**.
- Once Gmail imports the matching message → the Submission column shows **Open CV** and opens the CV/link contained in the email.
- More advanced statuses such as **Under review**, **Changes required**, and **Approved** continue to take precedence.

## Player-uploaded CV file types

Players can now submit their own CV as:

- PDF
- JPG / JPEG

The existing 15 MB limit remains.
