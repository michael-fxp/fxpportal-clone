/**
 * R3.1 (issue #592, spec 7.4): the settings the payment, check-in, opportunity and link rules read. One table of definitions is the only place a key, its label, its kind, its
 * default and its limits are written; the reader, the save route and the Settings card all take them from here. Values live in `portal_settings` (migration 0033), one row per key,
 * as text. A row that is missing or does not parse is the default, so a rule is never judged on a bad setting.
 *
 * Later R3 work reads a value with `readR3Settings(database)` (for example `(await readR3Settings(database)).link_min_hours`). Nothing else in the portal names these keys.
 * This module imports nothing at run time, so the Settings card (a client component) can use the same definitions.
 */
export type R3Kind = "minor" | "percent" | "days" | "hours" | "boolean" | "text";
type R3Value = { minor: number; percent: number; days: number; hours: number; boolean: boolean; text: string };

type Definition<K extends R3Kind = R3Kind, Key extends string = string> = {
  key: Key; label: string; help: string; kind: K; default: R3Value[K];
  /** Numbers: the smallest and largest value saved (inclusive). */
  min?: number; max?: number;
  /** The tolerance is a money rule: only the funds approver changes it (as `fx_tolerance_minor` already is). */
  approverOnly?: boolean;
  /** An older key that holds the same rule. A save writes both, so the code that still reads it keeps working. */
  legacyKey?: string;
};
const define = <const K extends R3Kind, const Key extends string>(definition: Definition<K, Key>) => definition;

/** Spec 3.2's two legal lines (the email footer; the footer reads this setting). */
export const FOOTER_LEGAL_LINE_DEFAULT = "FUTXPERFORM LTD · Company No. HE 496549 · VAT CY60385486U\n20 Dimou Irodotou, Kato Platres, 4815 Limassol, Cyprus";
export const FOOTER_LEGAL_LINE_MAX = 300;

export const R3_DEFINITIONS = [
  define({ key: "short_payment_tolerance_percent", label: "Short payment tolerance (%)", kind: "percent", default: 1, min: 0, max: 100, approverOnly: true,
    help: "A payment short by up to this percent of the amount due counts as paid in full, up to the cap below." }),
  // The cap is the old flat tolerance (`fx_tolerance_minor`, 15.00 EUR): migration 0111 copies it here, and a save writes both.
  define({ key: "short_payment_tolerance_cap_minor", label: "Short payment tolerance cap", kind: "minor", default: 1500, min: 0, max: 10000, approverOnly: true, legacyKey: "fx_tolerance_minor",
    help: "The most a payment may be short and still count as paid in full, in EUR. Default 15.00." }),
  define({ key: "checkin_interval_days", label: "Check-in interval (days)", kind: "days", default: 14, min: 1, max: 365, help: "Days between one check-in and the next." }),
  define({ key: "checkin_missed_after_days", label: "Check-in missed after (days)", kind: "days", default: 3, min: 1, max: 365, help: "Days with no answer before a check-in counts as missed." }),
  define({ key: "checkin_guarantee_line", label: "Check-in guarantee line", kind: "boolean", default: false, approverOnly: true, help: "Off until the team turns it on: the check-in emails then carry the guarantee line." }),
  define({ key: "opportunity_reply_hours", label: "Opportunity reply window (hours)", kind: "hours", default: 48, min: 1, max: 720, help: "Hours a player has to reply to a matched opportunity." }),
  define({ key: "opportunity_reminder_hours", label: "Opportunity reminder at (hours)", kind: "hours", default: 42, min: 1, max: 720, help: "Hours after the opportunity was sent when the reminder goes. Less than the reply window." }),
  define({ key: "link_min_hours", label: "Minimum link life (hours)", kind: "hours", default: 72, min: 1, max: 720, help: "A payment link stays open at least this long." }),
  define({ key: "link_no_held_date_days", label: "Link life with no held date (days)", kind: "days", default: 30, min: 1, max: 365, help: "How long a payment link stays open when no date is held for the player." }),
  define({ key: "email_footer_legal_line", label: "Email footer legal line", kind: "text", default: FOOTER_LEGAL_LINE_DEFAULT,
    help: "The legal lines at the bottom of every email. Exactly two non-empty lines. The GHL email template (docs/email/fxp-email-template.html) is a static copy: after you change this, regenerate it (mail:preview) and paste it into GHL again." }),
] as const;

export type R3Definition = (typeof R3_DEFINITIONS)[number];
export type R3Key = R3Definition["key"];
export type R3Settings = { [D in R3Definition as D["key"]]: R3Value[D["kind"]] };
export const R3_KEYS: readonly R3Key[] = R3_DEFINITIONS.map(definition => definition.key);
export const r3Definition = (key: string): R3Definition | undefined => R3_DEFINITIONS.find(definition => definition.key === key);
export const R3_DEFAULTS = Object.fromEntries(R3_DEFINITIONS.map(definition => [definition.key, definition.default])) as R3Settings;

const NUMBER = /^\d{1,6}(\.\d{1,2})?$/;
/** A number kind's value from a number or its text; undefined when it is not one, is not a whole number (minor, days and hours are whole) or is outside the limits. */
function numberOf(definition: Definition, raw: unknown): number | undefined {
  const value = typeof raw === "number" ? raw : typeof raw === "string" && NUMBER.test(raw.trim()) ? Number(raw.trim()) : NaN;
  if (!Number.isFinite(value) || (definition.kind !== "percent" && !Number.isInteger(value)) || Math.round(value * 100) !== value * 100) return undefined;
  if (definition.min !== undefined && value < definition.min) return undefined;
  if (definition.max !== undefined && value > definition.max) return undefined;
  return value;
}

/**
 * One value parsed at the boundary: from a stored row (text) or a request body (number, boolean or text). Undefined when it is not valid for the key's kind.
 * Booleans are stored as "on" and "off", as the other switches in `portal_settings` are.
 */
export function parseR3Value(definition: R3Definition, raw: unknown): R3Settings[R3Key] | undefined {
  if (definition.kind === "boolean") return typeof raw === "boolean" ? raw : raw === "on" ? true : raw === "off" ? false : undefined;
  if (definition.kind === "text") {
    if (typeof raw !== "string") return undefined;
    const text = raw.replace(/\r\n?/g, "\n").trim();
    const lines = text.split("\n").map(line => line.trim());
    // The footer prints exactly two legal lines (spec 3.2).
    return lines.length === 2 && lines.every(Boolean) && text.length <= FOOTER_LEGAL_LINE_MAX && !/[\u0000-\u0009\u000b-\u001f\u007f]/.test(text) ? lines.join("\n") : undefined;
  }
  return numberOf(definition, raw);
}
/** The text stored in `portal_settings` for a parsed value. */
export const storedR3Value = (value: R3Settings[R3Key]) => typeof value === "boolean" ? (value ? "on" : "off") : String(value);

/** What the settings are for a set of stored rows: each key parsed, the default for any that is missing or invalid. */
export function r3SettingsFrom(rows: readonly { key: string; value: string }[]): R3Settings {
  const settings: Record<string, unknown> = { ...R3_DEFAULTS };
  for (const row of rows) {
    const definition = r3Definition(row.key);
    const value = definition && parseR3Value(definition, row.value);
    if (definition && value !== undefined) settings[definition.key] = value;
  }
  return settings as R3Settings;
}

/** The reminder must come before the reply window. */
export const reminderBeforeReply = (settings: Pick<R3Settings, "opportunity_reply_hours" | "opportunity_reminder_hours">) => settings.opportunity_reminder_hours < settings.opportunity_reply_hours;

/** A check-in must come round after the time to answer it: the interval is longer than the missed-after days (else a new check-in falls due before the old one can be missed). */
export const intervalAfterMissed = (settings: Pick<R3Settings, "checkin_interval_days" | "checkin_missed_after_days">) => settings.checkin_interval_days > settings.checkin_missed_after_days;

/**
 * The R3 settings now. A failed read is the defaults, so a rule is never judged on no setting.
 * When the stored reminder does not come before the reply window, both are the defaults; so are the check-in interval and missed-after days when the interval is not longer.
 */
export async function readR3Settings(database: D1Database): Promise<R3Settings> {
  try {
    const { results } = await database.prepare(`SELECT key, value FROM portal_settings WHERE key IN (${R3_KEYS.map(() => "?").join(",")})`).bind(...R3_KEYS).all<{ key: string; value: string }>();
    const settings = r3SettingsFrom(results);
    return {
      ...settings,
      ...(reminderBeforeReply(settings) ? {} : { opportunity_reply_hours: R3_DEFAULTS.opportunity_reply_hours, opportunity_reminder_hours: R3_DEFAULTS.opportunity_reminder_hours }),
      ...(intervalAfterMissed(settings) ? {} : { checkin_interval_days: R3_DEFAULTS.checkin_interval_days, checkin_missed_after_days: R3_DEFAULTS.checkin_missed_after_days }),
    };
  } catch { console.error(JSON.stringify({ event: "r3_settings_read_failed" })); return { ...R3_DEFAULTS }; }
}
