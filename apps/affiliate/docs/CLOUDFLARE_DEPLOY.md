# Cloudflare Deployment

## Services used

- Cloudflare Worker + static assets
- D1 database: `futxperform-affiliate-db`
- R2 bucket: `futxperform-affiliate-files`
- Cron triggers for reminder/report/retention work

v0.3 does **not** require a Durable Object because general instant messaging has been removed.

## Typical deployment order

1. Install dependencies.
2. Authenticate Wrangler.
3. Create the D1 database.
4. Create the R2 bucket.
5. Put the real D1 ID into `wrangler.jsonc`.
6. Add production secrets.
7. Apply migrations remotely.
8. Seed only approved production access records/data.
9. Deploy the Worker.
10. Add a custom domain only after staging QA.

## Production secrets

At minimum review these:

```text
SESSION_SECRET
VAULT_KEY_B64
GHL_ACCESS_TOKEN
GOOGLE_CLIENT_ID
GOOGLE_CLIENT_SECRET
OTP_DELIVERY_WEBHOOK_SECRET
```

Do not commit them to GitHub.

## Recommended rollout

```text
local VS Code
  -> Cloudflare staging workers.dev
  -> connect test GHL / test Google
  -> role-by-role QA
  -> client review
  -> client GitHub
  -> production custom domain
```

Before deployment run:

```bash
npm test
npm run syntax
npm run check
```
