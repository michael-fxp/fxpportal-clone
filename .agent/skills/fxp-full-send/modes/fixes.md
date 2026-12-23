# Fixes mode

`/fxp-full-send fixes`, then the owner's comments from the review page, grouped as `Issue #<n>` with one line per criterion.

- **Technical Writer:** open one new issue per original issue, with no epic. Title `Fixes for #<n>: <short text>`. Body: a link to the original issue and PR, and each comment in the owner's words. Then write its criteria comment ([merge-gate.md](../references/merge-gate.md), step 1), at least one criterion per comment. If a comment asks for something outside the original issue, still include it: the owner asked for it.
- Then each new issue runs as [Single mode](single.md). An original issue that is closed stays closed.
