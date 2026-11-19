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

/** Issue #152: the letter fields of a valid closer setup (a date-only-looking deadline: 23:59 UTC on the expiry date, "no case study"). */
export const LETTER_SETUP = {
  strategyCallOn: "2026-01-05", letterGoal: "Play first team football abroad on a paid contract.", playingLevel: "Semi pro lower", playingLevelDetail: "", playingLevelConfirmed: "yes",
  targetLevel: "Semi professional first team football in Northern Europe", firstMove: "Regular senior minutes and match footage", pathway: "Two steps, not one.",
  route: "north_america_to_europe", caseStudy: "none", offerExpiresTime: "23:59", offerZone: "UTC",
} as const;
