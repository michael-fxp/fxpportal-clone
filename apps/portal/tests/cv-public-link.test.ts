import assert from "node:assert/strict";
import test from "node:test";
import { CV_VERSION, publicCvFile } from "../src/lib/cv";
import { publicCv } from "../src/server/cv";
import { openPortalDb } from "./portal-db";

test("issue #87: the public CV link is /cv/<4-digit version>/<contact id>/file", () => {
  assert.equal(publicCvFile(1, "POM29fwp3hfRwNmO218C"), "/cv/0001/POM29fwp3hfRwNmO218C/file");
  assert.equal(publicCvFile(12, "a b"), "/cv/0012/a%20b/file");
  assert.ok(CV_VERSION.test("0001") && !CV_VERSION.test("1") && !CV_VERSION.test("00a1"));
});

test("issue #87: only an approved CV opens, and only at its current version (the number of approvals)", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const at = "2026-11-01T00:00:00.000Z";
    const cv = (id: string, status: string) => database.prepare("INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)")
      .bind(id, "acc", "Ana", "generated", status, `cv/${id}/x.pdf`, "cv.pdf", at, at).run();
    const approval = (id: string) => database.prepare("INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,created_at) VALUES (?,?,?,?,?)").bind(id, "acc", "ready_for_player", "approved", at).run();
    await cv("ok", "approved"); await approval("ok");
    await cv("twice", "approved"); await approval("twice"); await approval("twice");
    await cv("draft", "for_review");
    await cv("legacy", "approved");
    assert.equal((await publicCv(database, "ok", 1))?.contact_id, "ok");
    assert.equal(await publicCv(database, "ok", 2), null, "a version that does not exist yet");
    assert.equal(await publicCv(database, "twice", 1), null, "an older version's link no longer opens");
    assert.equal((await publicCv(database, "twice", 2))?.contact_id, "twice");
    assert.equal(await publicCv(database, "draft", 1), null, "a CV that is not approved stays private");
    assert.equal((await publicCv(database, "legacy", 1))?.contact_id, "legacy", "an approved CV with no approval event is version 1");
    assert.equal(await publicCv(database, "missing", 1), null);
  } finally { await proxy.dispose(); }
});
