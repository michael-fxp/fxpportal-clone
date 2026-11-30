import type { AppEnvironment } from "./version";

/**
 * Issue #329: the GHL sync switch on staging. One `portal_settings` row (`GHL_SYNC_SETTING`) whose value is the moment it turns off (ISO, set by the server,
 * `GHL_SYNC_MINUTES` after it was turned on). `updated_by` is the admin who turned it on. No row means off.
 */
export const GHL_SYNC_SETTING = "ghl_staging_writes";
export const GHL_SYNC_MINUTES = 60;

/** How the switch was read: no row, a row (with its expiry), or a failed read. */
export type GhlSyncRead = { state: "absent" } | { state: "failed" } | { state: "set"; until: string };

export type WriteGateReason = "read_only_setting" | "setting_allows" | "staging_off" | "staging_on" | "staging_expired" | "staging_read_failed";
export type WriteGate = { readOnly: boolean; reason: WriteGateReason };

/**
 * The GHL_READ_ONLY setting. Absent or empty means off (production). Anything else means on, except an explicit false, 0, no or off, so a mistyped value
 * fails safe (writes stay skipped) instead of letting a write reach the production location.
 */
export const isReadOnly = (value: string | undefined) => value !== undefined && !/^(false|0|no|off)?$/i.test(value.trim());

/**
 * The one rule that decides whether the portal may write to GHL (issue #329, owner decisions of 29 Nov 2026). Pure: no read, no clock.
 * - Production, local and stub runs: GHL_READ_ONLY alone decides, as before. The switch is ignored.
 * - Staging: writable only when the switch row was read without error, exists and has not expired (`now` before its expiry). Anything else is read-only,
 *   whatever GHL_READ_ONLY says, because staging uses the production GHL location (plan 0055, plan 0081).
 */
export function ghlWriteGate(input: { environment: AppEnvironment; readOnlySetting: string | undefined; sync: GhlSyncRead; now: number }): WriteGate {
  if (input.environment !== "staging") return isReadOnly(input.readOnlySetting) ? { readOnly: true, reason: "read_only_setting" } : { readOnly: false, reason: "setting_allows" };
  const { sync } = input;
  if (sync.state === "failed") return { readOnly: true, reason: "staging_read_failed" };
  if (sync.state === "absent") return { readOnly: true, reason: "staging_off" };
  const until = Date.parse(sync.until);
  if (!Number.isFinite(until) || !(input.now < until)) return { readOnly: true, reason: "staging_expired" };
  return { readOnly: false, reason: "staging_on" };
}

/** When a switch turned on at `now` turns off: `GHL_SYNC_MINUTES` later (ISO). The server sets it, never the client. */
export const ghlSyncUntil = (now: number) => new Date(now + GHL_SYNC_MINUTES * 60_000).toISOString();

/** What the Settings card and the staff shell tag show. `on` holds who turned it on, when, and when it turns off. */
export type GhlSyncState = { on: false } | { on: true; until: string; since: string; byId: string | null; byName: string | null };
