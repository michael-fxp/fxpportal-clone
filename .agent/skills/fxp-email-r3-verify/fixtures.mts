/**
 * Test players for check-staging.mjs scenarios. Run through tsx with apps/portal as the working directory; prints JSON on stdout and writes nothing itself.
 * The players reuse the payment-flow seed shapes (src/server/payment-flow-seed.ts) under the `r3verify` prefix, as fxp-guardian-messaging-verify/fixtures.mts does.
 * Every scenario makes its slots again (the scenario changes their state), so each run starts from the same rows.
 *
 *   R3_PASSWORD=... R3_SLOTS=tola,tolb tsx fixtures.mts     {"slots":[...],"create":{slot:sql}}
 */
import { hashPassword } from "../../../apps/portal/src/server/password";
import { clearSeedPlayerSql, seedPlayerSql } from "../../../apps/portal/src/server/payment-flow-seed";
import type { SeedState } from "../../../apps/portal/src/server/payment-flow-seed";

export const PREFIX = "r3verify";
/** `invited`: the account has no password yet (a staff resend of the login link needs that). `heldInDays`: the place is held that many days from today. */
export const SLOTS = [
  { slot: "tola", state: "proof_uploaded", first: "Tola", code: "R3VTLA" },
  { slot: "tolb", state: "proof_uploaded", first: "Tolb", code: "R3VTLB" },
  { slot: "card", state: "awaiting_payment", first: "Card", code: "R3VCRD" },
  { slot: "other", state: "awaiting_payment", first: "Other", code: "R3VOTH" },
  { slot: "split", state: "funds_received_split", first: "Split", code: "R3VSPL" },
  { slot: "decline", state: "funds_received", first: "Decline", code: "R3VDCL" },
  { slot: "link", state: "awaiting_payment", first: "Link", code: "R3VLNK", invited: true, heldInDays: 2 },
] as const satisfies readonly { slot: string; state: SeedState; first: string; code: string; invited?: boolean; heldInDays?: number }[];

export const accountId = (slot: string) => `${PREFIX}-${slot}`;
export const submissionId = (slot: string) => `${PREFIX}-sub-${slot}`;
export const emailOf = (slot: string) => `delivered+${PREFIX}-${slot}@resend.dev`;
export const nameOf = (first: string) => `R3 Verify ${first}`;

const SEED_CODES: Partial<Record<SeedState, string>> = { proof_uploaded: "QAPRUF", awaiting_payment: "QAWAIT", funds_received_split: "QAFNDS", funds_received: "QAFUND" };

/** The create SQL of one slot: the seed's inserts (without its leading clear statements), every seed token renamed to the slot's. Throws when a seed token survives. */
export function createSql(entry: (typeof SLOTS)[number], passwordHash: string, now: string): string {
  const { slot, state, first, code } = entry, dash = state.replaceAll("_", "-"), spaced = state.replaceAll("_", " ");
  const held = "heldInDays" in entry ? entry.heldInDays : 7;
  const offerExpiresOn = new Date(Date.parse(now) + held * 86_400_000).toISOString().slice(0, 10);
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
    [`"firstName":"Pay","lastName":"${spaced}"`, `"firstName":"R3 Verify","lastName":"${first}"`],
    [`'Pay ${spaced}'`, `'${nameOf(first)}'`],
    [SEED_CODES[state]!, code],
    [`'{"seed":true}'`, `'{"${PREFIX}":true}'`],
    [", 'seed', NULL,", `, '${PREFIX}', NULL,`],
    [", 'seed', '", `, '${PREFIX}', '`],
    ...("invited" in entry && entry.invited ? [["'player', 'active', 0, 0)", "'player', 'invited', 0, 0)"] as [string, string]] : []),
  ];
  const sql = renames.reduce((text, [from, to]) => text.replaceAll(from, to), inserts);
  const left = sql.match(/seed|example\.test|QA[A-Z]{4}/i);
  if (left) throw new Error(`fixture for ${slot} still holds a seed token: ${sql.slice(Math.max(0, left.index! - 60), left.index! + 30)}`);
  if ("invited" in entry && entry.invited && !sql.includes("'invited'")) throw new Error(`fixture for ${slot}: the account status was not set to invited`);
  return `${sql};`;
}

if (process.argv[1]?.endsWith("fixtures.mts")) {
  const password = process.env.R3_PASSWORD ?? "";
  if (password.length < 16) { console.error("R3_PASSWORD must be at least 16 characters."); process.exit(3); }
  const wanted = new Set((process.env.R3_SLOTS ?? "").split(",").filter(Boolean));
  const chosen = SLOTS.filter(entry => !wanted.size || wanted.has(entry.slot));
  const hash = await hashPassword(password), now = new Date().toISOString();
  console.log(JSON.stringify({
    slots: chosen.map(entry => ({ slot: entry.slot, accountId: accountId(entry.slot), submissionId: submissionId(entry.slot), email: emailOf(entry.slot) })),
    create: Object.fromEntries(chosen.map(entry => [entry.slot, createSql(entry, hash, now)])),
  }));
}
