#!/usr/bin/env bash
# Re-sync the vendored pstack-claude skills into .agent/skills/<name>/ from upstream at a ref. Idempotent.
# Usage (repo root): .agent/skills/pstack/install.sh [ref]   (default: the ref in .agent/skills/pstack/VERSION)
# Skips statechart/scripts/test (3.9 MB test corpus, not used at runtime). Refuses to overwrite a skill not in SKILLS.txt.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); skills=$(dirname "$here")
ref=${1:-$(sed -n 's/^ref: //p' "$here/VERSION")}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
git clone -q https://github.com/michael-denyer/pstack-claude "$tmp/src"
git -C "$tmp/src" checkout -q "$ref"
sha=$(git -C "$tmp/src" rev-parse HEAD); src="$tmp/src/plugins/pstack/skills"
owned=$(cat "$here/SKILLS.txt" 2>/dev/null || true)
for dir in "$src"/*/; do
  name=$(basename "$dir")
  if [ -e "$skills/$name" ] && ! grep -qx "$name" <<<"$owned"; then echo "Refusing: $name is a repo skill, not pstack" >&2; exit 1; fi
done
for name in $owned; do [ -d "$src/$name" ] || { rm -rf "${skills:?}/$name"; echo "removed $name (gone upstream)"; }; done
for dir in "$src"/*/; do
  name=$(basename "$dir")
  rm -rf "${skills:?}/$name"; cp -R "$dir" "$skills/$name"
done
rm -rf "$skills/statechart/scripts/test"
ls "$src" > "$here/SKILLS.txt"
cp "$tmp/src/LICENSE" "$here/LICENSE"; cp "$tmp/src/LICENSE-cursor-team-kit" "$tmp/src/LICENSE-thermos" "$tmp/src/NOTICE-skills.md" "$here/"
printf 'upstream: https://github.com/michael-denyer/pstack-claude\nref: %s\ncommit: %s\npath: plugins/pstack/skills\nexcluded: statechart/scripts/test\n' "$ref" "$sha" > "$here/VERSION"
echo "pstack skills synced at $sha ($(wc -l < "$here/SKILLS.txt") skills)"
