import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

/**
 * Issue #274: who may open a page or use an API is decided in `src/lib/permissions.ts` only. This guard fails when an inline role check
 * (`role === "admin"`, `"staff" !== user.role`, `[...].includes(user.role)`) appears in app/, server/ or lib/ outside that module.
 * Use `can(user, action)` instead, adding the action to the module and its test. The allow-list holds checks on another account's role (the account
 * being edited, an invite token, a log row), which are data, not access; each entry must still match a line, so a stale entry fails too.
 */
const ROOT = join(import.meta.dirname, "..");
const SCANNED = ["src/app", "src/server", "src/lib"];
const MODULE = "src/lib/permissions.ts";
const ROLE = "(?:admin|staff|closer|player|parent|partner)";
const PATTERNS = [
  new RegExp(`role\\s*[!=]==?\\s*["'\`]${ROLE}["'\`]`),
  new RegExp(`["'\`]${ROLE}["'\`]\\s*[!=]==?\\s*[\\w?.!]*role\\b`),
  /\.includes\([\w?.!]*\.role\)/,
  /switch\s*\([\w?.!]*role\)/,
];

const ALLOWED: { file: string; line: string; reason: string }[] = [
  { file: "src/lib/hubs.ts", line: 'if (role === "closer") return ["closers"];', reason: "which hubs a role stores (effectiveHubs), not an access check" },
  { file: "src/server/opportunity-matches.ts", line: 'if (!player || player.role !== "player") return { ok: false, status: 404, error: MATCH_ERRORS.noAccount };', reason: "R3.1 #593: the account staff match must be a player (the target's role), not an access check" },
  { file: "src/lib/hubs.ts", line: 'if (role === "player" || role === "parent" || role === "partner") return [];', reason: "which hubs a role stores (effectiveHubs)" },
  { file: "src/lib/hubs.ts", line: 'return role === "admin" ? [...HUB_KEYS]', reason: "which hubs a role stores (effectiveHubs)" },
  { file: "src/lib/hubs.ts", line: 'if (role === "closer" || role === "player" || role === "parent" || role === "partner") return [];', reason: "validating the hubs of an account being saved (validateHubs)" },
  { file: "src/lib/hubs.ts", line: 'if (role === "admin") return [...HUB_KEYS];', reason: "validating the hubs of an account being saved (validateHubs)" },
  { file: "src/lib/hubs.ts", line: 'if (role !== "staff") return [];', reason: "issue #698: only a staff member's sidebar card shows hub badges (hubBadges), a display rule, not an access check" },
  { file: "src/lib/player-approver-migration.ts", line: 'account.role !== "admin"', reason: "the role of the account a one-off migration would flag, not the session" },
  { file: "src/server/account-auth.ts", line: "(MANAGED_ROLES as readonly string[]).includes(body.role)", reason: "validates the role an admin picks for an account (input), not who may act" },
  { file: "src/server/account-auth.ts", line: 'token.role === "player"', reason: "the role an invite token was issued for picks the landing page" },
  { file: "src/server/account-auth.ts", line: 'token.role === "parent"', reason: "the role an invite token was issued for picks the landing page" },
  { file: "src/server/account-auth.ts", line: 'token.role === "partner"', reason: "the role an invite token was issued for picks the landing page" },
  { file: "src/server/privacy.ts", line: 'request.role !== "player"', reason: "only a player account is anonymised (the account in the request, not the admin)" },
  { file: "src/server/user-admin.ts", line: 'target.role === "admin" && target.status === "active"', reason: "keeps one active admin: the account being edited" },
  { file: "src/server/user-admin.ts", line: '(role !== "admin" || status !== "active")', reason: "the edited account's new role clears its Player Approver flag" },
  { file: "src/server/user-admin.ts", line: 'const hubs = role === "staff"', reason: "the edited account's new role decides which hubs are stored" },
  { file: "src/server/user-admin.ts", line: 'const hubsChanged = role === "staff"', reason: "the edited account's new role decides which hubs are stored" },
  { file: "src/server/user-admin.ts", line: 'before: target.role === "staff"', reason: "the audit row of a hub change" },
  { file: "src/server/user-admin.ts", line: 'reason: role !== "admin"', reason: "the audit row of a Player Approver change" },
  { file: "src/server/videos.ts", line: 'row.actor_role === "player"', reason: "names who acted in a video's history" },
  { file: "src/app/api/users/route.ts", line: 'input.role === "staff"', reason: "the invited account's role decides whether hubs are stored" },
];

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? files(path) : /\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

test("issue #274: no inline role check outside lib/permissions.ts (use can())", () => {
  const found: string[] = [], used = new Set<number>();
  for (const file of SCANNED.flatMap(files).map(path => relative(ROOT, join(ROOT, path)))) {
    if (file === MODULE) continue;
    readFileSync(join(ROOT, file), "utf8").split("\n").forEach((text, index) => {
      if (!PATTERNS.some(pattern => pattern.test(text))) return;
      const allowed = ALLOWED.findIndex(entry => entry.file === file && text.includes(entry.line));
      if (allowed >= 0) used.add(allowed);
      else found.push(`${file}:${index + 1}: ${text.trim().slice(0, 160)}`);
    });
  }
  assert.deepEqual(found, [], "inline role checks found: use can(user, action) from src/lib/permissions.ts, or allow-list a check on another account's role with a reason");
  const stale = ALLOWED.filter((_, index) => !used.has(index)).map(entry => `${entry.file}: ${entry.line}`);
  assert.deepEqual(stale, [], "allow-list entries that no longer match a line: remove them");
});

test("issue #274: the guard catches the usual forms", () => {
  for (const line of ['if (user.role !== "admin") return', 'current?.user.role === "staff"', '"admin" === user.role', '["admin", "staff"].includes(user.role)', "switch (user.role) {"]) {
    assert.ok(PATTERNS.some(pattern => pattern.test(line)), line);
  }
  assert.ok(!PATTERNS.some(pattern => pattern.test('if (!can(user, "users.manage")) return')));
});
