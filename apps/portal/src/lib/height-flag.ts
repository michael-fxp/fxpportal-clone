import { normalizePositions } from "./field-lists";
import { readHeight } from "./body-measures";

/**
 * Issue #360 (R2 §6.3): the height flag of CV Review. Clubs reject a goalkeeper or centre back under 175 cm and a striker under 170 cm, so staff check the height before they
 * approve. Staff only: the player never sees it (it is worked out for the review page and the approval, never for a player response). Pure.
 *
 * Height is free text ("182 cm", "1.82 m", 5'11"), read through `readHeight` (cm, m, feet and inches). An empty or unreadable height is "Height missing".
 */
export const HEIGHT_MINIMUM_CM: Readonly<Record<string, number>> = { GK: 175, CB: 175, ST: 170 };
const ROLE: Readonly<Record<string, string>> = { GK: "goalkeeper", CB: "centre back", ST: "striker" };

export type HeightFlag = { kind: "low" | "missing"; position: string; heightCm: number | null; title: string; text: string };

/** The flag for a CV's answers (`position` with the primary first, `height` as typed), or null when there is nothing to check. */
export function cvHeightFlag(answers: { position: string; personal: { height: string } } | null | undefined): HeightFlag | null {
  if (!answers) return null;
  const primary = normalizePositions(answers.position).codes[0] ?? "", typed = answers.personal.height.trim(), read = readHeight(typed), cm = read ? Number.parseInt(read, 10) : null;
  if (cm === null) {
    return { kind: "missing", position: primary, heightCm: null, title: "Height missing",
      text: typed ? `The height "${typed}" could not be read. Check the player's height before you approve.` : "The player gave no height. Check it before you approve." };
  }
  const minimum = HEIGHT_MINIMUM_CM[primary];
  if (minimum === undefined || cm >= minimum) return null;
  return { kind: "low", position: primary, heightCm: cm, title: "Height flag",
    text: `${primary} at ${cm} cm. Clubs expect a ${ROLE[primary]} to be ${minimum} cm or taller. The player is not told.` };
}

/** The line kept on the approval event when staff tick the flag: what they checked. */
export const heightCheckLine = (flag: HeightFlag) => flag.kind === "missing" ? "Height missing" : `${flag.position} at ${flag.heightCm} cm`;

/** The tick's label on the approval. */
export const HEIGHT_CHECK_LABEL = "I've checked the height flag";
export const HEIGHT_CHECK_REQUIRED = `Tick "${HEIGHT_CHECK_LABEL}" to approve this CV.`;
/** Issue #653: a portal CV is no longer approved by an admin; the tick moves to the upload, the last thing the team does before the player and clubs see the CV. */
export const HEIGHT_CHECK_REQUIRED_UPLOAD = `Tick "${HEIGHT_CHECK_LABEL}" to upload this CV.`;
