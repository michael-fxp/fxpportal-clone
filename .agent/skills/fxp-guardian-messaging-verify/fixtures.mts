/**
 * Test data for fxp-guardian-messaging-verify. Run by verify.mjs through tsx with apps/portal as the working directory; prints JSON on stdout and writes nothing itself.
 * The players reuse the payment-flow seed shapes (src/server/payment-flow-seed.ts) under the `e606verify` prefix. The guardian is never made here: staff "Invite parent" makes it.
 *
 *   E606_PASSWORD=... tsx fixtures.mts     {"slots":[...],"create":{slot:sql},"password":{slot:sql},"passwordFor":{"<account id>":sql}}
 */
import { hashPassword } from "../../../apps/portal/src/server/password";
import { setPasswordSql } from "../../../apps/portal/src/server/credentials";
import { clearSeedPlayerSql, seedPlayerSql } from "../../../apps/portal/src/server/payment-flow-seed";
import type { SeedState } from "../../../apps/portal/src/server/payment-flow-seed";

export const PREFIX = "e606verify";
/**
 * alex and blair are the guardian's two children (funds received, full portal). casey is held by the payment gate (#438). dana waits for the Terms and the first proof: the
 * guardian sends both for her (#605 AC4), so verify.mjs makes her again on every run.
 */
export const SLOTS = [
  { slot: "alex", state: "funds_received", first: "Alex", code: "E6VALX" },
  { slot: "blair", state: "funds_received", first: "Blair", code: "E6VBLR" },
  { slot: "casey", state: "awaiting_payment", first: "Casey", code: "E6VCSY" },
  { slot: "dana", state: "terms", first: "Dana", code: "E6VDNA" },
] as const satisfies readonly { slot: string; state: SeedState; first: string; code: string }[];
export type Slot = (typeof SLOTS)[number]["slot"];

export const accountId = (slot: string) => `${PREFIX}-${slot}`;
export const submissionId = (slot: string) => `${PREFIX}-sub-${slot}`;
export const emailOf = (slot: string) => `delivered+${PREFIX}-${slot}@resend.dev`;
export const nameOf = (first: string) => `E606 Verify ${first}`;

const SEED_CODES: Partial<Record<SeedState, string>> = { funds_received: "QAFUND", awaiting_payment: "QAWAIT", terms: "QATERM" };

/** The create SQL of one slot: the seed's inserts (without its leading clear statements), every seed token renamed to the slot's. Throws when a seed token survives. */
export function createSql(entry: (typeof SLOTS)[number], passwordHash: string, now: string): string {
  const { slot, state, first, code } = entry, dash = state.replaceAll("_", "-"), spaced = state.replaceAll("_", " ");
  const offerExpiresOn = new Date(Date.parse(now) + 7 * 86_400_000).toISOString().slice(0, 10);
  const clearCount = clearSeedPlayerSql(state).split(";\n").length;
  const inserts = seedPlayerSql(state, { passwordHash, now, offerExpiresOn }).split(";\n").slice(clearCount).join(";\n");
  const renames: [string, string][] = [
    [`seed-pay:seed-pay-${state}`, `${PREFIX}:${accountId(slot)}`],
    [`seed-pay-${state}`, accountId(slot)],
    [`seed-sub-${dash}`, submissionId(slot)],
    [`skipped-seed-${dash}`, `skipped-${PREFIX}-${slot}`],
    [`seed-pp-${dash}`, `${PREFIX}-pp-${slot}`],
    [`seed-ev-${state}`, `${PREFIX}-ev-${slot}`],
    [`pay-${dash}@example.test`, emailOf(slot)],
    ["payer@example.test", emailOf(`${slot}-payer`)],
    [`"firstName":"Pay","lastName":"${spaced}"`, `"firstName":"E606 Verify","lastName":"${first}"`],
    [`'Pay ${spaced}'`, `'${nameOf(first)}'`],
    [SEED_CODES[state]!, code],
    [`'{"seed":true}'`, `'{"${PREFIX}":true}'`],
    [", 'seed', NULL,", `, '${PREFIX}', NULL,`],
    [", 'seed', '", `, '${PREFIX}', '`],
  ];
  const sql = renames.reduce((text, [from, to]) => text.replaceAll(from, to), inserts);
  const left = sql.match(/seed|example\.test|QA[A-Z]{4}/i);
  if (left) throw new Error(`fixture for ${slot} still holds a seed token: ${sql.slice(Math.max(0, left.index! - 60), left.index! + 30)}`);
  return `${sql};`;
}

/** A fresh password for an account that already exists (a rerun): the credential row only. */
export const passwordSql = (id: string, passwordHash: string, now: string) => setPasswordSql(id, passwordHash, `${PREFIX}:${id}`, now);

if (process.argv[1]?.endsWith("fixtures.mts")) {
  const password = process.env.E606_PASSWORD ?? "";
  if (password.length < 16) { console.error("E606_PASSWORD must be at least 16 characters."); process.exit(3); }
  const hash = await hashPassword(password), now = new Date().toISOString();
  const extra = (process.env.E606_PASSWORD_ACCOUNTS ?? "").split(",").filter(id => /^[A-Za-z0-9-]{1,64}$/.test(id));
  console.log(JSON.stringify({
    slots: SLOTS.map(entry => ({ slot: entry.slot, accountId: accountId(entry.slot), submissionId: submissionId(entry.slot), email: emailOf(entry.slot), name: nameOf(entry.first) })),
    create: Object.fromEntries(SLOTS.map(entry => [entry.slot, createSql(entry, hash, now)])),
    passwordFor: Object.fromEntries([...SLOTS.map(entry => accountId(entry.slot)), ...extra].map(id => [id, passwordSql(id, hash, now)])),
  }));
}
