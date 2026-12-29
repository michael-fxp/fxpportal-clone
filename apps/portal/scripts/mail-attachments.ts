/**
 * Issue #603 (R3.1 spec section 1): the PDFs the preview attaches to the emails that carry one, made by the code production uses. Pure and offline: no database, no network, no env file.
 *
 * - The Acceptance Letter: a sample plan goes through `buildSnapshot` and `valuesFor` (the portal's own letter values, as `letterAttachment` sends them) and then through the welcome-pdf
 *   Worker's own renderer, `renderLetterPdf`, which runs in Node (pdf-lib, no browser). The bank details are fake and never a real account.
 * - The Welcome Pack: an admin uploads that PDF in Settings (src/lib/welcome-pack.ts), so there is nothing to render. The preview attaches the checked-in reference copy.
 */
import { readFile } from "node:fs/promises";
import { buildSnapshot, valuesFor } from "../src/lib/letter-fields";
import type { LetterPlanRow, LetterValues } from "../src/lib/letter-fields";
import { letterFileName } from "../src/lib/letter-file-name";
import { WELCOME_PACK_FILE_NAME } from "../src/lib/welcome-pack";
import { PLAYER } from "./mail-samples";
import { renderLetterPdf } from "../../welcome-pdf/src/render-letter";
import type { LetterValues as WorkerLetterValues } from "../../welcome-pdf/src/types";

/** What differs between the sample letters: the payment plan and the program shown. */
export type LetterKind = "full" | "split" | "custom" | "upgrade";

/** The sample player: the same person, club-free facts and times as the sample emails (scripts/mail-samples.ts). Lisbon, Europe/Lisbon. */
const ANSWERS = JSON.stringify({ firstName: "Christian", lastName: "Pecson", parentName: "Pat Pecson", phoneCountry: "PT", whatsappNational: "912 345 678" });
const PROFILE = JSON.stringify({ dateOfBirth: "2005-03-14", positions: ["ST"], passports: ["Portugal"] });
const FAKE_EUR = { accountName: "Example Payee Ltd", bankName: "Example Bank EU", accountNumber: "XX00 TEST 0000 0000 0000 00", routing: "TESTXX00", address: "1 Example Street" };
const LINES = [
  { key: "weak_video", problemLine: "Your current clips do not show your full level", fixLine: "We rebuild your highlight video around your best actions, edited and labelled the way scouts watch them." },
  { key: "no_network", problemLine: "No direct contacts with clubs abroad", fixLine: "Your profile goes to clubs and scouts across our network, with curated shortlists for your level." },
];

const baseRow: LetterPlanRow = {
  reference: "FXP-TRGYT4", package: "two_window", windows: "Mid 2027 (Jun to Sep) and window 2", payment_option: "full", bt_price_minor: 250000, standard_price_minor: 263000, saving_minor: 13000,
  split_first_minor: null, split_second_minor: null, split_due_date: null, first_funds_on: null, schedule_json: null,
  offer_expires_on: "2026-11-30", offer_deadline_at: "2026-11-30T23:59:00.000Z", offer_zone: "Europe/Lisbon",
  strategy_call_on: "2026-11-20", letter_goal: "Play first team men's football abroad on a paid contract, then step up within two seasons.", playing_level: "Entry Semi Pro", playing_level_detail: "Portugal, third division",
  target_level: "Sweden, second division", first_move: null, pathway_text: "Your goal is two steps, not one. Window one gets you senior minutes. Window two uses them to move up, with your profile rebuilt from real club feedback in between.",
  case_study_choice: "none", case_study_name: null, case_study_text: null, case_study_url: null, case_study_match: null,
  pw_commitment: "undecided", pw_proven_spender: 0, pw_window1: "2027-07", pw_window1_level: "Semi Pro", pw_window1_why: "mens_minutes", pw_window2_level: "Entry Pro", pw_window2_why: "full_season",
  pw_letter_version: "full", pw_one_window_minor: 160000, pw_two_window_minor: 250000,
};

/** The sample plan of each letter: the spec's amounts (a split of €1,600.00 and €1,000.00 is €2,600.00; custom and card are €2,500.00; an upgraded player is Two Window only). */
const ROWS: Record<LetterKind, LetterPlanRow> = {
  full: baseRow,
  split: { ...baseRow, payment_option: "split", split_first_minor: 160000, split_second_minor: 100000, split_due_date: "2026-12-28" },
  custom: { ...baseRow, payment_option: "custom", schedule_json: JSON.stringify([{ amountMinor: 100000, dueOn: "2026-11-30" }, { amountMinor: 80000, dueOn: "2026-12-30" }, { amountMinor: 70000, dueOn: "2027-01-30" }]) },
  upgrade: { ...baseRow, pw_letter_version: "two_only" },
};

/** The letter's PDF bytes for one sample kind, or throws when the letter cannot be built. */
export async function letterPdf(kind: LetterKind, email: string): Promise<Uint8Array> {
  const snapshot = buildSnapshot(ROWS[kind], {
    firstName: "Christian", issuedOn: "2026-11-27", businessZone: "Europe/London", priceLine: "", baseUrl: "http://localhost:3000", lines: LINES, regions: ["scandinavia", "central_europe"], passports: ["Portugal"],
    letter: { letterRef: "FXP-ACC-2026-0042", closerName: "Casey Morgan", answersJson: ANSWERS, profileJson: PROFILE, email, country: "PT", currency: "EUR", perEur: {}, ratesOn: null },
  });
  const values = valuesFor(snapshot, "player", { EUR: FAKE_EUR }, "PT");
  if (!values || values === "missing_bank") throw new Error(`The ${kind} sample letter has no values.`);
  return renderLetterPdf(values satisfies LetterValues as WorkerLetterValues);
}

/** The reference Welcome Pack, under the name the portal gives the attachment. */
export async function welcomePackPdf(): Promise<{ name: string; bytes: Uint8Array }> {
  return { name: WELCOME_PACK_FILE_NAME, bytes: new Uint8Array(await readFile(new URL("../../../docs/references/FXP Welcome Pack.pdf", import.meta.url))) };
}

export const LETTER_FILE_NAME = letterFileName(ANSWERS);
export type PreviewAttachment = { name: string; bytes: Uint8Array };

/**
 * The files production attaches to the sample with this id (the file name without .html): the Acceptance Letter on 01 to 05 and on every 27 (the regenerated letter, version 2) and on
 * x-package-upgraded, the Welcome Pack on 16, 17 and the parent set-password email (spec 6.3). A split letter (02 split, 27) shows the two payments and the €2,600.00 total.
 */
export async function attachmentsOf(id: string): Promise<PreviewAttachment[]> {
  const letter = async (kind: LetterKind, name = LETTER_FILE_NAME): Promise<PreviewAttachment[]> => [{ name, bytes: await letterPdf(kind, PLAYER) }];
  if (/^0[1-5]-acceptance-letter/.test(id)) return letter(id.endsWith("-split") ? "split" : id.endsWith("-custom") ? "custom" : "full");
  if (id.startsWith("27-")) return letter("split", letterFileName(ANSWERS, 2));
  if (id === "x-package-upgraded") return letter("upgrade", letterFileName(ANSWERS, 2));
  if (/^1[67]-youre-in/.test(id) && !id.endsWith("-payer") || id === "x-parent-set-password") return [await welcomePackPdf()];
  return [];
}
