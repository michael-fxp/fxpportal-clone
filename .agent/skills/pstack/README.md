# pstack skills (vendored)

69 skills from [michael-denyer/pstack-claude](https://github.com/michael-denyer/pstack-claude) `plugins/pstack/skills`, pinned in `VERSION` (843f044). MIT: see `LICENSE`, `LICENSE-cursor-team-kit`, `LICENSE-thermos`, `NOTICE-skills.md`. Each skill lives in `.agent/skills/<name>/`; `SKILLS.txt` lists the ones this folder owns.

Update: `.agent/skills/pstack/install.sh [ref]` (repo root). It re-clones upstream, replaces only the skills in `SKILLS.txt`, refuses to overwrite a repo skill, and rewrites `VERSION`.

Not vendored: plugin-only hooks, agents (`comment-sicko`, `thermo-nuclear-*-subagent`), the setup-pstack installer, and `statechart/scripts/test` (test corpus; the CLI runs without it).

Partly work without the plugin parts: arena, interrogate, swarm, poteto-mode, poteto-help, setup-pstack (model overrides / hooks), no-comments and thermos (named `pstack:` subagent types; use a general-purpose subagent with the agent's prompt), babysit and make-pr-easy-to-review (mention hooks).

Overlap: `recall` and `fxp-recall` share triggers ("catch me up", "where did I leave off"). Say `fxp-recall` for FutXPerform context.
