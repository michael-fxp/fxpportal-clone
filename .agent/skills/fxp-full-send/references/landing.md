# Landing and staging

One PR at a time, in queue order, by the Chief of Staff, in the PR's worktree, after its developer and all its children have settled.

## 1. Prepare the final SHA

1. `git fetch origin main && git merge origin/main`. Keep the intent of both sides in every conflict. If that needs judgement, call the Senior Developer.
2. **Version:** when the PR changes any deployed Worker or the design system, set `version` in `apps/portal/package.json` higher than on `origin/main` (new feature: minor; fix: patch).
3. **Migration number:** a new migration gets the next free number above the highest on `origin/main` in its folder. Update every reference to its name. Never rename or edit a migration that is already on `main` or reached staging.
4. `pnpm run check` in the background. On a failure: root cause, exact fix to the developer, run again. 3 rounds, then park.
5. Commit, then `git push origin HEAD:refs/heads/<branch>`. This is the final SHA. The gate checks the version and the numbers.

## 2. Prove and merge

Risk review if needed, then QA on the final SHA, then the gate ([merge-gate.md](merge-gate.md), steps 3 to 5). Gate open: run the `Merge:` line. Gate closed: fix every blocker and start again at step 1; 3 fix rounds after QA, then park.

## 3. Deploy to staging

Deploy after each merge when the gate printed `DEPLOY yes`. Do not ask the owner first: the owner's standing answer is "Always deploy to staging". This covers staging only, never production. If a deploy is running, do not start another: the next one takes every merge that waits. One deploy at a time.

1. Check, from `origin/main`. `SHA` and `V` are the commit and the version you release, `D` is the commit you put on `staging`:
   ```sh
   git fetch origin main '+refs/heads/staging:refs/remotes/origin/staging' --tags
   SHA=$(git rev-parse origin/main); V=$(git show "${SHA}:apps/portal/package.json" | node -p 'JSON.parse(require("fs").readFileSync(0,"utf8")).version')
   if git rev-parse -q --verify "refs/tags/v$V-staging" >/dev/null; then echo "NOT READY: v$V-staging exists"
   elif git merge-base --is-ancestor origin/staging "$SHA"; then echo READY "$V" D="$SHA"
   else
     git diff --stat "$(git merge-base origin/staging "$SHA")" origin/staging   # unmerged work that staging shows now
     echo READY "$V" D="$(git commit-tree "$SHA^{tree}" -p origin/staging -p "$SHA" -m "Deploy main ${SHA:0:8} (portal $V) to staging")"
   fi
   ```
   The last case is normal: `staging` has commits that are not on `main`, such as an earlier deploy commit or a branch that was put there for a look. `D` is then a merge commit with exactly the tree of `main`, so the push needs no force. Never force-push `staging`. If the `diff` lists files, this deploy takes that unmerged work off staging: go on, and name the branch in the report. Use the printed `D` in steps 2 to 4 and do not make it again, because each new commit has another SHA. `NOT READY`: the version was not raised, or a branch deploy already took that number; raise it with a PR.
2. `git push origin "${D}:refs/heads/staging"` (keep the braces: zsh reads `$D:r` as a modifier)
3. Fetch `staging` again. Go on only if `git rev-parse origin/staging` is `$D`, `git diff --quiet "$SHA" "$D"` finds no difference and its `apps/portal/package.json` has version `$V`.
4. `gh release create "v$V-staging" --target "$D" --prerelease --title "v$V-staging" --notes "<merged PR links>"`
5. Watch the Deploy staging run in the background (`gh run watch <id> --exit-status`) and end the turn.
6. Green means: every job passed, the smoke job included, and `/api/health` on staging reports `staging`, `ready` and `$V`. When a signed-out screen changed, also capture it. List the signed-in checks that are still to do for the owner.

**A failed deploy:** find the root cause and fix it in a new PR through steps 1 and 2, then deploy again. After 2 failed deploys, stop merging and deploying, and report.
