import { setPasswordSql } from "../../src/server/credentials";
import { bankSeedStatements } from "../../src/lib/opportunity-bank";
import type { BankSeedRow } from "../../src/lib/opportunity-bank";
import BANK_ROWS from "./opportunity-bank-rows.json";

/**
 * Staging's made-up data (plan 0081, Stage 5b). Committed and safe to repeat. Every account is @example.test with an invented name, and every contact ID starts with `seed-`. GHL contact data is not part of it: it enters only through the search seed.
 * Pure: `scripts/staging-seed.ts` runs these statements, and the tests run them on a local D1. Passwords come in as hashes, from STAGING_SEED_PASSWORD in the process environment.
 */
export const SEED_DOMAIN = "example.test";
export const SEED_ACCOUNT_IDS = ["seed-admin", "seed-closer", "seed-staff", "seed-editor", "seed-invited", "seed-disabled", "seed-player-adult", "seed-player-15", "seed-player-17", "seed-player-migrated"] as const;
/** The minimum for STAGING_SEED_PASSWORD. Staging has no Cloudflare Access (Decision 17), so sign-in is the only gate between the public internet and every real contact. */
export const SEED_PASSWORD_MINIMUM = 32;
/** Issue #487: the migrated existing player's contact (`seed-player-migrated`). */
export const MIGRATED_CONTACT_ID = "seed-contact-migrated";

const NAMES: Record<(typeof SEED_ACCOUNT_IDS)[number], { name: string; role: string; status: string; mustChange?: boolean }> = {
  "seed-admin": { name: "Alma Seedadmin", role: "admin", status: "active" },
  "seed-closer": { name: "Cal Seedcloser", role: "closer", status: "active" },
  "seed-staff": { name: "Stef Seedstaff", role: "staff", status: "active" },
  "seed-editor": { name: "Edda Seededitor", role: "staff", status: "active" },
  "seed-invited": { name: "Ines Seedinvited", role: "staff", status: "invited", mustChange: true },
  "seed-disabled": { name: "Dov Seeddisabled", role: "staff", status: "disabled" },
  "seed-player-adult": { name: "Ada Seedplayer", role: "player", status: "active" },
  "seed-player-15": { name: "Finn Seedplayer", role: "player", status: "active" },
  "seed-player-17": { name: "Sena Seedplayer", role: "player", status: "active" },
  "seed-player-migrated": { name: "Mika Seedmigrated", role: "player", status: "active" },
};
const VIDEO_STATUSES = ["uploaded", "admin_review", "files_missing", "ready_for_editing", "editing", "final_review", "player_review", "revision", "done"] as const;
const SUBMISSION_IDS = ["seed-sub-adult", "seed-sub-15", "seed-sub-17", "seed-sub-pending"] as const;

export const SEED_OBJECT_KEYS: readonly string[] = ["submissions/seed-sub-adult/receipt.pdf", "submissions/seed-sub-15/receipt.png"];
/** Small, real files: the first bytes are what the receipt check reads. */
export const seedObjects = (): { key: string; bytes: Uint8Array; contentType: string }[] => [
  { key: SEED_OBJECT_KEYS[0], contentType: "application/pdf", bytes: new TextEncoder().encode("%PDF-1.4\n% Made-up seed receipt\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n") },
  { key: SEED_OBJECT_KEYS[1], contentType: "image/png", bytes: Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64")) },
];

const quote = (value: string | number | null) => value === null ? "NULL" : typeof value === "number" ? String(value) : `'${value.replaceAll("'", "''")}'`;
const values = (...items: (string | number | null)[]) => items.map(quote).join(",");

export function seedStatements(options: { passwordHash: string; defaultPasswordHash: string; at?: string; tables: string[] }): string[] {
  const at = options.at ?? new Date().toISOString(), out: string[] = [], has = (table: string) => options.tables.includes(table);
  for (const id of SEED_ACCOUNT_IDS) {
    const { name, role, status, mustChange } = NAMES[id];
    out.push(`INSERT INTO account(id,name,email,emailVerified,role,status,password_reset_required,must_change_password) VALUES (${values(id, name, `${id}@${SEED_DOMAIN}`, status === "active" ? 1 : 0, role, status, 0, mustChange ? 1 : 0)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,email=excluded.email,role=excluded.role,status=excluded.status,must_change_password=excluded.must_change_password;`);
    out.push(setPasswordSql(id, id === "seed-invited" ? options.defaultPasswordHash : options.passwordHash, `seed-credential-${id}`, at));
  }
  out.push(`INSERT OR IGNORE INTO user_hub_access(user_id,hub) VALUES ('seed-editor','highlight_editors');`);
  out.push(`INSERT OR REPLACE INTO user_hub_access(user_id,hub) VALUES ('seed-staff','player_management');`);
  out.push(`INSERT OR REPLACE INTO invitations(id,user_id,expires_at) VALUES ('seed-invitation','seed-invited',datetime('now','+30 days'));`);

  const submission = (id: string, player: string, contact: string | null, status: string, guardian: string | null, files: string, accountId: string | null) => `INSERT OR REPLACE INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,guardian_email,ghl_contact_id,answers_json,files_json,status,version,submitted_by_user_id,submitted_by_email,player_account_id) VALUES (${values(id, at, at, at, player, guardian, contact, JSON.stringify({ firstName: player.split("@")[0], lastName: "Seedplayer", playerEmail: player, guardianEmail: guardian ?? "", program: "Single Window", consent: true }), files, status, 1, "seed-closer", `seed-closer@${SEED_DOMAIN}`, accountId)});`;
  const receipt = (key: string, type: string) => JSON.stringify([{ key, type, name: key.split("/").pop(), size: 100 }]);
  out.push(submission("seed-sub-adult", `seed-player-adult@${SEED_DOMAIN}`, "seed-contact-adult", "approved", null, receipt(SEED_OBJECT_KEYS[0], "application/pdf"), "seed-player-adult"));
  out.push(submission("seed-sub-15", `seed-player-15@${SEED_DOMAIN}`, "seed-contact-15", "approved", `seed-parent-15@${SEED_DOMAIN}`, receipt(SEED_OBJECT_KEYS[1], "image/png"), "seed-player-15"));
  out.push(submission("seed-sub-17", `seed-player-17@${SEED_DOMAIN}`, "seed-contact-17", "approved", null, "[]", "seed-player-17"));
  out.push(submission("seed-sub-pending", `seed-pending@${SEED_DOMAIN}`, null, "pending_review", null, "[]", null));
  for (const id of SUBMISSION_IDS.slice(0, 3)) out.push(`INSERT OR REPLACE INTO onboarding_decisions(id,submission_id,decision,from_status,actor_user_id,decided_at,ghl_contact_id) VALUES (${values(`seed-decision-${id}`, id, "approved", "pending_review", "seed-admin", at, id.replace("seed-sub-", "seed-contact-"))});`);
  const entry = (id: string, side: "debit" | "credit", account: string, submissionId: string, type: string) => `INSERT OR REPLACE INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,ghl_contact_id,entry_type,actor_user_id,entry_key,created_at) VALUES (${values(`${id}-${side}`, id, side, account, 120000, "USD", submissionId, submissionId.replace("seed-sub-", "seed-contact-"), type, "seed-admin", id, at)});`;
  for (const id of SUBMISSION_IDS.slice(0, 3)) { const entryId = `seed-price-${id}`; out.push(entry(entryId, "debit", "receivable", id, "price"), entry(entryId, "credit", "sales", id, "price")); }
  out.push(`INSERT OR REPLACE INTO payment_installments(id,submission_id,revision,seq,due_date,amount_minor,requires_approval,created_by_user_id,created_at) VALUES (${values("seed-installment-1", "seed-sub-adult", 1, 1, "2030-01-15", 60000, 0, "seed-admin", at)});`);
  out.push(`INSERT OR REPLACE INTO player_profiles(id,user_id,date_of_birth,guardian_required) VALUES ('seed-profile-15','seed-player-15','2011-06-01',1);`);
  out.push(`INSERT OR REPLACE INTO guardian_contacts(id,player_profile_id,name,email,phone,relationship) VALUES (${values("seed-guardian-15", "seed-profile-15", "Gwen Seedparent", `seed-parent-15@${SEED_DOMAIN}`, "+15550100", "parent")});`);
  if (has("player_cvs")) out.push(`INSERT OR REPLACE INTO player_cvs(contact_id,player_account_id,player_name,source,status,created_at,updated_at) VALUES (${values("seed-contact-adult", "seed-player-adult", "Ada Seedplayer", "own", "own_check", at, at)});`);
  if (has("player_videos")) VIDEO_STATUSES.forEach((status, index) => {
    const id = `seed-video-${status}`;
    out.push(`INSERT OR REPLACE INTO player_videos(id,ghl_contact_id,player_name,status,assigned_editor_id,created_at,updated_at) VALUES (${values(id, `seed-contact-video-${index}`, `Seed Video ${index + 1}`, status, ["editing", "final_review", "revision"].includes(status) ? "seed-editor" : null, at, at)});`);
    if (has("player_video_files")) out.push(`INSERT OR REPLACE INTO player_video_files(id,video_id,kind,url,created_at) VALUES (${values(`${id}-clip`, id, "clip", `https://${SEED_DOMAIN}/${id}.mp4`, at)});`);
  });
  // Issue #487: a migrated existing player (imported Active, no registration, no CV or video row) who lands on the live Home: the W5 screenshot and /fxp-qa use it.
  if (has("player_contacts") && has("player_account_contacts")) {
    const list = JSON.stringify({ name: "Mika Seedmigrated", window: "Single", passportRegion: "EU", passportCountry: ["ES"], positions: ["CM"], partners: [], cvUrl: "", videoUrl: "", tmUrl: "", preferredCountries: [], club: "", paymentPlan: "", dateOfBirth: "2002-04-10" });
    out.push(`INSERT INTO player_contacts(contact_id,first_name,last_name,email,status,list_json,added_by,created_at,updated_at,migrated_live_at) VALUES (${values(MIGRATED_CONTACT_ID, "Mika", "Seedmigrated", `seed-player-migrated@${SEED_DOMAIN}`, "active", list, "seed", at, at, at)}) ON CONFLICT(contact_id) DO UPDATE SET migrated_live_at=coalesce(player_contacts.migrated_live_at, excluded.migrated_live_at);`);
    out.push(`INSERT OR IGNORE INTO player_account_contacts(account_id,contact_id,created_by) VALUES (${values("seed-player-migrated", MIGRATED_CONTACT_ID, "seed-admin")});`);
  }
  // Issue #462: the Opportunity Bank's export rows (migration 0097), so a wipe does not leave the bank empty. OR IGNORE keeps a row staff edited.
  if (has("opportunity_bank")) out.push(...bankSeedStatements(BANK_ROWS as BankSeedRow[], true));
  return out;
}
