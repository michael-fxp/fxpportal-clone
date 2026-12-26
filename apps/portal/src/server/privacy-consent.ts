import { PRIVACY_VERSION, SET_PASSWORD_CONSENT } from "@/lib/privacy";
import type { ConsentKind } from "@/lib/privacy";

/* Issue #279: the consent record (`privacy_consents`, migration 0069), written in the same batch as the save the tick belongs to. No other imports, so any save path can use it. */

export type ConsentInput = {
  kind: ConsentKind; at: string; actorId: string | null; submissionId?: string | null; accountId?: string | null; respondent: "player" | "guardian";
  /** A SQL condition (with its binds) the row is written under, so it goes in only when the save it belongs to did (same batch). */
  onlyIf?: { sql: string; binds: unknown[] };
};

/** One `privacy_consents` row with the current PRIVACY_VERSION. A guardian respondent means the guardian agreed (`guardian_agreed` 1). */
export function consentStatement(database: D1Database, input: ConsentInput): D1PreparedStatement {
  const guardian = input.respondent === "guardian" ? 1 : 0;
  const values = [crypto.randomUUID(), input.kind, PRIVACY_VERSION, input.at, input.actorId, input.submissionId ?? null, input.accountId ?? null, input.respondent, guardian];
  return database.prepare(`INSERT INTO privacy_consents(id, kind, version, accepted_at, actor_account_id, submission_id, account_id, respondent, guardian_agreed)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${input.onlyIf?.sql ?? "1"}`).bind(...values, ...(input.onlyIf?.binds ?? []));
}


/** Issue #791: one `account_consents` row for the tick on the set-password screen. `playerId` is the player it is for; `actorId` whose screen it was (the player, or their parent). */
export function setPasswordConsentStatement(database: D1Database, input: { at: string; actorId: string; playerId: string; respondent: "player" | "guardian"; onlyIf: { sql: string; binds: unknown[] } }): D1PreparedStatement {
  return database.prepare(`INSERT INTO account_consents(id, kind, version, accepted_at, actor_account_id, account_id, respondent) SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${input.onlyIf.sql}`)
    .bind(crypto.randomUUID(), SET_PASSWORD_CONSENT, PRIVACY_VERSION, input.at, input.actorId, input.playerId, input.respondent, ...input.onlyIf.binds);
}
