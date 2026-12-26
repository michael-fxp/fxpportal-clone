# Epic mode

One open issue that has sub-issues or the `epic` label.

- **Technical Writer:** list the open sub-issues (`gh api repos/{owner}/{repo}/issues/{n}/sub_issues`). Check each has its dependencies and expected files, and write its criteria comment ([merge-gate.md](../references/merge-gate.md), step 1), also when its text already lists criteria. If the epic needs work that no sub-issue covers, add a sub-issue for that part only. Return the story order.
- **Chief of Staff:** run the stories in dependency order, 2 at a time when they are independent and on separate files. When every sub-issue is merged, close the epic and report the merged PR links and evidence. With a parked sub-issue, leave the epic open and say why.
