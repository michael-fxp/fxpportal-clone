# Futxperform Affiliate v0.6.0

A role-based FUTXPERFORM operations portal built for Cloudflare Workers, D1 and R2, with integration points for GoHighLevel (GHL) and the `futxperform@gmail.com` Google account used by Jaden Gasking.

## What changed in v0.6.0

- **Player Activity photos**: Signed and Trial player rows now include a Photos action. Admin/Jaden can upload player photos; authorized Player Activity users can open the photo gallery and view uploaded images. Player photos are stored in R2 and linked to the player record in D1.
- **Player notes stay clean**: Notes remain a dedicated text field. CV, Video and Transfermarkt remain separate columns with their own Go/Copy actions.
- **Persistent personal Notes workspace**: the previous Meetings navigation item is replaced with **Notes** for Admin, Jaden, Staff and Trainee. Each login has its own private scratchpad that auto-saves and persists across days until the user edits or clears it.
- **Payment Reminders**: **Last reminder sent** now reflects the latest successful manual **Send reminder** action performed by Jaden/Admin, rather than scheduled/automatic reminder activity.
- All v0.5 features remain: Signed/Trial player activity, file/link visibility, dashboard attendance controls, 28-day attendance view, trainee dashboard, full-page projects, black FUTXPERFORM design and role-based permissions.

## Jaden Google account

Google Calendar, Meet and Gmail integrations are designed around:

- Name: **Jaden Gasking**
- Google account: **futxperform@gmail.com**

Manual meetings can still be created from **Jaden Calendar** and sixth-week workflows even though the standalone Meetings navigation tab has been removed.

## Roles

### Jaden

Dashboard, Jaden Calendar, 6th-Week Calls, Notes, Payment Reminders, Tasks, Player Activity, Attendance, EOD Reports, Weekly Report, Files & Links and Passwords.

### Admin

System-wide operations plus Jaden/Staff/Trainee preview, Calendar, 6th-Week Calls, Notes, Tasks, Projects, Player Activity, Payments, Attendance, Staff Status, EOD/Weekly reports, Files & Links, Passwords, Access, Audit and Maintenance.

### Staff

Dashboard, Tasks, Projects, Player Activity, Notes, Attendance, EOD/Weekly reports and permitted Files & Links. **No password-vault access.**

### Trainee

Dashboard, Tasks, Projects, Task & Audit History, permitted Files & Links, Weekly Report, Attendance, EOD Reports and Notes. **No password-vault or player access.**

## Seeded access

| Email | Visible role |
|---|---|
| `aydeloreabaquitafxp@gmail.com` | Admin |
| `futxperform@gmail.com` | Jaden |
| `fxpnicoleholandes@gmail.com` | Admin |
| `reynoldfxp@gmail.com` | Staff |
| `yajilie17@gmail.com` | Staff |
| `jaysonalcaydefxp@gmail.com` | Admin |
| `chpecson@gmail.com` | Admin |
| `trainee@demo.futxperform.local` | Trainee demo |

Default local affiliate code: `FUTXPERFORM`.

## Local setup

Use v0.6.0 in a fresh folder rather than copying it over an older build.

```powershell
npm install
Copy-Item .dev.vars.example .dev.vars
npm run db:local
npm run seed:local
npm test
npm run syntax
npm run dev
```

When Wrangler asks to apply migrations, select **Yes** while the prompt is active. Open the `http://127.0.0.1:...` URL printed by Wrangler. For local OTP testing, keep `DEV_SHOW_OTP=true` in `.dev.vars` only during development.

The migration chain in this version is:

```text
0001_initial.sql
0002_operations_refresh.sql
0003_jaden_workflow.sql
0004_visibility_player_attendance.sql
0005_player_photos_personal_notes.sql
```

## Validation

```powershell
npm test
npm run syntax
```

See `docs/VALIDATION.md` and `docs/RELEASE_CHECKLIST.md` before uploading to the client's GitHub account.

## External integration setup

- `docs/GHL_SETUP.md`
- `docs/GOOGLE_SETUP.md`
- `docs/CLOUDFLARE_DEPLOY.md`
- `docs/ROLE_ACCESS.md`
- `docs/RELEASE_CHECKLIST.md`

## Important production rule

Never commit `.dev.vars`, Google OAuth secrets/tokens, GHL tokens, Cloudflare secrets, actual player passwords, session secrets or the password-vault encryption key to GitHub.

## Added admin access

The account `chpecson@gmail.com` is seeded as an Admin. For an existing Cloudflare D1 deployment, run `npm run db:remote` to apply migration `0018_add_chpecson_admin.sql`. Deploy application changes as usual if needed. For a new local database, `npm run db:local` and `npm run seed:local` set up the same account. This only changes the database upon applying the migration/seed; it does not automatically change your deployed service.
