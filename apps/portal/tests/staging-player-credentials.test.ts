import test from "node:test";
import assert from "node:assert/strict";
import { createStagingPlayerCredentials } from "../src/server/staging-player-credentials";
import { storedPassword } from "../src/server/credentials";
import { verifyPassword } from "../src/server/password";
import { openPortalDb } from "./portal-db";
import type { SessionUser } from "../src/server/account-auth";

const origin = "http://localhost:3000";
const actor = { id: "admin", name: "Admin", email: "admin@example.test", role: "admin", status: "active", emailVerified: 1, hubs: [], mustChangePassword: false, isPlayerApprover: true } satisfies SessionUser;
const request = (data = { contactId: "contact-1", password: "test-password-1234", mustChangePassword: false }) => new Request(`${origin}/api/onboarding/player-credentials`, { method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify(data) });

test("staging credentials: admin-only, GHL identity, no overwrite, no forced change, production refused", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    await database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('admin','Admin','admin@example.test','admin','active',1)").run();
    const deps = { database, environment: "staging" as const, session: async () => actor, contact: async () => ({ id: "contact-1", email: "player@gmail.com", firstName: "Test", lastName: "Player" }) };
    assert.equal((await createStagingPlayerCredentials(request(), { ...deps, environment: "production" })).status, 404);
    assert.equal((await createStagingPlayerCredentials(request(), { ...deps, session: async () => null })).status, 401);
    assert.equal((await createStagingPlayerCredentials(request(), { ...deps, session: async () => ({ ...actor, role: "closer" }) })).status, 403);
    const response = await createStagingPlayerCredentials(request(), deps);
    assert.equal(response.status, 201);
    const { id } = await response.json() as { id: string };
    const row = await database.prepare("SELECT role,status,email,emailVerified,must_change_password,password_reset_required FROM account WHERE id=?").bind(id).first();
    assert.deepEqual(row, { role: "player", status: "active", email: "player@gmail.com", emailVerified: 1, must_change_password: 0, password_reset_required: 0 });
    const hash = await storedPassword(database, id);
    assert.equal(await verifyPassword("test-password-1234", hash), true);
    assert.equal((await createStagingPlayerCredentials(request(), deps)).status, 409);
    assert.equal(await storedPassword(database, id), hash);
    const audit = await database.prepare("SELECT metadata_json FROM audit_events WHERE affected_user_id=?").bind(id).first<{ metadata_json: string }>();
    assert.equal(audit!.metadata_json.includes("test-password"), false);
    assert.deepEqual(await database.prepare("SELECT account_id,contact_id,created_by FROM player_account_contacts").all().then(r => r.results), [{ account_id: id, contact_id: "contact-1", created_by: "admin" }], "the login's contact is stored with the account");
    // A contact that already has a login (its GHL email changed since) is refused, not a 500.
    const moved = { ...deps, contact: async () => ({ id: "contact-1", email: "new@gmail.com", firstName: "Test", lastName: "Player" }) };
    assert.equal((await createStagingPlayerCredentials(request(), moved)).status, 409);
    assert.equal(await database.prepare("SELECT id FROM account WHERE email='new@gmail.com'").first(), null);
  } finally { await proxy.dispose(); }
});
