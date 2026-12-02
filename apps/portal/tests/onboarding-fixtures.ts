import { emptyAnswers } from "../src/lib/onboarding";
import type { OnboardingAnswers } from "../src/lib/onboarding";

/** A complete, valid submission with obviously fictional data. */
export function validAnswers(patch: Partial<OnboardingAnswers> = {}): OnboardingAnswers {
  return {
    ...emptyAnswers(),
    firstName: "Test", lastName: "Player", program: "Single Window", respondentRole: "player",
    playerEmail: "Test.Player@Example.com", guardianEmail: "", phoneCountry: "us", whatsappNational: "202 555 0147",
    consent: true,
    ...patch,
  };
}

/** Smallest realistic file contents per receipt type: the real signature followed by filler. Nothing here is a valid document, only the first bytes matter. */
const filler = (size: number) => new Uint8Array(Math.max(0, size)).fill(0x41);
const bytes = (head: number[], size = 1024) => { const out = filler(size); out.set(head); return out; };
export const SIGNATURES = {
  pdf: [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37],
  png: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
  jpeg: [0xff, 0xd8, 0xff, 0xe0],
  webp: [0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50],
} as const;

/** A receipt File whose name, declared type and content can each be set, so mismatches can be built. Defaults to a small PNG. */
export function receiptFile(patch: { name?: string; type?: string; head?: readonly number[]; size?: number } = {}): File {
  const content = bytes([...(patch.head ?? SIGNATURES.png)], patch.size ?? 1024);
  return new File([content], patch.name ?? "receipt.png", { type: patch.type ?? "image/png" });
}

/**
 * What the player's upload does to a saved registration (plan 0063), done by hand for the tests of other areas (the real route is tested in payment-links.test.ts): the receipt is
 * listed in files_json (and stored when a bucket is given) and the status becomes pending_review. The version is left alone, so tests can still decide at version 1.
 */
export async function receiptUploaded(database: D1Database, id: string, files?: R2Bucket) {
  const key = `submissions/${id}/${crypto.randomUUID().replaceAll("-", "")}.png`, content = receiptFile();
  if (files) await files.put(key, await content.arrayBuffer(), { httpMetadata: { contentType: "image/png" } });
  await database.prepare("UPDATE onboarding_submissions SET status = 'pending_review', files_json = ? WHERE id = ? AND status = 'awaiting_payment'")
    .bind(JSON.stringify([{ key, name: "receipt.png", size: content.size, type: "image/png" }]), id).run();
}

/**
 * Issue #152 and #173: the letter fields of a valid closer setup ("no case study"); with the VAT answer. The deadline is 23:59 in the player's country (issue #173). Issue #198:
 * the goal fields (the move, what it is for, the target regions; no struggles). Issue #223: the pathway (window 1 January 2027).
 */
export const LETTER_SETUP = {
  // Issue #360: the closer form's date of birth is required (an adult, so the payer rules are unchanged).
  dateOfBirth: "2001-04-09",
  strategyCallOn: "2026-01-05", goalMove: "first_abroad", goalPurposes: "regular_minutes", targetRegions: "scandinavia", playingLevel: "Semi pro", playingLevelDetail: "",
  pathway: "Two steps, not one.", route: "north_america_to_europe", targetCountry: "SE", routeConfirmed: "yes", caseStudy: "none", euHome: "no",
  // Issue #223: the Pathway section (Full letter: undecided, no proven spender).
  commitment: "undecided", window1: "2027-01", window1Level: "Semi pro", window1Why: "mens_minutes", window2Months: "12", window2Level: "Low pro", window2Why: "full_season",
} as const;

/**
 * Issue #174: a test price list ("Test": €2,500 in full, or €1,250 + €1,250) assigned to the given accounts, so a setup with `priceRowId: TEST_PRICE_ROW` keeps the amounts the
 * older tests were written with. The server resolves the row against the signed-in account's list, as in production.
 */
export const TEST_PRICE_ROW = "pr-test-one";
export async function seedTestPriceList(database: D1Database, accountIds: readonly string[] = ["closer-1"]) {
  const at = "2026-11-01T00:00:00.000Z";
  await database.batch([
    database.prepare("INSERT INTO price_lists(id, name, created_at, updated_at) VALUES ('pl-test', 'Test', ?, ?) ON CONFLICT DO NOTHING").bind(at, at),
    database.prepare(`INSERT INTO price_book_rows(id, list_id, program, full_minor, first_minor, second_minor, created_at, updated_at) VALUES
      ('pr-test-one', 'pl-test', 'one_window', 250000, 125000, 125000, ?, ?), ('pr-test-two', 'pl-test', 'two_window', 250000, 125000, 125000, ?, ?) ON CONFLICT DO NOTHING`).bind(at, at, at, at),
    ...accountIds.map(id => database.prepare("INSERT INTO price_list_closers(account_id, list_id, assigned_at) VALUES (?, 'pl-test', ?) ON CONFLICT(account_id) DO UPDATE SET list_id = 'pl-test'").bind(id, at)),
  ]);
}

/**
 * Issue #180: a card request as a player made it before the card API closed (it now answers 410). The request row, the switch to pay in full with the split kept, Card requested
 * and its event, as `requestCard` wrote them, so the staff card actions on older requests stay tested.
 */
export async function seedOldCardRequest(database: D1Database, submissionId: string, reason = "fees", otherText: string | null = null, at = "2026-11-18T01:00:00.000Z") {
  const requestId = `old-cr-${crypto.randomUUID()}`;
  await database.batch([
    database.prepare("INSERT INTO card_requests(id, submission_id, reason, other_text, tick_terms, tick_cardholder, requested_at) VALUES (?,?,?,?,1,1,?)").bind(requestId, submissionId, reason, otherText, at),
    database.prepare("UPDATE payment_plans SET paid_in_full_card = 1, split_saved_json = CASE WHEN payment_option = 'split' THEN json_object('firstMinor', split_first_minor, 'secondMinor', split_second_minor, 'dueDate', split_due_date) END WHERE submission_id = ?").bind(submissionId),
    database.prepare("UPDATE onboarding_submissions SET status = 'card_requested', version = version + 1 WHERE id = ? AND status = 'awaiting_payment'").bind(submissionId),
    database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,?,?,?)").bind(crypto.randomUUID(), submissionId, at, "card_requested", null, JSON.stringify({ requestId, reason, tickTerms: true, tickCardholder: true })),
  ]);
  return requestId;
}
