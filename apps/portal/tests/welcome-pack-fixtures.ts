import { welcomePackKey } from "../src/lib/welcome-pack";

/** Issue #307: a small test PDF (never the real pack). */
export const TEST_PACK = new TextEncoder().encode("%PDF-1.4\n% FUTXPERFORM test Welcome Pack\n%%EOF\n");

/** Puts a Welcome Pack version in the test bucket and its row (as an upload would), returning its id. */
export async function seedWelcomePack(database: D1Database, files: R2Bucket, input: { id?: string; label?: string; at?: string; bytes?: Uint8Array; uploadedBy?: string | null } = {}) {
  const id = input.id ?? "pack-v1", key = welcomePackKey(id), bytes = input.bytes ?? TEST_PACK;
  await files.put(key, bytes);
  await database.prepare("INSERT INTO welcome_pack_versions(id, r2_key, file_name, version_label, size_bytes, sha256, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?,?,?)")
    .bind(id, key, "FXP Welcome Pack.pdf", input.label ?? "1.0", bytes.length, "test", input.uploadedBy ?? null, input.at ?? "2026-11-01T00:00:00.000Z").run();
  return id;
}
