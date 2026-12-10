import { storedBalance } from "@/lib/ghl-balance";
import { readinessCounts, readinessRows } from "@/lib/launch-readiness";
import type { ReadinessCount, ReadinessCounts, ReadinessPlayer, ReadinessRow } from "@/lib/launch-readiness";
import { migratedContactSql } from "./migrated-access";
import { emailProblem, emailUses } from "./player-accounts";

/**
 * Issue #505 (epic #500): THE read behind the launch-readiness panel. The counts, the drill-down list and the CSV all come from `readinessPlayers`, so they cannot drift
 * (build-note decision 3). Reads only.
 * - Migrated: `migratedContactSql` (#501, the same rule as #502), so new flow-2 signups never count (build-note decision 2).
 * - Approved CV: a `player_cvs` row with `status = 'approved'`.
 * - YouTube link: a portal URL (`player_video_youtube`, as `migratedLocks` reads it) or the GHL highlight link in the contact copy (`list_json.videoUrl`), decision 1.
 * - Email: `emailProblem`, the rule `planAccounts` uses, with the uses counted over every player contact as Create accounts does.
 * - Balance: `list_json.balance` (#501), read through `storedBalance`.
 */
type Row = { contact_id: string; first_name: string; last_name: string; email: string; status: string; player_number: number | null; cv: number; youtube: number; ghl_video: string | null; balance: string | null };

const snap = (path: string) => `CASE WHEN json_valid(c.list_json) THEN json_extract(c.list_json, '${path}') END`;
const parseBalance = (json: string | null) => { try { return storedBalance(json ? JSON.parse(json) : null); } catch { return storedBalance(null); } };

export async function readinessPlayers(database: D1Database): Promise<ReadinessPlayer[]> {
  const [migrated, everyone] = await Promise.all([
    database.prepare(`SELECT c.contact_id, c.first_name, c.last_name, c.email, c.status, n.player_number,
        EXISTS (SELECT 1 FROM player_cvs v WHERE v.contact_id = c.contact_id AND v.status = 'approved') AS cv,
        EXISTS (SELECT 1 FROM player_videos v JOIN player_video_youtube y ON y.video_id = v.id WHERE v.ghl_contact_id = c.contact_id) AS youtube,
        ${snap("$.videoUrl")} AS ghl_video, ${snap("$.balance")} AS balance
      FROM player_contacts c LEFT JOIN player_numbers n ON n.contact_id = c.contact_id
      WHERE ${migratedContactSql("c")} ORDER BY lower(c.first_name), lower(c.last_name), c.contact_id`).all<Row>(),
    database.prepare("SELECT email FROM player_contacts").all<{ email: string }>(),
  ]);
  const uses = emailUses(everyone.results);
  return migrated.results.map(row => ({
    contactId: row.contact_id, playerNumber: row.player_number, name: [row.first_name, row.last_name].map(part => part.trim()).filter(Boolean).join(" ") || row.contact_id,
    email: row.email.trim(), status: row.status, cvApproved: row.cv === 1, portalYoutube: row.youtube === 1, ghlVideo: typeof row.ghl_video === "string" && row.ghl_video.trim() !== "",
    emailProblem: emailProblem(row.email, uses), balance: parseBalance(row.balance),
  }));
}

/** The panel: every count. */
export const readinessSummary = async (database: D1Database): Promise<{ total: number; counts: ReadinessCounts }> => {
  const players = await readinessPlayers(database);
  return { total: players.length, counts: readinessCounts(players) };
};
/** One count's players, as the drill-down list and the CSV show them. */
export const readinessList = async (database: D1Database, count: ReadinessCount): Promise<ReadinessRow[]> => readinessRows(await readinessPlayers(database), count);

/** Build-note decision 4: an export writes one audit row naming the count only (no player, no email). */
export const auditReadinessExport = (database: D1Database, actorId: string, count: ReadinessCount) =>
  database.prepare("INSERT INTO audit_events (id, actor_user_id, action, affected_user_id, metadata_json) VALUES (?, ?, 'players.readiness_export', ?, ?)")
    .bind(crypto.randomUUID(), actorId, actorId, JSON.stringify({ count })).run();
