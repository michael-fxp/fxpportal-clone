# FUTXPERFORM Gmail CV Review update

Release: `gmail-cv-import-assessment-20260924`

## Changes

1. **CV Review status: For assessment**
   - A player who uploads their own CV and requests assessment now appears as **For assessment**.
   - The Submission column contains an **Open CV** button.
   - Player-uploaded assessment files can be PDF or JPG/JPEG.

2. **CV form status: Form Filled**
   - Players with the GHL CV-form-submitted workflow tag are displayed as **Form Filled** until staff advances the CV to a later review status.
   - Gmail-imported CV submissions also display as **Form Filled**.

3. **Gmail integration for CV submissions**
   - CV Review now includes **Connect Gmail** and **Import Gmail CVs** controls.
   - Gmail access is read-only.
   - The importer matches messages to players by email first and player name second.
   - It extracts the CV/Drive/Docs/PDF/JPG link from the matching email and adds **Open CV** under Submission.
   - Gmail message bodies are not saved in Cloudflare; only the matched link and small metadata are stored.
   - The existing hourly scheduled maintenance imports new CV submissions automatically once Gmail is connected.
   - In Player Portal → Onboarding, the CV Status column now shows an **eye** to open the imported CV link and a **check** to mark the CV complete.

4. **JPG support for player-owned CVs**
   - Player CV upload now accepts PDF and JPG/JPEG.
   - Player Dashboard and Player Profile render JPG CV previews correctly.

## Gmail setup

Read `GMAIL-CV-SETUP.md` before deployment. The minimum secrets are:

```powershell
npx wrangler secret put GMAIL_CLIENT_ID
npx wrangler secret put GMAIL_CLIENT_SECRET
```

Your Google OAuth redirect URI must be:

```text
https://YOUR-PORTAL-DOMAIN/team/api/cv/gmail/oauth/callback
```

After deployment, open **CV Review → Connect Gmail** and sign into the mailbox that receives CV form submissions.

## Deploy

```powershell
npm ci
npm test
npm run check
npx wrangler whoami
npm run deploy
```

Then check `/api/health`. It should show:

```text
gmail-cv-import-assessment-20260924
```
