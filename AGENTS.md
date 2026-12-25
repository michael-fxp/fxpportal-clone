# Repository instructions

## Git commits

- Always create commits without co-author credits. Do not add `Co-authored-by` trailers or AI co-author credits to any commit in this repository.
- Pull request descriptions and PR comments carry no AI credit either: no "Generated with Claude Code" line or similar footer.
- Use the configured Git user identity; do not invent or replace author details.
- Keep secrets, local environment files, dependencies and generated caches out of commits. Exception: `.env.production` and `.env.staging` in `apps/portal` and in `apps/portal-search-engine` may be committed, but only when their values are encrypted with dotenvx (`dotenvx encrypt -f .env.<environment>`); never commit `.env.keys`, a plain `.env` or plaintext secrets such as `.env.local`.

## User preferences

- Keep responses concise. Sacrifice grammar for conciseness while preserving meaning and accuracy.
- Always run `pnpm run check` (typecheck, lint, test) at the repo root before pushing. The `.githooks/pre-push` hook (enabled by `pnpm install`) does it on every push; do not bypass it with `--no-verify` unless the owner asks. GitHub Actions only deploys (plan 0041).
- Always read aloud a concise summary of completed results, in addition to providing the written summary. Limit narration to one or two short sentences covering the main outcome and any essential unresolved issue; do not read full tables, detailed findings or the entire written response unless requested. Use available text-to-speech playback; if playback is unavailable or fails, say so clearly.

## Browser verification

- On macOS, verify in the browser with Ardia by default (the `ardia` skill: `ardia browse` / `ardia repl`), in its **FXP QA** profile, in tabs the agent opens. Never use the Personal profile or the user's own tabs for testing. Use Helium or Playwright Chromium only when Ardia is not reachable (`ardia windows` exits 2) or on Linux. `/fxp-qa` follows the same rule.
- The Playwright e2e suite (`apps/portal/e2e`) still runs on Playwright Chromium.

## UI conventions

- Always use [Phosphor icons](https://phosphoricons.com) (`@phosphor-icons/react`). Do not hand-draw inline SVG icons or add another icon library.
- Icons are used through the design system: add the Phosphor component to the map in `apps/shared/design-system/src/components/icon-map.ts` and render it with `<Icon name="..." />`. That file imports from `@phosphor-icons/react/ssr`, so the same icons work in server and client components. Client components on the sign-in pages get only the core set in `icon-core.ts`; any other name still draws (it loads the full map), so add a name there only when an `(auth)` page's client code draws it.
- Brand logos (for example the messaging provider marks in `src/data/channel-icons.ts`) are not icons from this set and stay as supplied by their owners.
- Build UI from `@fxp/design-system` components and keep reusable pieces in the design system, not in the app.

## Effect 4 (server only)

`effect` 4 is in `@fxp/portal` for new server code (issue #627, epic #626). It is not a rewrite: do not move working code to it.

- Import `effect` only in `apps/portal/src/server/`, `apps/portal/src/app/api/` and `apps/portal/tests/`. The `no-restricted-imports` rule in `apps/portal/eslint.config.mjs` fails the lint anywhere else, so Effect never reaches a client bundle. Never import it in `@fxp/design-system`.
- Services: `Context.Service`, built with `.of()`.
- Errors: `Data.TaggedError`. Use the six in `src/server/effect-http.ts` (`UnauthorizedError`, `ForbiddenError`, `NotFoundError`, `ConflictError`, `ValidationError`, `UpstreamError`). Their messages reach the user, so keep them free of secrets and ids.
- Logic: `Effect.gen`.
- Input: keep Zod 4 and parse it with `parseWithZod(schema, input)`. Do not translate schemas.
- Handlers: build one `Effect<Response, AppError>` and `return runEffectRoute(effect, { event: "..._failed" })`. This is the only place that runs it. Never call `Effect.runPromise` inside an effect. A defect gives a 500 and a log line with the event name only.
- Boy Scout rule: use Effect in a new feature, and in a bug fix to code you already touch. Leave other code as it is.

## Skills

Skills live in `.agent/skills/<name>/SKILL.md` so every agent can use them (Claude Code, Codex, Antigravity and others). `.claude/skills` is a symlink to it for Claude Code; add or edit skills only under `.agent/skills`.

- `/fxp-full-send <issue | epic | issues | tasks | fixes | pause | resume>` delivers work unattended, on the Mac only and one run at a time (a second request joins the queue). The main session coordinates a Technical Writer, up to 2 Full-Stack Developers in worktrees (on the Mac, or on a linked Debian machine with no secrets, which may also run QA) and a one-shot Senior Developer, and keeps one run record per item on its issue. A PR is squash-merged to `main` only when `scripts/merge-gate.mjs` finds every acceptance criterion proven by an independent `/fxp-qa` run on the tested SHA, a final version and migration number, and a risk review by another model family where needed. Staging is deployed after each merge that changes deployed code. A limit parks the issue and the run goes on. A run with a UI change ends with a review page in `~/Downloads`. It never releases to production.
- `/fxp-full-stop <task>` takes a task from plan to a reviewed PR with a Senior Developer, a Technical Spec Writer, an Options Advisor, a Full-Stack Developer and QA, with a retro and up to 3 fix rounds after QA. The Senior Developer makes routine decisions; it asks the human about env, secrets, security, paid or hard-to-reverse changes and deviations from the workflow, and stops at the staging deploy and merge gates. It never merges or releases to production (plan 0066).
- `/fxp-qa <what to check>` checks a change in the browser against the local server (Ardia's FXP QA profile on macOS, Helium if Ardia is not running, headless Chromium on Linux; runs without the dotenvx key via `scripts/dev-no-key.sh`), using its feature map of roles, routes and flows (`features/`): a `qa-screenshot` subagent takes screenshots (fewer than 8 pages), a `qa-video` subagent records a silent demo video (8 pages or more), and posts the report (one row per acceptance criterion, with the tested SHA) and the evidence on the PR. It is the independent gate and the only QA report on a PR.
- `verify` (say "verify", or use it to prove a change in the real app) is the one entry point to launch the portal locally (no-key mode, seeded admin and payment-flow players), check it (doctor), drive a feature with Playwright like a user (players at 390 px, staff at 1280 px) and keep 2x screenshots, ARIA snapshots and request logs that survive cleanup. It also reads staging and refuses production. It is the developer's headless self-check: an exception to using Ardia on the Mac, which `fxp-qa` keeps. Feature recipes are in `.agent/skills/verify/features/`.
- `/fxp-to-prd <idea>` interviews a business owner with one question at a time (4 options, the recommended one first, plus a typed answer), then writes one PRD HTML file in `docs/prd/` with Mermaid diagrams that also show when saved as PDF.
- `/fxp-lark-to-epic <lark link>` turns a Lark document with a numbered list (such as meeting notes) into a GitHub epic with one PRD sub-issue per item. A script extracts each item's text and pictures in order, `fxp-grilling` runs on every item with a second agent answering (the human is asked only about security or changes that can't be undone), and a second script checks the drafts and creates the issues without duplicates. It never writes to Lark or the repo, and leaves out pictures that show real people.
- `/fxp-to-epic <text | file | #issue>` does the same as `/fxp-lark-to-epic` for every other source: typed text, pasted notes, a local file, or an existing GitHub issue or PRD. It splits the source into items, then uses the Lark skill's rules, checks and issue script. Without `--create` its script is a dry run.
- `fxp-council` (say "fxp-council") reviews work with Opus 5.5 High until it scores 9/10 or higher, then GPT Sol High as a final check, until both score 9/10 or higher on the same commit.
- `fxp-grilling` (say "fxp-grilling") grills the user about a plan, decision or idea one question at a time with `AskUserQuestion` (4 options, the recommended one first, plus a typed answer), until every branch is settled. It creates no files; it writes the result as one GitHub issue.
- `fxp-email-r3-verify` (say "verify R3") checks the R3.1 emails revision against every Section 3 rule and Section 9 check: `check-bundle.mjs` over a preview bundle (folder or Netlify URL, PDFs included; bundle contract in its SKILL.md) and `check-staging.mjs` on staging (read-only D1 checks, plus scenarios that write only with `--yes`). It refuses production.
- `fxp-guardian-messaging-verify` (say "verify #606") drives staging like a user and checks every acceptance criterion of #605, #604 and #438 with screenshots, then prints a pass/fail table and JSON for a PR comment. It reads only, except with `--yes` (prefixed `e606verify` test accounts; `support_messaging` restored after). It refuses production.
- `fxp-shell-perf-verify` (say "verify #535") checks the shell-under-1-second epic #535 and its done slice #551 on production or staging: the `web_vitals` columns (no user or account id), the 7-day window, p75 FCP and CLS for each of the 10 pages, and Server-Timing. With `--measure` it also runs `perf:baseline` with test accounts for the after-table. It reads only.
- `fxp-effect-http-verify` (say "verify #627") proves the Effect 4 bridge on the real artifacts: `effect` ^4 installed, the bridge answering success, each tagged error, a defect and a Zod failure inside workerd (Miniflare), no Effect in the client chunks of a Worker build (plus the `handler.mjs` size), and the lint rule rejecting an `effect` import outside the server paths. It writes only scratch files under `$TMPDIR` and keeps its report there.
- `fxp-epic-657-verify` (say "verify #657") checks every acceptance criterion of #652 to #656, #658 and #659 with real roles, on a local dev server it starts (GHL only a loopback stub) or on staging. It proves saves after a reload and in D1, takes Ardia FXP QA screenshots and prints an AC matrix. It writes `e657verify` data only with `--yes`, cleans up, refuses production and stops if the staging GHL sync switch is on.
- `fxp-738-verify` (say "verify #738") checks every acceptance criterion of #738 (15-minute unpaid payment-screen closer alert) on a local dev server it starts or on staging. It triggers `POST /api/payment-flow/cron`, verifies D1 notices/events/idempotency and local mail capture, walks the closer bell and `/approvals/<id>` flow with 2x screenshots (Ardia FXP QA or Playwright fallback), cleans up `e738verify` rows, refuses production and stops if staging `ghl_staging_writes` is on.

- pstack (69 vendored skills from michael-denyer/pstack-claude, MIT, pinned in `.agent/skills/pstack/VERSION`): engineering playbooks such as `architect`, `tdd`, `thermos`, `babysit`, `create-verification-skill`, plus `principle-*` skills. Re-sync with `.agent/skills/pstack/install.sh [ref]`. See `.agent/skills/pstack/README.md`.
- `asd-ste100` clarifies technical English. Use STE-flavored mode for READMEs. Preserve meaning, commands, conditions and warnings. See `.agent/skills/asd-ste100/SKILL.md`.
