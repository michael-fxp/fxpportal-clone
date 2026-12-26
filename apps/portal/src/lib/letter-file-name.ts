/** Letters that Unicode does not split into a plain letter and an accent. */
const PLAIN_LETTERS: Record<string, string> = {
  Æ: "Ae", æ: "ae", Œ: "Oe", œ: "oe", Ø: "O", ø: "o", Ł: "L", ł: "l", Đ: "D", đ: "d", Ð: "D", ð: "d", Þ: "Th", þ: "th", ß: "ss", ẞ: "SS", ı: "i", Ħ: "H", ħ: "h", Ŋ: "N", ŋ: "n", Ŧ: "T", ŧ: "t", Ə: "E", ə: "e",
};
const PLAIN_LETTER = new RegExp(`[${Object.keys(PLAIN_LETTERS).join("")}]`, "g");
const hyphenated = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").replace(PLAIN_LETTER, letter => PLAIN_LETTERS[letter]!).replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Issue #814: the Acceptance Letter's file name, FUTXPERFORM-Acceptance-Letter-Firstname-Lastname.pdf, from the registration's stored answers (`answers_json`), with the plan
 * version after the name from version 2 on. It holds only plain letters, digits and hyphens, so it is safe in a header. Without a usable letter in the name, the name is left out.
 */
export function letterFileName(answersJson: string | null | undefined, version = 1): string {
  let answers: { firstName?: unknown; lastName?: unknown } = {};
  try { answers = (JSON.parse(answersJson ?? "null") ?? {}) as typeof answers; } catch { /* no name */ }
  const name = hyphenated([answers.firstName, answers.lastName].filter(part => typeof part === "string").join(" "));
  return `FUTXPERFORM-Acceptance-Letter${/[A-Za-z]/.test(name) ? `-${name}` : ""}${version > 1 ? `-V${version}` : ""}.pdf`;
}
/** The letter's file name with the player's name left out and the plan version kept. Any other file name is unchanged. */
export const withoutPlayerName = (fileName: string) => fileName.replace(/^(FUTXPERFORM-Acceptance-Letter)(?:-[A-Za-z0-9-]+?)??(-V\d+)?\.pdf$/, (_, base: string, version = "") => `${base}${version}.pdf`);
