/**
 * Issue #337 (PRD "Email redesign (Black Card)", PR B; Senior Developer decisions 1 and 2): the once-per-event claim of the portal's event emails (24, 25, 26, 28 and 30).
 *
 * Modelled on the scheduled-send claim of the payment jobs (`claim` in payment-flow-jobs.ts): before a send, the caller inserts the key
 * `mail:<email no>:<event id>:<recipient hash>` into `scheduled_sends` with `ON CONFLICT DO NOTHING`, and sends only when that insert added the row. With a guard, the insert
 * runs only while the guard's SQL still holds, in the same statement, so the email is checked again at the moment it is claimed. Two runs at the same time, or a retry, send one
 * copy. A send that fails after its claim is not sent again (a missed email is preferred to a duplicate). No migration: the keys reuse `scheduled_sends`; the WhatsApp retry job
 * reads only `reminder:%:wa` keys, so the `mail:` prefix never collides with it.
 *
 * The recipient hash is the SHA-256 of the trimmed, lowercased address: no address goes into a key or a log. `recipients` drops empty addresses and keeps one entry per address
 * (the first audience given wins), so a player, payer and parent who share an address get one copy.
 */

/** A condition the claim re-checks in its own statement: SQL and its binds. */
export type MailGuard = { sql: string; binds: unknown[] };
/** Who an event email goes to. The caller lists them in priority order: the first audience of a shared address decides its wording. */
export type MailAudience = "player" | "payer" | "parent";
export type MailTarget = { audience: MailAudience; to: string };

const hex = (buffer: ArrayBuffer) => [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");
/** The address as the claim compares it: trimmed and lowercased. */
export const normalAddress = (address: string) => address.trim().toLowerCase();
/** SHA-256 (hex) of the normalised address. */
export const recipientHash = async (address: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalAddress(address))));
/** The claim key. `email` is the design number ("24"), `event` the event id (no address in it). */
export const mailClaimKey = (email: string, event: string, hash: string) => `mail:${email}:${event}:${hash}`;

/** One entry per address, in the order given; empty or missing addresses are left out. The address is kept trimmed (the mailer gets it as stored). */
export function recipients(list: readonly { audience: MailAudience; to: string | null | undefined }[]): MailTarget[] {
  const seen = new Set<string>(), out: MailTarget[] = [];
  for (const item of list) {
    const to = (item.to ?? "").trim(), key = normalAddress(to);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ audience: item.audience, to });
  }
  return out;
}

/** Claims one email for one event and recipient. True only for the one caller whose insert added the key, and only while the guard holds when the insert runs. */
export async function claimMail(database: D1Database, input: { email: string; event: string; to: string }, at: string, guard?: MailGuard): Promise<boolean> {
  const key = mailClaimKey(input.email, input.event, await recipientHash(input.to));
  const result = guard
    ? await database.prepare(`INSERT INTO scheduled_sends(key, sent_at) SELECT ?, ? WHERE ${guard.sql} ON CONFLICT(key) DO NOTHING`).bind(key, at, ...guard.binds).run()
    : await database.prepare("INSERT INTO scheduled_sends(key, sent_at) VALUES (?, ?) ON CONFLICT(key) DO NOTHING").bind(key, at).run();
  return result.meta.changes === 1;
}

/**
 * Sends one event email to each target once: claim, then `deliver` (which builds the email for the target's audience and sends it through the guarded mailer). Answers how many were
 * claimed. Never throws: a failed delivery is logged by event name only and its key stays claimed.
 */
export async function sendOnce(database: D1Database, input: { email: string; event: string; targets: readonly MailTarget[]; at: string; guard?: MailGuard; deliver: (target: MailTarget) => Promise<unknown> }): Promise<number> {
  let claimed = 0;
  for (const target of input.targets) {
    try {
      if (!(await claimMail(database, { email: input.email, event: input.event, to: target.to }, input.at, input.guard))) continue;
      claimed++;
      await input.deliver(target);
    } catch { console.error(JSON.stringify({ event: "mail_once_failed", email: input.email })); }
  }
  return claimed;
}

/**
 * Issue #337, Senior Developer decision 6 (email 25, no backfill): the time this email's sender first ran on this database, stored once as the `mail:launch:<email>` row of
 * `scheduled_sends` (its `sent_at`). The first run writes it; every later run reads the same value. Only events at or after it send, so an offer that ended before the release
 * gets nothing.
 */
export async function launchedAt(database: D1Database, email: string, at: string): Promise<string> {
  const key = `mail:launch:${email}`;
  await database.prepare("INSERT INTO scheduled_sends(key, sent_at, completed_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING").bind(key, at, at).run();
  return (await database.prepare("SELECT sent_at FROM scheduled_sends WHERE key = ?").bind(key).first<{ sent_at: string }>())?.sent_at ?? at;
}
