# Epic mode

One open issue that has sub-issues or the `epic` label.

- **Technical Writer:** list the open sub-issues (`gh api repos/{owner}/{repo}/issues/{n}/sub_issues`). Check each has acceptance criteria and dependencies; add what is missing as comments. If the epic needs work that no sub-issue covers, add a sub-issue for that part only. Hand the story order to the Senior Developer.
- **Senior Developer:** run the stories in dependency order, max 2 developers in parallel, never dependent stories in parallel. Land each PR with the shared steps in SKILL.md.
- **Chief of Staff:** when every sub-issue is merged, close the epic and report the merged PR links and demo videos.
