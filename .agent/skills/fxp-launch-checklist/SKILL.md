---
name: fxp-launch-checklist
description: Build or refresh the "Launch Checklist, Beta and Production" Lark doc from the real state of main, GitHub and the live health checks, and write it into Lark through the Helium browser. Use when someone says "fxp-launch-checklist", "refresh the launch checklist", "are we ready for beta" or "are we ready for production". It reports only; it never releases, deploys or changes settings.
---

# Launch checklist

Issue #332 holds the decisions. The doc lives in the Lark wiki space **Portal**, next to the Homepage:

- Doc: https://njpyo4dzugy8.jp.larksuite.com/wiki/PTGvw16stinHc9kBXKGjqcNYpDb
- Homepage (has one "Launch readiness" link to it): https://njpyo4dzugy8.jp.larksuite.com/wiki/TJpdwaC4FiWO1hk46r1jy68ip7e

## Rules

- Report only. Do not release, deploy, run migrations, change env or secrets, write to GHL, or edit Lark Base.
- Never put a secret value, token or personal email address in the doc. Env rows say only "set" or "not set".
- Never overwrite what a person changed in Lark (see 3).
- Temporary scripts and backups go in `$TMPDIR/launch-checklist/`, never in the repo. Delete the scripts at the end; keep the backup until the user is happy.
- If Helium is not reachable on `localhost:9222`, stop and tell the user. Do not switch to the Lark API without the user's yes.

## 1. Gather facts (read only)

Use `origin/main` after `git fetch origin main`.

| Source | What to read |
|---|---|
| `gh issue view 280` | The launch feature list, P1 and P2 items, and the post-launch items 35 to 39 |
| `gh issue view <n> --json state,closedAt` | The state of each issue the doc names |
| `apps/portal/package.json` | The version on main |
| `gh release list` | The newest staging pre-release and production release |
| `curl -s https://portal-staging.futxperform1.workers.dev/api/health` and `https://portal-production.futxperform1.workers.dev/api/health` | Ready, version and environment. GET only |
| `apps/portal/.env.production`, `apps/portal/.env.staging` (and the other apps' env files) | Key names only: `grep -v '^#' <file> \| cut -d= -f1`. Never decrypt. Count plain values that are not `encrypted:` (only `DOTENV_PUBLIC_KEY_*` may be plain) |
| `git ls-tree -r --name-only origin/main` | No `.env`, `.env.local` or `.env.keys` is tracked |
| `apps/portal/README.md` "Deployment and operations" | The release order and the safety steps |

Keys to check in production (set or not set): `GHL_READ_ONLY` (must be not set), `GHL_PRIVATE_TOKEN`, `GHL_LOCATION_ID`, `RESEND_MAIL_FROM`, `LETTER_MAIL_FROM`, `AIRWALLEX_CLIENT_ID`, `AIRWALLEX_API_KEY`, `SUPPORT_WHATSAPP`, `ZOHO_BOOKS_ENABLED` and the `ZOHO_BOOKS_*` keys in `src/server/zoho-books.ts`. If the code reads a new key that staging has and production does not, add a row for it.

Items that need a person or a dashboard (Cloudflare R2 rules, the Resend domain, GHL scopes, Payment settings, Player Approver, staff accounts, owner content) get the status **Not verified** until a person sets them in Lark.

## 2. Build the content

One HTML fragment, in this order:

1. A line: checked date (DD/MM/YYYY), main commit and version, staging and production versions with ready state, "Built by: fxp-launch-checklist (issue #332)".
2. **Gate summary** table: Gate, Done, Blocking, Total, Go / No-go. Beta counts rows with gate B or B+P. Production counts rows with gate P or B+P and is GO only when Beta is also GO. Any status other than Done or N/A blocks.
3. **Assumed, owner to confirm**: the open owner decisions from issue #332. Remove a line when the owner answers it, and record the answer in issue #332.
4. **How to read**: one paragraph on gates, statuses and hand edits.
5. Sections 1 to 6, one table each, columns `# | Item | Gate | Owner | Status | Evidence | Notes`:
   1. Features (epic #280)
   2. Release and infrastructure
   3. Env and secrets (presence only, never values)
   4. Operations (Lore and admin)
   5. Owner content (Jaden and the CEO)
   6. Launch day
6. Section 7, Post-launch (does not block): a list.

Gate is B, P or B+P. Status is one of Done, In progress, Blocked, Not started, Not verified, N/A. Evidence is a link to the issue, PR or release, or the fact checked (for example "Production health: ready, v0.3.66"). Keep row IDs (`2.3`) stable: add new rows at the end of a section.

## 3. Refresh: keep what people changed

Before you build, read the current doc (see 4 for the connection): for each table row, take the `#`, Status, Owner and Notes cells from the page DOM.

- A row whose Status, Owner or Notes differs from what the last run wrote (the previous backup in `$TMPDIR/launch-checklist/`, or the doc as you found it if no backup exists) was changed by a person. Keep those cells. Still update Evidence.
- If a person marked a row Done but your facts say otherwise (for example the issue is open again), keep their value and add "Check: <fact>" to Notes.
- Rows a person added stay, at the end of their section.
- After the write, list every cell you changed in your reply.

## 4. Write through Helium

```js
import { chromium } from "/Users/dev/Documents/chpecson/futxperform/node_modules/.pnpm/playwright@1.64.1/node_modules/playwright/index.mjs";
const browser = await chromium.connectOverCDP("http://localhost:9222", { timeout: 120000 });
const context = browser.contexts()[0];
```

Worktrees have no Playwright package, so import it by that path (check the version folder if it moved). Run scripts with `node` from the main checkout. Open your own tab (`context.newPage()`), close it at the end, and call `browser.close()` only to disconnect. Never close the user's other tabs.

1. **Backup:** open the doc, wait about 8 s, and save `innerText` of the page and the cell values from step 3 to `$TMPDIR/launch-checklist/backup-<date>-<time>.json`.
2. **Select the body:** click in the first paragraph under the title, then press Cmd+A twice. The title stays.
3. **Paste:** dispatch one synthetic paste on `document.activeElement`:
   ```js
   const dt = new DataTransfer();
   dt.setData("text/html", html);
   dt.setData("text/plain", text);
   document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
   ```
4. Wait until the header says "Saved to cloud". Take a screenshot of the top and of one section and look at them.
5. **Column widths (optional):** Lark ignores `colgroup` widths. To widen Item and Notes, scroll to the top, wait about 3 s, wheel up again, then drag the border between the column letters in the table header.

To make the doc again from nothing (only if it was deleted): on the Homepage, click **+** next to "Table of contents", choose **Docs** (`li[createtype="22"]`), then **New Docs** in the template window. The new doc opens in the same tab. Type the title "Launch Checklist, Beta and Production", press Enter, then paste. Update the doc link in this file and the Homepage link.

## 5. Reply

Plain words, short:

- the doc link;
- Beta: done / blocking, GO or NO-GO; Production: done / blocking, GO or NO-GO;
- the top blockers (at most 5), each with its owner;
- the cells changed by this run, and the cells kept because a person changed them;
- the backup path.
