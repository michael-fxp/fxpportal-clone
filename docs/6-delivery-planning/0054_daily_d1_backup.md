Status: cancelled, 28 Oct 2026 (by the owner); nothing was built.

## Current portal problems that the new portal fixes

The old portal and the old affiliate system work, but they are risky to change. Their data has no proper home, most of the logic is packed into a few very large files, and the tests can't catch real bugs. The new portal and its contact search service are built so that every change is checked, tested and can be undone. This plan fills the last gap: daily backups.

### 1. Data and backups

**Old portal**
- **It has no proper database, so its data is fragmented.** Its records are split across four places: GoHighLevel holds the main player record, a simple key-value store holds the portal's own extra details and payments, small separate stores hold chat, and the affiliate system's database holds the chat messages it shares. No one place holds the full picture, the places can disagree, and there's no way to check or back them up together.
- Besides those, it has a file store that holds no files at all.
- The key-value store holds about 250 records. Most are extra details for single players. The rest are shared items, such as team notifications, portal settings and the Gmail connection.
- **The whole payments history is one record.** Every payment change rewrites that one record. If two staff members save at the same moment, one change can quietly disappear. There's no history of who changed what, and no way to search it.
- Six old copies of the player list from GoHighLevel were never cleaned up.
- **It has no backup and no restore.** This kind of storage can't roll back to an earlier point, and nothing makes copies of it.
- It depends on the affiliate system to run its chat, so a problem in one can break the other.

**Old affiliate system**
- It has a real database: 46 tables holding 1,482 players, 504 end-of-day reports, 12 staff accounts and 7 password vault entries. Its structure has been changed 19 times, most recently on 20 October 2026.
- **It has no backup job.** Its only safety net is Cloudflare's built-in restore window. The "backups" stored with its code are old copies of the code, not of the data.
- Vault entries, login codes, password reset links and login sessions all sit in the same database as everything else.

**New portal**
- All of its own data lives in one proper database, so nothing is scattered. That database has separate copies for local work, testing and live use. Every change to its structure is numbered and recorded. The database itself enforces the rules, for example which roles a user can have.
- Every payment is its own record, so we keep a full history.
- The contact search has its own database, which is rebuilt from GoHighLevel every hour, so losing it would lose nothing.
- **Backups:** Cloudflare's built-in restore today. With this plan, nightly copies kept outside the database and a restore we have actually tested.

### 2. Settings and secret keys
- **Old systems:** secret keys are kept in plain text on developers' machines and copied by hand. Staff emails and account IDs are written straight into the setup. A missing setting only shows up when the live system breaks.
- **New portal:** settings are encrypted, so they can be stored safely with the code. Only one private key unlocks them, and Cloudflare holds it. Settings are checked when the app starts.

### 3. How the code is organised
- **Old portal:** one 4,300-line file handles logins, GoHighLevel, Gmail, chat, payments and the hourly sync. Around it sit about 16,700 lines of loosely written code spread across plain web pages, with the same code copied between the team, player and partner screens. Leftover backup copies and half-applied changes are still kept with the code.
- **Old affiliate system:** one 9,000-line server file and one 5,400-line file for the screens.
- **New portal:** a modern, strictly checked codebase with clear layers for pages, screen parts, shared logic and server code. Business rules are kept apart from the hosting setup, so they can be tested on their own. Contact search runs as its own small service with its own database. One shared design system keeps every screen and icon consistent.

### 4. Automated tests
- **Old portal:** one test script with 519 checks. About 286 of them only look for words in the code, so they break when something is renamed and miss real bugs. **Old affiliate system:** a 65-line basic check.
- **New portal:** about 615 automated tests of real behaviour, such as who can see what and what each request returns. Another 16 tests click through the app in a real browser.

### 5. Security
- **Old portal:** sign-in by emailed code, one shared secret that signs every login, staff lists kept in the setup, and over 100 places where risky content could be slipped into a page.
- **New portal:**
  - Each person has their own password, stored with industry-standard salted hashing.
  - Logins can be revoked, and changing someone's role signs them out.
  - Every request is checked on the server for who is asking and what they may see. For example, a closer sees only their own approvals, and is refused if they try to make a decision.
  - Requests from other websites are refused, and the last admin can't be demoted or disabled.
  - Page content is made safe automatically.

### 6. How changes reach the live system
- **Old systems:** changes are released by hand from a laptop, with no checks. They are tracked in loose update notes and saved copies of old files.
- **New portal:** one command runs every check: code checks, style checks and tests. It runs automatically before any change is shared. Only the part that changed is released, in the right order. Every feature has a written, numbered plan, and we record when it went live and that it was checked.

**Bottom line:** the team keeps working the same way, with far less risk. Our data has a proper home and can always be restored. Secret keys are encrypted, the code is organised and tested, and every release is checked first.

The old portal has no proper database, its data is scattered across four places, it has no backups, and it keeps every payment in one record that two people can overwrite. The old affiliate system has a database but no backup, and runs on a single 9,000-line file. The new portal has a proper database, a payment history, separate testing and live environments, and, with this plan, nightly backups with a tested restore.
