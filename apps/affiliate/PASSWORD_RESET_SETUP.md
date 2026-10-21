# Futxperform Affiliate — Password reset patch

This patch adds a secure **Forgot password?** flow to the existing v0.6.0 project.

## What changes

- Adds **Forgot password?** below the sign-in form.
- Sends a one-time password-reset link that expires after 15 minutes.
- Stores only a SHA-256 hash of the reset token in D1.
- Prevents account enumeration by returning the same request message for known and unknown emails.
- Adds a two-minute reset-request cooldown per account.
- Invalidates all active sessions after a successful password reset.
- Uses the existing app-email webhook first, with the already-connected Futxperform Gmail account as a fallback.
- Never displays, emails, or recovers the old password.

## Files in this patch

- `migrations/0009_password_reset.sql`
- `src/lib/auth.js`
- `src/index.js`
- `src/integrations/email.js`
- `public/app.js`
- `public/styles.css`

The JS/CSS files are complete replacements based on the uploaded v0.6.0 project, so preserve these paths when copying them over.

## Apply locally

From the project root:

```bash
npm run db:local
npm run syntax
npm run dev
```

Open the local app, click **Forgot password?**, and request a reset for an active account.

## Email delivery

The patch first uses `OTP_DELIVERY_WEBHOOK_URL` if it is configured. If that is not configured or fails, it attempts to use the existing connected Google/Gmail integration (`gmail.send` scope).

The uploaded local `.dev.vars` has the OTP delivery webhook fields blank, so local reset emails will require either:

1. a configured `OTP_DELIVERY_WEBHOOK_URL` (and optional `OTP_DELIVERY_WEBHOOK_SECRET`), or
2. a working connected Google account / `GOOGLE_ACCESS_TOKEN` for local testing.

Do not put secrets in source control.

## Deploy

After testing locally:

```bash
npm run db:remote
npm run check
npm run deploy
```

Apply the D1 migration before or together with the deployment so the new auth routes can access `password_reset_tokens`.

## Expected user flow

1. Affiliate clicks **Forgot password?**.
2. Affiliate enters the approved email address.
3. App sends a reset link.
4. Affiliate opens the link and chooses a new password (minimum 10 characters).
5. Old sessions are invalidated.
6. Affiliate signs in with the new password.

For convenience, encourage the affiliate to save the new password in a trusted browser/password manager after resetting it.
