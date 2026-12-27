import { WINDOW1_WHY, WINDOW2_WHY, priceMaths, targetSentence, whyText, window2Above } from "./pathway";
import type { PathwaySnapshot } from "./pathway";
import { allRegionsText } from "./regions";
import { getPassportRegion } from "./passport-region";
import type { StruggleLine } from "./line-library";
import type { LevelTier } from "./levels";
import type { Struggle } from "./struggles";

/**
 * Issue #224 (Portal Pack pages 3 to 5, ch.2, ch.5 §4 and §5): the letter's sections 2 to 6 as the welcome-pdf Worker draws them. Pure: every string is worded here, from the
 * plan's frozen pathway, the Line library rows, the target regions and the passports. The Worker computes nothing. A copy change is a PR (Jaden checks the copy).
 * Always "window", never "move" (issue #816: the owner's Amateur subheading, "to move you up", is the one exception).
 */

/** Section 2: one row per struggle, "What we found" and "What we do about it". */
export type StruggleRow = { found: string; fix: string };
/** A Line library row as the letter reads it. */
export type LetterLine = Pick<StruggleLine, "key" | "problemLine" | "fixLine">;
/** Issue #789: `level` is empty on a window 2 without an ideal level; `target` is the sentence of one with it. */
export type LetterStep = { label: string; level: string; why: string; target?: string };
export type LetterCoverage = { label: string; text: string };
export type LetterPriceCard = { label: string; price: string; anchor: string; keep: string; note: string };
/** Section 3: the same shape as `LetterPathway` in apps/welcome-pdf/src/types.ts. */
export type LetterPathway = {
  version: "full" | "two_only"; headline: string; intro: string; steps: LetterStep[]; coverage: LetterCoverage[]; cards: LetterPriceCard[]; extras: string[]; quote: string; quoteBy: string;
};
export type LetterGuarantee = { rows: { label: string; text: string }[]; note: string };

/* ---------- Fixed copy, word for word from the pack ---------- */

/** Pack p.4, 5.1 Every pathway. */
export const INCLUDED_EVERY = [
  "Your FUTXPERFORM CV and an edited highlight video",
  "Your private player portal with live opportunities, your status and club feedback",
  "Introductions through our scouting network, with curated shortlists for your level",
  "Bi weekly check ins and a mid program strategy call with the founder",
  "The FXP app for gym and nutrition, and logistics support for trials",
] as const;
/** Pack p.4, 5.2 Added with Two Window. */
export const INCLUDED_TWO_WINDOW = [
  "A window 1 debrief, then a CV and highlight refresh before window 2",
  "Re targeted scouting for window 2 and a strategy call at each window",
  "A direct WhatsApp line to your team manager",
] as const;
/** Pack p.5, section 6. */
export const GUARANTEE_ONE_WINDOW = "you receive an opportunity within 3 months. If you do not, we keep working for you for up to 3 more months, free.";
export const GUARANTEE_TWO_WINDOW = "you receive an opportunity in each window. If a window passes without one, we work the next window for you, free.";
export const OPPORTUNITY_NOTE = "An opportunity means a trial or a contract opportunity. We do not guarantee a contract, because the final decision is always the club's.";
/** Pack ch.2: the intro under the headline, the coverage lines, the card notes, the Two Window only extras and the lines from Jay. */
export const PATHWAY_INTRO = "Window 1 gets you in. Window 2 builds on it.";
/**
 * Issue #816: the words of section 3 for a player who is Amateur now and in window 1, so the two steps do not read the same. Each `why` replaces only the line it stands for: the
 * no men's minutes row of the Line library, `mens_minutes` (window 1) and `half_season` (window 2). `intro` and `window2Why` promise a step up: only with window 2 above window 1.
 */
export const AMATEUR_PATHWAY = {
  intro: "Window 1 gets you men's football. Window 2 uses it to move you up.",
  nowLevel: "AMATEUR, NO MEN'S MINUTES", nowWhy: "Clubs have no senior football to judge you on yet.",
  window1Level: "AMATEUR MEN'S FOOTBALL", window1Why: "The goal is a men's team where you can build minutes, stats and footage.",
  window2Why: "With half a season of minutes and new footage, we take you to clubs at the next level.",
} as const;
export const ONE_WINDOW_NOTE = "Everything you need for window 1, with a guaranteed opportunity.";
export const TWO_ONLY_EXTRAS = ["Window 1 debrief and a strategy call at each window", "CV and highlights refreshed between windows", "Direct WhatsApp line to your team manager"] as const;
export const QUOTE_FULL = "“Window 1 gets you in the door. Window 2 is where you build on it. Whichever you choose, we are with you all the way.”";
export const QUOTE_TWO_ONLY = "“You have chosen the full pathway. We will be with you for both windows, from day one.”";
export const QUOTE_BY = "Jay · Founder, FUTXPERFORM";
/** Pack p.4, section 4. */
export const FOCUS_REST = "These are the markets where we believe your profile fits best right now. We adjust the targets with you as feedback comes back from clubs, so where you end up is driven by real interest, not a fixed list.";
export const PASSPORT_LINE = "As a non EU passport holder, some leagues limit foreign players. We focus on leagues and clubs where that works for you, not against you.";

/* ---------- Builders ---------- */

/** Euros for a price card: whole euros without cents ("€1,600"), else two decimals ("€1,249.50"). */
export function cardEuro(minor: number): string {
  const whole = minor % 100 === 0;
  return `€${(minor / 100).toLocaleString("en", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}
/** Section 2 rows from the Line library rows the letter prints (`letterLines`: at most 3, library order). Only the pack's row text, never the struggle label. */
export const struggleRows = (lines: readonly LetterLine[]): StruggleRow[] => lines.slice(0, 3).map(line => ({ found: line.problemLine, fix: line.fixLine }));

/**
 * Section 4: "Based on your level, position and passport, we will start with [regions]. …" with every region in list order, then the passport line when no passport is EU. No
 * regions: no section. No passport on record: no passport line.
 */
export function focusParagraphs(regions: readonly string[], passports: readonly string[]): string[] {
  const names = allRegionsText(regions);
  if (!names) return [];
  const first = `Based on your level, position and passport, we will start with ${names}. ${FOCUS_REST}`;
  return getPassportRegion(passports) === "Non-EU" ? [first, PASSPORT_LINE] : [first];
}

/** Section 6: the guarantee of each program shown (Full: both; Two Window only: Two Window; a plan saved before #223: its own program), then what an opportunity is. */
export function guaranteeSection(programs: readonly string[]): LetterGuarantee {
  const rows = [...(programs.includes("one_window") ? [{ label: "One Window", text: GUARANTEE_ONE_WINDOW }] : []), ...(programs.includes("two_window") ? [{ label: "Two Window", text: GUARANTEE_TWO_WINDOW }] : [])];
  return { rows, note: OPPORTUNITY_NOTE };
}
/** The programs a letter speaks for: both on the Full letter, Two Window on Two Window only, else (no pathway) the plan's own program. */
export const letterPrograms = (version: "full" | "two_only" | null, pkg: string): string[] => (version === "full" ? ["one_window", "two_window"] : version === "two_only" ? ["two_window"] : [pkg]);

/**
 * The Window 1 step (label with the date, target level, why) and Window 2 step (issue #789: no date; the ideal level and its target sentence when there is one), as the unpaid
 * Home's "Your pathway" card shows them (issue #362). The letter starts from the same steps and words some of them differently (`letterSteps`).
 */
export function windowSteps(path: Pick<PathwaySnapshot, "window1" | "window2">): LetterStep[] {
  const target = targetSentence(path.window2.level);
  return [
    { label: `Window 1 · ${path.window1.label}`, level: path.window1.level.toUpperCase(), why: path.window1.why },
    { label: "Window 2", level: path.window2.level.toUpperCase(), why: path.window2.why, ...(target ? { target } : {}) },
  ];
}
const AMATEUR: LevelTier = "Amateur", NO_MENS_MINUTES: Struggle = "no_mens_minutes";
/**
 * Issue #816: the letter's staircase and the subheading above it. The Now step's why line is the top struggle's "What we found" line (Senior Developer, #224), empty without
 * struggles. `struggles` are all the ticked keys: `lines` holds the 3 the letter prints. A window 2 level reads as a target. Amateur now and in window 1: `AMATEUR_PATHWAY`.
 */
function letterSteps(path: PathwaySnapshot, lines: readonly LetterLine[], struggles: readonly string[]): { intro: string; steps: LetterStep[] } {
  const [window1, window2] = windowSteps(path), top = lines[0];
  const now: LetterStep = { label: "Now", level: path.nowLevel.toUpperCase(), why: top?.problemLine ?? "" };
  const target: LetterStep = { ...window2, level: window2.level && `TARGET: ${window2.level}` };
  if (path.nowLevel !== AMATEUR || path.window1.level !== AMATEUR) return { intro: PATHWAY_INTRO, steps: [now, window1, target] };
  const words = AMATEUR_PATHWAY, stepUp = window2Above(path.window1.level, path.window2.level);
  return {
    intro: stepUp ? words.intro : PATHWAY_INTRO,
    steps: [
      { ...now, level: struggles.includes(NO_MENS_MINUTES) ? words.nowLevel : now.level, why: top?.key === NO_MENS_MINUTES ? words.nowWhy : now.why },
      { ...window1, level: words.window1Level, why: window1.why === whyText(WINDOW1_WHY, "mens_minutes") ? words.window1Why : window1.why },
      { ...target, why: stepUp && target.why === whyText(WINDOW2_WHY, "half_season") ? words.window2Why : target.why },
    ],
  };
}
/**
 * Section 3 from the frozen pathway, or null without a Two Window price (nothing to show). The money comes from `priceMaths`: the anchor and the "YOU SAVE" tag
 * only when the saving is at least 15% of the anchor; with no One Window price there is no One Window card, no anchor, no saving and no upgrade sentence.
 */
export function pathwaySection(path: PathwaySnapshot, firstName: string, lines: readonly LetterLine[], struggles: readonly string[]): LetterPathway | null {
  if (path.twoWindowMinor === null || path.twoWindowMinor <= 0) return null;
  const two = path.version === "two_only", name = firstName.toUpperCase();
  const maths = path.oneWindowMinor ? priceMaths(path.oneWindowMinor, path.twoWindowMinor) : null;
  const saving = maths?.showSaving ? { anchor: cardEuro(maths.anchorMinor), keep: `You save ${cardEuro(maths.savingMinor)}` } : { anchor: "", keep: "" };
  const perWindow = cardEuro(Math.floor(path.twoWindowMinor / 2)), price = cardEuro(path.twoWindowMinor);
  const { intro, steps } = letterSteps(path, lines, struggles);
  if (two) {
    return {
      version: "two_only", headline: `${name}, BOTH WINDOWS ARE LOCKED IN.`, intro, steps,
      coverage: [{ label: "Your Two Window pathway", text: "a guaranteed opportunity in each window" }],
      cards: [{ label: "Your investment", price, ...saving, note: `${perWindow} a window` }], extras: [...TWO_ONLY_EXTRAS], quote: QUOTE_TWO_ONLY, quoteBy: QUOTE_BY,
    };
  }
  const upgrade = maths ? ` Only ${cardEuro(maths.upgradeMinor)} more than One Window, when chosen before you pay.` : "";
  return {
    version: "full", headline: `${name}, THIS IS YOUR PATHWAY.`, intro, steps,
    coverage: [{ label: "One Window", text: "window 1" }, { label: "Two Window", text: "Windows 1 and 2, with a guaranteed opportunity in each" }],
    cards: [
      ...(path.oneWindowMinor ? [{ label: "One Window", price: cardEuro(path.oneWindowMinor), anchor: "", keep: "", note: ONE_WINDOW_NOTE }] : []),
      { label: "Two Window", price, ...saving, note: `Both windows for ${perWindow} each.${upgrade}` },
    ],
    extras: [], quote: QUOTE_FULL, quoteBy: QUOTE_BY,
  };
}
