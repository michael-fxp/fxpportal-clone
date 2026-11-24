import { LETTER_STRUGGLES, OTHER_STRUGGLE } from "./struggles";

/**
 * Issue #199 (Addendum A4): the Line library, the approved problem and fix line of each struggle (table `struggle_lines`, migration 0056). Pure: shared by the admin page, the API,
 * the closer form and the letter (#200). The keys and labels stay in `lib/struggles.ts`; the wording, group, order and active live in the table. Staff only.
 */
export type StruggleLine = {
  key: string; label: string; problemLine: string; fixLine: string; fixGroup: 1 | 2 | 3; sortOrder: number; active: boolean; updatedAt: string; updatedBy: string | null;
};
/** The limit of a problem or fix line. */
export const LINE_MAX = 200;
export const FIX_GROUPS = [
  { value: "1", label: "1. CV and video" },
  { value: "2", label: "2. Targeting" },
  { value: "3", label: "3. Contacts and transparency" },
] as const;

/** What an admin may change. The key and the label are fixed. */
export type LineEdit = { problemLine: string; fixLine: string; fixGroup: 1 | 2 | 3; sortOrder: number; active: boolean };
/** A PATCH body checked: each line trimmed (spaces joined), 1 to 200 characters; the group 1, 2 or 3; the sort order a whole number from 0 to 999. Errors are keyed by field. */
export function validateLineEdit(body: unknown): { edit?: LineEdit; errors: Record<string, string> } {
  const errors: Record<string, string> = {}, sent = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const line = (key: "problemLine" | "fixLine", name: string) => {
    const text = typeof sent[key] === "string" ? (sent[key] as string).trim().replace(/\s+/g, " ") : "";
    if (!text) errors[key] = `Enter the ${name}.`;
    else if (text.length > LINE_MAX) errors[key] = `Keep the ${name} under ${LINE_MAX} characters.`;
    return text;
  };
  const problemLine = line("problemLine", "problem line"), fixLine = line("fixLine", "fix line");
  const fixGroup = Number(sent.fixGroup), sortOrder = Number(sent.sortOrder);
  if (![1, 2, 3].includes(fixGroup)) errors.fixGroup = "Choose group 1, 2 or 3.";
  if (sent.sortOrder === "" || sent.sortOrder === null || !Number.isInteger(sortOrder) || sortOrder < 0 || sortOrder > 999) errors.sortOrder = "Enter a whole number from 0 to 999.";
  if (typeof sent.active !== "boolean") errors.active = "Choose active or inactive.";
  if (Object.keys(errors).length) return { errors };
  return { errors, edit: { problemLine, fixLine, fixGroup: fixGroup as 1 | 2 | 3, sortOrder, active: sent.active as boolean } };
}

/** The library in its sort order (then key, so the order is always the same). */
export const bySortOrder = (lines: readonly StruggleLine[]) => [...lines].sort((a, b) => a.sortOrder - b.sortOrder || a.key.localeCompare(b.key));

type Option = { value: string; label: string };
/**
 * The struggle tick boxes of the closer form: the active rows in sort order. A key already picked (a saved plan reopened, or a prefill) stays listed even when its row is now
 * inactive, so it stays ticked; an inactive row is never offered otherwise. A key the library does not know is not listed. Issue #243: "Other, in their words" is listed only
 * when an old plan already has it.
 */
export function struggleOptions(lines: readonly StruggleLine[], picked: readonly string[] = []): Option[] {
  const shown = bySortOrder(lines).filter(line => line.active || picked.includes(line.key)).map(line => ({ value: line.key, label: line.label }));
  return picked.includes(OTHER_STRUGGLE.value) ? [...shown, { ...OTHER_STRUGGLE }] : shown;
}
/** The keys the closer form offers and the GHL prefill may fill: the active rows. */
export const activeKeys = (lines: readonly StruggleLine[]) => lines.filter(line => line.active).map(line => line.key);

/**
 * The library lines of the picked struggles, fixes in the letter's order (Addendum A3): fix group 1, then 2, then 3; two in the same group in library sort order, whatever order
 * they were ticked. "Other" and keys the library does not have are left out (#200 adds the player's own lines). Inactive rows are kept: a saved record keeps its struggle.
 */
export function orderedLines(lines: readonly StruggleLine[], keys: readonly string[]): StruggleLine[] {
  return bySortOrder(lines).filter(line => keys.includes(line.key)).sort((a, b) => a.fixGroup - b.fixGroup);
}
/**
 * Issue #243 (pack ch. 5 §4, "Show the 3 most relevant rows at most"): the rows the letter prints for the picked struggles, at most 3, in library sort order. The letter opening
 * (`struggleParagraph`) uses the same rows. Inactive rows are kept (a saved record keeps its struggle); keys the library does not have are left out.
 */
export function letterLines(lines: readonly StruggleLine[], keys: readonly string[]): StruggleLine[] {
  return bySortOrder(lines).filter(line => keys.includes(line.key)).slice(0, LETTER_STRUGGLES);
}
