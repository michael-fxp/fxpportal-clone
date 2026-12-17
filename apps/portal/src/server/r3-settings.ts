import { intervalAfterMissed, parseR3Value, r3Definition, readR3Settings, reminderBeforeReply, storedR3Value } from "@/lib/r3-settings";
import type { R3Settings } from "@/lib/r3-settings";
import { APPROVER_ONLY, reviewerGate, settingStatement } from "./payment-flow";
import type { FlowDeps } from "./payment-flow";
import { canWithSettings } from "./permissions";
import { audit } from "./users";

const json = (body: Record<string, unknown>, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/**
 * GET and PUT /api/settings/r3 (issue #592): the R3 settings, for a funds reviewer (the gate of the payment settings). PUT takes `{ <key>: value }` for the keys to change; every value is
 * parsed by its definition and the whole request is refused when one is bad (400, nothing saved). The tolerance keys are the funds approver's only (403, as `fx_tolerance_minor` is).
 * A key with a `legacyKey` (the tolerance cap) is saved under both keys. The change goes to the audit log with the keys and values (none is a secret).
 */
export async function r3SettingsRoute(request: Request, deps: FlowDeps, user: Parameters<typeof reviewerGate>[2]): Promise<Response> {
  try {
    const denial = await reviewerGate(request, deps, user);
    if (denial) return denial;
    if (request.method === "GET") return json({ settings: await readR3Settings(deps.database) });
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Invalid request." }, 400);
    const changes: { key: string; value: R3Settings[keyof R3Settings]; legacyKey?: string; approverOnly?: boolean }[] = [];
    for (const [key, raw] of Object.entries(body)) {
      const definition = r3Definition(key);
      if (!definition) return json({ error: "Unknown setting." }, 400);
      const value = parseR3Value(definition, raw);
      if (value === undefined) return json({ error: `Check ${definition.label}: ${definition.help}`, fields: { [key]: definition.help } }, 400);
      changes.push({ key, value, ...("legacyKey" in definition ? { legacyKey: definition.legacyKey } : {}), ...("approverOnly" in definition ? { approverOnly: true } : {}) });
    }
    if (changes.some(change => change.approverOnly) && !(await canWithSettings(deps.database, user!, "funds.approve"))) return json({ error: APPROVER_ONLY }, 403);
    const merged = { ...await readR3Settings(deps.database), ...Object.fromEntries(changes.map(change => [change.key, change.value])) } as R3Settings;
    if (!reminderBeforeReply(merged)) return json({ error: "The reminder must come before the end of the reply window.", fields: { opportunity_reminder_hours: "Enter fewer hours than the reply window." } }, 400);
    if (!intervalAfterMissed(merged)) return json({ error: "The check-in interval must be longer than the days before a check-in counts as missed.", fields: { checkin_interval_days: "Enter more days than the missed-after days." } }, 400);
    const at = new Date((deps.now ?? Date.now)()).toISOString();
    const statements = changes.flatMap(change => [change.key, ...(change.legacyKey ? [change.legacyKey] : [])].map(key => settingStatement(deps.database, key, storedR3Value(change.value), at, user!.id)));
    if (statements.length) await deps.database.batch(statements);
    console.log(JSON.stringify({ event: "r3_settings_changed" }));
    if (changes.length) await audit(user!.id, "settings.r3_changed", user!.id, Object.fromEntries(changes.map(change => [change.key, storedR3Value(change.value)])), deps.database).catch(() => console.error(JSON.stringify({ event: "audit_failed" })));
    return json({ ok: true, settings: await readR3Settings(deps.database) });
  } catch { console.error(JSON.stringify({ event: "r3_settings_failed" })); return json({ error: "The settings could not be saved. Try again." }, 500); }
}
