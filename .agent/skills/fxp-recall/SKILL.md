---
name: fxp-recall
description: Trigger this if the user says 'fxp-recall', "recall my work on X", "catch me up", "what have I been working on" or "where did I leave off". Rebuilds the recent working context on FutXPerform from agent chat history, live state and the shared record (issues, PRs, releases, plans), then gives a short current-state brief. Use before you start or resume work, and before you tell the user that something was never recorded.
---

# Recall

Based on [michael-denyer/pstack-claude recall](https://github.com/michael-denyer/pstack-claude/blob/main/plugins/pstack/skills/recall/SKILL.md) (MIT).

**Before you start or resume work, rebuild the user's recent working context. Then give a short brief: where the work is now and what to do next.**

Keep it short and on the topic. Read only what the threads in scope need, then stop.

The context is in two records:

- **Agent history** holds what agents did and decided: the chat transcripts, the T3 Code threads and the agent memory.
- **The shared record** holds what happened around the same code under other names: the issues and PRs, the fixes that merged and were reverted, the staging and production releases, the plans and their status. A feature with a long bug tail keeps most of its story there. Do not rebuild it from transcripts only.

## Where the records are

Agent history:

- **Claude Code transcripts:** `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/<encoded-dir>/<uuid>.jsonl`, one chat message per line. The encoded directory is the working directory with each character other than an ASCII letter or digit changed to `-`. FutXPerform work runs in many worktrees (`~/worktrees/futxperform/…`, `~/.t3/worktrees/futxperform/…`, `/tmp/fxp-*`, `~/Documents/chpecson/futxperform*`), so the workspace is **every** project directory whose name contains `futxperform` or `fxp`, not only the current one.
- **Codex sessions:** `~/.codex/sessions/` (JSONL by date). Search them only for this project's paths.
- **T3 Code threads:** `t3_thread_search` and `t3_thread_read`, when the T3 tools are available.
- **claude-mem:** the `mem-search` skill or its MCP search tools, when available.
- **Agent memory:** `~/.claude/projects/-Users-dev-Documents-chpecson-futxperform/memory/` and its `MEMORY.md` index.

The shared record:

- **GitHub:** issues, PRs and their comments (`gh issue list`, `gh pr list --state all`, `gh pr view`), and `git log` on `origin/main` and `origin/staging`.
- **Releases:** `gh release list` (`v<version>-staging` pre-releases deploy staging; full releases deploy production), and `GET /api/health` on staging and production for the live version.
- **Plans and decisions:** `docs/prd/` (the plans and PRDs) and `docs/prd/PLAN_STATUS.md`, and the rules in `AGENTS.md`.
- **Lark:** the Lark MCP tools (chats, docs, wiki), when available.

## Steps

1. **Classify, then route.** To resume one specific earlier chat, read that chat; this skill is not for that. A human-readable report of your work is a different task. This skill loads working context across recent chats before you act. If the user already gave a full state capsule (paths, branch, the change), use it and do not mine the records.
2. **Lock the scope before you search.** Set the window ("recent" is a real range: the default is the last 7 days), the topic if the user named one, and the workspace (the default is all FutXPerform directories above; never read another project's transcripts unless the user asks). Say the scope back to the user. Never change "all" into "recent N" without saying so.
3. **Fan out across the agent history.** Start parallel subagents on a fast, low-cost model (Haiku). Give each subagent one slice of the transcripts (for example, a set of project directories or a date range). Tell each subagent to:
   - order the candidates by the real modification time (`ls -t`), never by the UUID name;
   - grep for the topic first, then read only the matching chats and only the relevant parts;
   - skip the current chat and noise (subagent, eval and test chats);
   - return one block per chat: topic, the user's goal, decisions, open threads, problems and corrections, and artifacts (PRs, issues, branches, releases), each with the chat UUID or T3 thread link.
   For one or two chats, do not fan out; search directly. The raw transcripts stay in the subagents. The main thread gets only their findings.
4. **Sweep the shared record** when the topic names a feature, file, area, plan, issue or bug. This is the default, also for "my work on X". Start one investigator subagent per source (GitHub, releases and live versions, plans, Lark) with full tool access, because a restricted agent type has no MCP access. Ask each: "What is the current state? What was tried and did not hold? What is still reported or open?" Run them in parallel with step 3. A null result is a finding. If an MCP server is not available, skip it and say so. Before you report that something was never recorded, also search every place the project rules name (the agent memory, `PLAN_STATUS.md`, `docs/prd/`, `AGENTS.md`). A search that skips one of these places is not complete. Skip this step only for pure activity recall with no named target ("what did I do this week").
5. **For a claim about a human decision,** find the person's own words when the exact scope is important. Keep a source pointer, the speaker, and enough of the original words to show the scope. Mark an agent's summary or interpretation as such. A paraphrase alone cannot set the scope. If the original is not available, say so and keep the scope uncertain. Copies of one interpretation in several notes are one source, not several decisions.
6. **Verify against the live state.** Check the PRs, branches, issues and releases from steps 3 and 4 with `git`, `gh` and the health endpoints. Note uncommitted work in the worktrees that the chats name (`git -C <worktree> status --short`). When the answer depends on what an agent actually did (the tools it ran, the files it read, the errors it got), read the full transcript, not a summary.
7. **Write the brief** to the contract below. Group by thread. Stay on the named topic.

## Output contract

Start with the capsule, then the thread status, then the problems, then the next move. Put more detail below these, or cut it.

- **Capsule.** At most 5 bullets: what this work is and where it is now.
- **Threads.** One line each, with exactly one status tag at the start: `[merged #N]`, `[open PR #N]`, `[in flight <branch>]`, `[on staging, not merged]`, `[verified, uncommitted]`, `[reverted #N]` or `[planned, not started]`. A thread with no tag is not done, so give it a tag.
- **Problems.** At most 5, the ones that recur. Include problems that are still reported and any fix that merged and was reverted, so that the next attempt starts where the last one failed.
- **Next move.** The single most useful next action, specific.

Keep adjacent features and issues out unless they block this one. When the capsule and thread lines are longer than one screen, cut detail before you cut threads. Write plainly and concisely. Cite chat findings by chat UUID or T3 thread link, and shared-record findings by their source (PR #, issue #, release tag, plan file). Remove private details (player personal data, secrets, real emails) from any public output.

**Reply:** the brief, to the contract above. Read a one- or two-sentence summary aloud, as `AGENTS.md` asks.
