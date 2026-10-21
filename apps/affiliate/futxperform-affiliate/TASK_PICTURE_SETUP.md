# Futxperform Task Picture + 14-Day Retention

This patch adds an optional picture to **Post a task**.

## What it does

- Adds an optional image picker when a task is posted.
- Accepts image files up to 8 MB.
- Stores the image in the existing Cloudflare R2 `FILES` bucket.
- Shows **View picture** on the Tasks page and an image preview inside Task Notes.
- Keeps the image while the task is active.
- When the task is marked **Done** (or Cancelled), starts a 14-day retention period.
- The hourly Cloudflare cron deletes expired task pictures from R2 and removes their metadata from D1.
- The task record/history itself continues to follow the existing 90-day closed-task history policy.
- If a closed task is reopened before the image is deleted, the purge date is cleared.

## Files in this patch

Copy these into the same locations in your existing project, replacing the matching files:

- `public/app.js`
- `src/index.js`
- `src/jobs/scheduler.js`

Add this new migration:

- `migrations/0010_task_photos.sql`

No change to `public/styles.css` is required, so your sidebar font-size changes are not overwritten.

## Apply

From your VS Code terminal in the project root:

```powershell
npm run db:local
npm run syntax
npm run dev
```

Test **Tasks > Post task**, choose a picture, and post it. Confirm **View picture** works.

Stop local dev with `Ctrl + C`, then apply to production:

```powershell
npm run db:remote
npm run check
npm run deploy
```

Apply `db:remote` before deploy so the `task_photos` table exists when the new Worker code starts receiving requests.

## Production test

1. Post a temporary task with a small JPG/PNG/WEBP.
2. Confirm **View picture** opens it.
3. Open **Notes** and confirm the picture preview appears.
4. Mark the task **Done**.
5. Confirm the Tasks page shows an `available until` date about 14 days later.

The hourly cron performs actual deletion after the retention date. Since it runs hourly, the picture is retained for at least 14 days and may remain for up to roughly one extra hour before cleanup.

## Validation performed

- Project JavaScript syntax checker: passed (14 JavaScript files).
- Full D1 migration chain `0001` through `0010`: applied successfully in SQLite validation.
- Task-photo retention SQL was checked for setting a 14-day purge date and clearing it when a task is reopened.

`npm run check` could not complete in the patch-building environment because Wrangler was not installed there; run it on your project machine before deployment.
