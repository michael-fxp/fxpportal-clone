import { db } from "./db";
import { effectiveHubs, ROLES } from "@/lib/hubs";
import type { HubKey, Role } from "@/lib/hubs";
import { can } from "@/lib/permissions";
import { containsSql } from "./sql-text";

export { ROLES };
export type { Role };
export type Status = "invited" | "active" | "disabled";
export type UserRow = { id: string; email: string; name: string; role: Role; status: Status; createdAt: string; hubs: HubKey[]; isPlayerApprover: boolean; /** Issue #724: the GHL user of a Highlight Editor. */ ghlUserId: string | null; /** Plan 0108: the Funds received permission. Only on the single-user read. */ isFundsReviewer?: boolean; /** Issue #176: the VAT decision permission. Only on the single-user read. */ isVatReviewer?: boolean; /** Issue #344: the funds approver. Only on the single-user read. */ isFundsApprover?: boolean };

/*
 * Helpers take an optional database so the admin handlers can run against a test database. Without one they use the Worker's binding.
 */
async function query<T>(sql: string, values: unknown[], database?: D1Database): Promise<T[]> {
  return (await (database ?? await db()).prepare(sql).bind(...values).all<T>()).results;
}
async function first<T>(sql: string, values: unknown[], database?: D1Database): Promise<T | undefined> {
  return (await (database ?? await db()).prepare(sql).bind(...values).first<T>()) ?? undefined;
}

export async function assertAdmin(actorId: string) {
  const actor = await first<{ role: Role; status: Status }>("SELECT role,status FROM account WHERE id=?", [actorId]);
  if (!actor || !can(actor, "users.manage") || actor.status !== "active") throw new Response("Forbidden", { status: 403 });
}

export function userOrderBy(sort: string, direction: string) {
  const columns: Record<string, string> = { name: "u.name", role: "u.role", status: "u.status", createdAt: "u.createdAt" };
  return `${Object.hasOwn(columns, sort) ? columns[sort] : columns.createdAt} ${direction === "asc" ? "ASC" : "DESC"},u.id ASC`;
}

type StoredUser = Omit<UserRow, "hubs" | "isPlayerApprover"> & { is_player_approver: number };

/** Stored hub rows for the given accounts, keyed by account id. */
async function hubRows(ids: string[], database?: D1Database) {
  const byUser = new Map<string, string[]>();
  if (!ids.length) return byUser;
  for (const row of await query<{ user_id: string; hub: string }>(`SELECT user_id,hub FROM user_hub_access WHERE user_id IN (${ids.map(() => "?").join(",")})`, ids, database)) {
    byUser.set(row.user_id, [...(byUser.get(row.user_id) ?? []), row.hub]);
  }
  return byUser;
}

async function withHubs(users: StoredUser[], database?: D1Database): Promise<UserRow[]> {
  const stored = await hubRows(users.map(user => user.id), database);
  return users.map(({ is_player_approver, ...user }) => ({ ...user, isPlayerApprover: is_player_approver === 1, hubs: effectiveHubs(user.role, stored.get(user.id) ?? []) }));
}

export async function listUsers(q: string, role: string, status: string, page: number, sort = "createdAt", direction = "desc", pageSize = 25) {
  const where: string[] = [], values: unknown[] = [];
  if (q) { where.push(`(${containsSql("u.name")} OR ${containsSql("u.email")})`); values.push(q, q); }
  if ((ROLES as readonly string[]).includes(role)) { where.push("u.role=?"); values.push(role); }
  if (["invited", "active", "disabled"].includes(status)) { where.push("u.status=?"); values.push(status); }
  const clause = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const total = await first<{ count: number }>(`SELECT count(*) count FROM account u ${clause}`, values);
  const rows = await query<StoredUser>(`SELECT u.id,u.email,u.name,u.role,u.status,u.createdAt,u.is_player_approver,u.ghl_user_id AS ghlUserId FROM account u ${clause} ORDER BY ${userOrderBy(sort, direction)} LIMIT ? OFFSET ?`, [...values, pageSize, (page - 1) * pageSize]);
  return { rows: await withHubs(rows), total: total?.count ?? 0 };
}

export async function userById(id: string, database?: D1Database) {
  const user = await first<StoredUser & { is_funds_reviewer: number; is_vat_reviewer: number; is_funds_approver: number; whatsapp: string | null }>("SELECT u.id,u.email,u.name,u.role,u.status,u.createdAt,u.is_player_approver,u.is_funds_reviewer,u.is_vat_reviewer,u.is_funds_approver,u.whatsapp,u.ghl_user_id AS ghlUserId FROM account u WHERE u.id=?", [id], database);
  if (!user) return undefined;
  const { is_funds_reviewer, is_vat_reviewer, is_funds_approver, whatsapp, ...rest } = user;
  return { ...(await withHubs([rest], database))[0], isFundsReviewer: is_funds_reviewer === 1, isVatReviewer: is_vat_reviewer === 1, isFundsApprover: is_funds_approver === 1, whatsapp: whatsapp ?? "" };
}

/** Active admins who hold the Player Approver flag, other than the given account. Zero means that account is the last approver. */
export async function otherActiveApprovers(exceptId: string, database?: D1Database) {
  return (await first<{ n: number }>("SELECT count(*) n FROM account WHERE role='admin' AND status='active' AND is_player_approver=1 AND id<>?", [exceptId], database))?.n ?? 0;
}

/** Statements that replace a user's stored hubs; run them inside the caller's batch. */
export async function hubStatements(userId: string, hubs: readonly HubKey[], database?: D1Database) {
  const target = database ?? await db();
  return [
    target.prepare("DELETE FROM user_hub_access WHERE user_id=?").bind(userId),
    ...hubs.map(hub => target.prepare("INSERT INTO user_hub_access (user_id,hub) VALUES (?,?)").bind(userId, hub)),
  ];
}

export async function audit(actor: string, action: string, affected: string, metadata: Record<string, string> = {}, database?: D1Database) {
  await (database ?? await db()).prepare("INSERT INTO audit_events (id,actor_user_id,action,affected_user_id,metadata_json) VALUES (lower(hex(randomblob(16))),?,?,?,?)").bind(actor, action, affected, JSON.stringify(metadata)).run();
}

export type AuditEvent = { id: string; action: string; metadata_json: string; created_at: string; actor_name: string | null; actor_email: string | null };
export async function auditEvents(userId: string, database?: D1Database) {
  return query<AuditEvent>("SELECT e.id,e.action,e.metadata_json,e.created_at,a.name actor_name,a.email actor_email FROM audit_events e LEFT JOIN account a ON a.id=e.actor_user_id WHERE e.affected_user_id=? ORDER BY e.created_at DESC LIMIT 30", [userId], database);
}
