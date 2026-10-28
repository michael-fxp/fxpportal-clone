# Plan: Graphify knowledge graph of the repo, without the legacy apps

Builds a queryable map of the code (portal, search engine, design system, and optionally the plans) with [graphify](https://github.com/Graphify-Labs/graphify), so Claude Code can follow connections ("what calls `ghl()`", "where is a decision checked") instead of re-reading files. The two legacy apps are left out. No product code changes.

Status: written, 28 Oct 2026; not built; decisions made (see **Decisions**).

```mermaid
flowchart LR
  Src["apps/portal<br/>apps/portal-search-engine<br/>apps/shared/design-system<br/>(docs/6-delivery-planning)"] -->|"tree-sitter, local"| G["graphify-out/<br/>graph.json, GRAPH_REPORT.md, graph.html"]
  Ign[".graphifyignore<br/>legacy apps, backups, env files, sessions"] -.->|"excluded"| Src
  G --> CC["Claude Code<br/>/graphify query, path, explain"]
  Hook["rebuild after commit<br/>or by hand"] --> G
```

## Current state (from the repo)

- `apps/` holds `portal`, `portal-search-engine`, `shared` and the two **legacy** apps, `legacy-admin` and `legacy-affiliate` (large single files, committed backups). `codex-backups/` is at the root. `docs/` is 17 MB of plans and notes.
- Graphify is not installed, and nothing in the repo mentions it. The machine has `uv`; the system Python is 3.9 and graphify needs 3.10 or later, which `uv` installs on its own.
- `core.hooksPath` is `.githooks` (the pre-push check, plan 0041), so a hook that graphify writes under `.git/hooks` would never run.

## What graphify does (from its own documentation)

- Code is parsed **locally** with tree-sitter; nothing leaves the machine and no API key is needed. Docs, PDFs and images are sent to the assistant's model for extraction; `--code-only` skips them. No telemetry; queries are logged to `~/.cache/graphify-queries.log` unless `GRAPHIFY_QUERY_LOG_DISABLE=1`.
- Output goes to `graphify-out/`: `graph.json` (queried with `graphify query`, `path`, `explain`), `GRAPH_REPORT.md` (key concepts, surprising links, suggested questions) and `graph.html`.
- It honours `.gitignore`, a project `.graphifyignore` and `--exclude`. `graphify update .` and `/graphify . --update` re-read only changed files.

## Design

1. **Install:** `uv tool install graphifyy` (two y's), then `graphify install` (user level, not chosen) or `graphify install --project` (decided: writes `.claude/skills/graphify/` into the repo, committed, so the team shares it). Pin the version in this plan after the first run.
2. **Scope, one `.graphifyignore` at the root** (committed):
   - `apps/legacy-admin/`, `apps/legacy-affiliate/`, `codex-backups/` (the request);
   - `node_modules/`, `.next/`, `.open-next/`, `.wrangler/`, `storybook-static/` and other build output, `*.tsbuildinfo`, `pnpm-lock.yaml`;
   - **secrets and personal data:** every `.env*` file (the committed `.env.production` and `.env.staging` hold only ciphertext, but they add nothing to a graph), `.env.keys`, `.dev.vars*`, `apps/portal/e2e/.auth/` (saved sessions), `apps/portal/e2e/` test output and anything under `tmp/`.
3. **First run:** `/graphify . --code-only` (local only), then read `GRAPH_REPORT.md`. Adding `docs/6-delivery-planning` is a separate, later step (decided: code only first) because plan text goes to the model.
4. **Where the output lives:** `graphify-out/` is rebuildable, so it is gitignored; only `.graphifyignore` (and the project skill, if chosen) are committed. 
5. **Keeping it fresh:** a rebuild after each commit (decided), and `graphify update .` by hand after a pull. Graphify's own `graphify hook install` is **not** used as it is: the repo's hooks live in `.githooks/`, so the rebuild line is added there by hand (a `post-commit` that runs `graphify update .` quietly and never blocks, and never touches the pre-push check).
6. **Using it:** one line in `AGENTS.md`: read `graphify-out/GRAPH_REPORT.md` and query the graph (`graphify query`, `path`, `explain`) before broad searches across `apps/portal`, the engine and the design system; the graph can be stale, so confirm in the code before changing it.
7. **Not changed:** product code, the workflows, the deploy, tests. `pnpm run check` is unaffected.

## Todo

- [ ] Install graphify with `uv`; record the version.
- [ ] Write `.graphifyignore`; run `/graphify . --code-only`; check the node count by folder in `graph.json` (no legacy, no backups, no env, no sessions, no build output).
- [ ] Read `GRAPH_REPORT.md`; ask five real questions of the graph (where a decision is checked, what calls `ghl()`, who uses `ActionMenu`, how the engine finds its dead-letter queue, what reads `files_json`) and confirm each answer against the code.
- [ ] `.gitignore`: `graphify-out/`. Set `GRAPHIFY_QUERY_LOG_DISABLE=1` in the shell profile if the query log is not wanted.
- [ ] Refresh: `post-commit` line in `.githooks/`; check that a failed refresh never fails a commit or a push.
- [ ] `AGENTS.md` line; README line under Development with the three commands.
- [ ] `PLAN_STATUS.md` row; `pnpm run check`.

**Done when:** `/graphify` answers questions about the portal, the engine and the design system from `graphify-out/`, nothing from the legacy apps, the backups, an env file or a saved session is in the graph, the graph can be rebuilt with one command, and the push check is unchanged.

## Decisions (made 28 Oct 2026)

| Question | Decision | Why |
|---|---|---|
| Plans in the graph | **Code only first** | Recommended; all local, plan text is not sent to the model |
| Install level | **Project install** (`graphify install --project`, skill committed) | Recommended; the team shares the same skill |
| Keeping it fresh | **`post-commit` line in `.githooks/`** that never blocks | Recommended; the repo's hooks live in `.githooks/`, not `.git/hooks` |

## To confirm

- Nothing open.
