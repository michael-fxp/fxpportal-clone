import assert from "node:assert/strict";
import test from "node:test";
import { purgeOnHold } from "../src/server/on-hold-purge";
import { openPortalDb } from "./portal-db";

const NOW = Date.parse("2026-11-12T00:00:00.000Z");
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();

test("issue #85: an on-hold registration is anonymised 180 days after the decision; newer ones and other statuses are left alone; a second run changes nothing", async () => {
  const { proxy, database, files } = await openPortalDb();
  try {
    const seed = (id: string, status: string, decided: string | null) => database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,answers_json,files_json,status,version,decided_at,decision_reason)
      VALUES (?,?,?,?,?,?,?,'[]',?,1,?,?)`).bind(id, daysAgo(400), daysAgo(400), daysAgo(400), `${id}@example.com`, "parent@example.com", JSON.stringify({ firstName: "Ana" }), status, decided, "not now").run();
    await seed("old", "rejected", daysAgo(181));
    await seed("edge", "rejected", daysAgo(180));
    await seed("new", "rejected", daysAgo(179));
    await seed("done", "changes_requested", daysAgo(400));
    await files.put("submissions/old/r1.png", "receipt"); await files.put("submissions/old/r2.pdf", "old receipt"); await files.put("submissions/new/r.png", "kept");
    assert.equal(await purgeOnHold(database, undefined, NOW), 0, "without the bucket nothing is anonymised, so no receipt key is lost");
    assert.equal(await purgeOnHold(database, files, NOW), 2);
    assert.deepEqual((await files.list({ prefix: "submissions/" })).objects.map(object => object.key), ["submissions/new/r.png"], "the purged rows' receipts are deleted; others stay");
    const row = (id: string) => database.prepare("SELECT player_email, guardian_email, answers_json, decision_reason, status, purged_at FROM onboarding_submissions WHERE id = ?").bind(id).first<Record<string, string | null>>();
    assert.deepEqual(await row("old"), { player_email: "", guardian_email: null, answers_json: "{}", decision_reason: null, status: "rejected", purged_at: new Date(NOW).toISOString() });
    assert.equal((await row("edge"))?.purged_at, new Date(NOW).toISOString(), "exactly 180 days counts");
    assert.equal((await row("new"))?.player_email, "new@example.com", "under 180 days is kept");
    assert.equal((await row("done"))?.purged_at, null, "only on-hold rows");
    assert.equal(await purgeOnHold(database, files, NOW), 0, "already anonymised rows are not touched again");
  } finally { await proxy.dispose(); }
});

test("a receipt delete that fails leaves the row as it was, for the next daily run (sol-loop review of PR #98)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare(`INSERT INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,version,decided_at)
      VALUES ('stuck',?,?,?,'stuck@example.com','{}','[{"key":"submissions/stuck/r.png"}]','rejected',1,?)`).bind(daysAgo(400), daysAgo(400), daysAgo(400), daysAgo(200)).run();
    const broken = { list: async () => ({ objects: [{ key: "submissions/stuck/r.png" }], truncated: false }), delete: async () => { throw new Error("r2 down"); } } as unknown as Parameters<typeof purgeOnHold>[1];
    const error = console.error; console.error = () => undefined;
    try { assert.equal(await purgeOnHold(database, broken, NOW), 0); } finally { console.error = error; }
    const row = await database.prepare("SELECT player_email, files_json, purged_at FROM onboarding_submissions WHERE id = 'stuck'").first<Record<string, string | null>>();
    assert.deepEqual(row, { player_email: "stuck@example.com", files_json: '[{"key":"submissions/stuck/r.png"}]', purged_at: null });
  } finally { await proxy.dispose(); }
});
