import type { FormFixedPrice, PriceRow } from "./price-book";

/**
 * Issue #223 (Portal Pack ch.2, ch.3 §2 and §3, ch.5 §5): the Pathway section of the closer form. Pure: the options, the version rule, the upcoming windows, the why picklists,
 * the price maths and the checks the closer form and the server share. Saved per plan in `plan_pathway` (migration 0060) and copied into the letter snapshot as `pathway`.
 * The browser never sets the letter version or the prices: the server works them out on save and freezes them on the plan (#224 and #226 read them).
 */

export const COMMITMENTS = [
  { value: "undecided", label: "Undecided" },
  { value: "leaning_one", label: "Leaning One Window" },
  { value: "committed_two", label: "Committed Two Window" },
] as const;
export type Commitment = typeof COMMITMENTS[number]["value"];
export const commitmentOk = (value: string): value is Commitment => COMMITMENTS.some(item => item.value === value);

/** Pack ch.3 §2: Full (both price cards) or Two Window only (no One Window card, saving shown as confirmation). */
export type LetterVersion = "full" | "two_only";
export const LETTER_VERSION_LABEL: Record<LetterVersion, string> = { full: "Full", two_only: "Two Window only" };
/** The version rule: Committed Two Window, or a proven spender whatever the verbal answer, sends Two Window only; anything else sends the Full letter. */
export const letterVersion = (commitment: string, provenSpender: boolean): LetterVersion => (commitment === "committed_two" || provenSpender ? "two_only" : "full");

/** Pack ch.5 §5.1: the window levels, in climbing order. The Now step (the current level) also allows College or academy (`LEVEL_TIERS`). */
// Kept here (the same names and order as `LEVEL_TIERS` without College or academy) so this module does not import registration.ts, which imports it back.
export const WINDOW_LEVELS = ["Amateur", "Low semi pro", "Semi pro", "Low pro", "Mid pro"] as const;
export const WINDOW_LEVEL_OPTIONS = WINDOW_LEVELS.map(tier => ({ value: tier, label: tier }));
export const levelRank = (value: string) => (WINDOW_LEVELS as readonly string[]).indexOf(value);
/** Window 2 must be strictly above window 1 in tier order. */
export const window2Above = (window1Level: string, window2Level: string) => levelRank(window1Level) >= 0 && levelRank(window2Level) > levelRank(window1Level);
export const WINDOW2_LEVEL_ERROR = "Window 2 must be a higher level than window 1.";

/** Pack ch.5 §5.2, word for word. A copy change is a PR. */
export const WINDOW1_WHY = [
  { value: "mens_minutes", label: "Clubs higher up sign players with men's minutes and stats. This window gets you them." },
  { value: "game_time", label: "Regular game time is the fastest way to raise your level." },
  { value: "first_pro", label: "Your first professional environment, so clubs see you at that level." },
] as const;
/** Window 2 why lines and the timing each fits (both timings when `months` is empty). */
export const WINDOW2_WHY = [
  { value: "full_season", label: "A full season of minutes, stats and footage makes you a proven player, not a prospect.", months: ["12"] },
  { value: "half_season", label: "Half a season of men's minutes and new footage is enough to take to clubs in the next window.", months: ["6"] },
  { value: "higher_tier", label: "You go back to market at a higher tier, with better terms.", months: ["6", "12"] },
] as const;
export const WINDOW2_TIMINGS = [{ value: "6", label: "6 months later" }, { value: "12", label: "12 months later" }] as const;
export const window2WhyOptions = (months: string) => WINDOW2_WHY.filter(item => (item.months as readonly string[]).includes(months)).map(({ value, label }) => ({ value, label }));
export const whyText = (list: readonly { value: string; label: string }[], value: string) => list.find(item => item.value === value)?.label ?? "";

/* ---------- Window 1: the next Early and Mid windows ---------- */

/**
 * A window is a month key: Early (`YYYY-01`) or Mid (`YYYY-07`), so window 2 is window 1 plus 6 or 12 months. Issue #788: the name, the month range and the last day the closer,
 * the player and the staff see; the stored keys did not change. The dates per country are in Window Dates (`lib/window-dates.ts`).
 */
const WINDOW_PARTS = { "01": { name: "Early", months: "Jan to Mar", starts: "01-01", ends: "03-31" }, "07": { name: "Mid", months: "Jun to Sep", starts: "06-01", ends: "09-30" } } as const;
const WINDOW_MONTHS = ["01", "07"] as const;
const windowPart = (key: string) => WINDOW_PARTS[key.slice(5) as keyof typeof WINDOW_PARTS];
/** Issue #788: the line under each question where someone chooses a window (the closer form and the player's preferred window). */
export const WINDOW_DATES_NOTE = "Exact dates depend on the country.";
export const WINDOW_KEY = /^\d{4}-(01|07)$/;
/** "Early 2027 (Jan to Mar)" or "Mid 2027 (Jun to Sep)"; a text that is not a key stays as it is. */
export const windowLabel = (key: string) => (WINDOW_KEY.test(key) ? `${windowPart(key).name} ${key.slice(0, 4)} (${windowPart(key).months})` : key);
/** The next `count` windows from `today` (YYYY-MM-DD, business zone). A window is offered until its last month starts: Early until the end of February, Mid until the end of August. */
export function upcomingWindows(today: string, count = 4): { value: string; label: string }[] {
  const month = today.slice(0, 7), out: { value: string; label: string }[] = [];
  for (let year = Number(today.slice(0, 4)); out.length < count; year++) {
    for (const part of WINDOW_MONTHS) { const key = `${year}-${part}`; if (month < windowEndsOn(key).slice(0, 7) && out.length < count) out.push({ value: key, label: windowLabel(key) }); }
  }
  return out;
}
/** Issue #141: the last day of a window (UTC date): Early ends 31 March, Mid ends 30 September. Empty for a key that is not a window. */
export const windowEndsOn = (key: string) => (WINDOW_KEY.test(key) ? `${key.slice(0, 4)}-${windowPart(key).ends}` : "");
/** Issue #794: the first day of a window: Early starts 1 January, Mid starts 1 June. Empty for a key that is not a window. */
export const windowStartsOn = (key: string) => (WINDOW_KEY.test(key) ? `${key.slice(0, 4)}-${windowPart(key).starts}` : "");
/** Issue #141: the next `count` windows that have not ended on `today` (YYYY-MM-DD, UTC). A window stays open through its last day (31 March, 30 September). With `after` (YYYY-MM), only windows later than it. */
export function openWindows(today: string, count = 2, after = ""): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  for (let year = Number(today.slice(0, 4)); out.length < count; year++) {
    for (const part of WINDOW_MONTHS) { const key = `${year}-${part}`; if (windowEndsOn(key) >= today && key > after && out.length < count) out.push({ value: key, label: windowLabel(key) }); }
  }
  return out;
}
/** The window `months` after window 1 (6 or 12). */
export function laterWindow(window1: string, months: number): string {
  if (!WINDOW_KEY.test(window1)) return "";
  const index = Number(window1.slice(0, 4)) * 12 + Number(window1.slice(5)) - 1 + months;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}
/** The letter's "Window(s)" line, derived from window 1 (and window 2 for the Two Window program): "Early 2027 (Jan to Mar)" or "Early 2027 (Jan to Mar) and Mid 2027 (Jun to Sep)". */
export function windowsText(pkg: string, window1: string, window2Months: string): string {
  const first = windowLabel(window1);
  return pkg === "two_window" && (window2Months === "6" || window2Months === "12") ? `${first} and ${windowLabel(laterWindow(window1, Number(window2Months)))}` : first;
}

/* ---------- Prices (pack ch.5 §5.3) ---------- */

/** The part of a Price Book row that gives a list's prices. */
export type ListRow = Pick<PriceRow, "id" | "listId" | "program" | "fullMinor">;
/** The One Window and Two Window full prices of the closer's own list (the list of the chosen row). The chosen row gives its own program; the other is the list's cheapest active row. */
export function listPrices(book: readonly PriceRow[], chosen: ListRow): { oneMinor: number | null; twoMinor: number | null } {
  const { one, two } = listRows(book, chosen);
  return { oneMinor: one?.fullMinor ?? null, twoMinor: two?.fullMinor ?? null };
}
/** The row each program's price comes from (see `listPrices`), so a price in another currency can be looked up by row. */
export function listRows(book: readonly PriceRow[], chosen: ListRow): { one: ListRow | null; two: ListRow | null } {
  const pick = (program: PriceRow["program"]) => chosen.program === program ? chosen
    : book.filter(row => row.listId === chosen.listId && row.program === program && !row.archived).sort((a, b) => a.fullMinor - b.fullMinor)[0] ?? null;
  return { one: pick("one_window"), two: pick("two_window") };
}
/**
 * Issue #705: the prices the closer form's price strip shows for the chosen row and offer currency. A currency switched to fixed (issue #257) that has a fixed price for every row of
 * the strip shows those prices in that currency. Any other currency is a live rate: the strip shows the Price Book's euros (`liveRate`: the form says they are converted when sent).
 * The EUR prices are what is saved either way; this only changes what the closer reads.
 */
export type StripPrices = { currency: string; oneMinor: number | null; twoMinor: number | null; liveRate: boolean };
export function stripPrices(book: readonly PriceRow[], chosen: ListRow, currency: string, fixed: readonly FormFixedPrice[]): StripPrices {
  const { one, two } = listRows(book, chosen), rows = [one, two].filter((row): row is ListRow => row !== null);
  const fixedOf = (row: ListRow | null) => (row ? fixed.find(item => item.rowId === row.id && item.currency === currency)?.fullMinor ?? null : null);
  if (currency && currency !== "EUR" && rows.length && rows.every(row => fixedOf(row) !== null)) return { currency, oneMinor: fixedOf(one), twoMinor: fixedOf(two), liveRate: false };
  return { currency: "EUR", oneMinor: one?.fullMinor ?? null, twoMinor: two?.fullMinor ?? null, liveRate: !!currency && currency !== "EUR" };
}
export const MISSING_PRICE_ERROR = "Your price list needs both a One Window and a Two Window price for the Full letter. Ask an admin to add the missing one in the Price Book.";

/**
 * The price maths, automatic (closers cannot edit it): anchor = One Window × 2, saving = anchor − Two Window, per window = Two Window / 2, upgrade = Two Window − One Window.
 * The saving (tag and crossed-out anchor) shows only when it is at least 15% of the anchor. Minor units (cents); per window rounds down to the cent.
 */
export type PriceMaths = { anchorMinor: number; savingMinor: number; perWindowMinor: number; upgradeMinor: number; showSaving: boolean };
export function priceMaths(oneMinor: number, twoMinor: number): PriceMaths {
  const anchorMinor = oneMinor * 2, savingMinor = anchorMinor - twoMinor;
  return { anchorMinor, savingMinor, perWindowMinor: Math.floor(twoMinor / 2), upgradeMinor: twoMinor - oneMinor, showSaving: anchorMinor > 0 && savingMinor * 100 >= anchorMinor * 15 };
}

/* ---------- Answers and validation ---------- */

/** What the closer picks, as strings like the rest of the setup. `provenSpender` is "yes" when ticked. */
export type PathwayAnswers = {
  commitment: string; provenSpender: string; window1: string; window1Level: string; window1Why: string; window2Months: string; window2Level: string; window2Why: string;
};
export const emptyPathwayAnswers = (): PathwayAnswers => ({ commitment: "", provenSpender: "", window1: "", window1Level: "", window1Why: "", window2Months: "", window2Level: "", window2Why: "" });

/** The pathway as the server stores it (without the prices, which come from the Price Book). */
export type Pathway = {
  commitment: Commitment; provenSpender: boolean; version: LetterVersion;
  window1: string; window1Level: string; window1Why: string; window2Months: 6 | 12; window2Level: string; window2Why: string;
};

/** Checks the pathway picks. `pkg` is the program (Two Window only needs the Two Window program). Window 2 is required on every plan: the Full staircase always shows it. */
export function validatePathway(s: PathwayAnswers, today: string, pkg: string): { pathway?: Pathway; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  if (!commitmentOk(s.commitment)) errors.commitment = "Choose the player's verbal commitment.";
  if (s.provenSpender !== "" && s.provenSpender !== "yes") errors.provenSpender = "Tick proven spender or leave it clear.";
  const version = letterVersion(s.commitment, s.provenSpender === "yes");
  if (!errors.commitment && version === "two_only" && pkg && pkg !== "two_window") errors.package = "Two Window only needs the Two Window program. Choose a Two Window price, or change the commitment.";
  if (!upcomingWindows(today).some(item => item.value === s.window1)) errors.window1 = "Choose window 1 from the upcoming windows.";
  if (levelRank(s.window1Level) < 0) errors.window1Level = "Choose the window 1 target level.";
  if (!WINDOW1_WHY.some(item => item.value === s.window1Why)) errors.window1Why = "Choose why window 1.";
  if (s.window2Months !== "6" && s.window2Months !== "12") errors.window2Months = "Choose 6 or 12 months.";
  if (levelRank(s.window2Level) < 0) errors.window2Level = "Choose the window 2 target level.";
  else if (levelRank(s.window1Level) >= 0 && !window2Above(s.window1Level, s.window2Level)) errors.window2Level = WINDOW2_LEVEL_ERROR;
  if (!window2WhyOptions(s.window2Months).some(item => item.value === s.window2Why)) errors.window2Why = errors.window2Months ? "Choose the timing first." : "Choose why window 2.";
  if (Object.keys(errors).length) return { errors };
  return {
    errors,
    pathway: {
      commitment: s.commitment as Commitment, provenSpender: s.provenSpender === "yes", version, window1: s.window1, window1Level: s.window1Level, window1Why: s.window1Why,
      window2Months: Number(s.window2Months) as 6 | 12, window2Level: s.window2Level, window2Why: s.window2Why,
    },
  };
}

/* ---------- Stored row and the letter snapshot ---------- */

export type PlanPathwayRow = {
  commitment: string; proven_spender: number; window1: string; window1_level: string; window1_why: string; window2_months: number; window2_level: string; window2_why: string;
  letter_version: string; one_window_minor: number | null; two_window_minor: number | null;
};
/** What the letter snapshot freezes (`pathway`), for #224 to draw: the version, the staircase (Now, window 1, window 2 with the why lines as text), the prices and the onboard-by date. */
export type PathwaySnapshot = {
  version: LetterVersion; commitment: string; provenSpender: boolean; nowLevel: string;
  window1: { month: string; label: string; level: string; why: string };
  window2: { months: number; month: string; label: string; level: string; why: string };
  oneWindowMinor: number | null; twoWindowMinor: number | null; onboardBy: string;
};
export function pathwaySnapshot(row: PlanPathwayRow, nowLevel: string, onboardBy: string): PathwaySnapshot {
  const window2 = laterWindow(row.window1, row.window2_months);
  return {
    version: row.letter_version === "two_only" ? "two_only" : "full", commitment: row.commitment, provenSpender: row.proven_spender === 1, nowLevel,
    window1: { month: row.window1, label: windowLabel(row.window1), level: row.window1_level, why: whyText(WINDOW1_WHY, row.window1_why) },
    window2: { months: row.window2_months, month: window2, label: windowLabel(window2), level: row.window2_level, why: whyText(WINDOW2_WHY, row.window2_why) },
    oneWindowMinor: row.one_window_minor, twoWindowMinor: row.two_window_minor, onboardBy,
  };
}
/** The staff view on /approvals/[id]. */
export type PathwayView = { version: string; commitment: string; provenSpender: boolean; window1: string; window2: string; oneWindowMinor: number | null; twoWindowMinor: number | null };
export function pathwayView(row: PlanPathwayRow): PathwayView {
  const window2 = laterWindow(row.window1, row.window2_months);
  return {
    version: LETTER_VERSION_LABEL[row.letter_version === "two_only" ? "two_only" : "full"], commitment: COMMITMENTS.find(item => item.value === row.commitment)?.label ?? row.commitment,
    provenSpender: row.proven_spender === 1,
    window1: `${windowLabel(row.window1)}, ${row.window1_level}. ${whyText(WINDOW1_WHY, row.window1_why)}`,
    window2: `${windowLabel(window2)}, ${row.window2_months} months later, ${row.window2_level}. ${whyText(WINDOW2_WHY, row.window2_why)}`,
    oneWindowMinor: row.one_window_minor, twoWindowMinor: row.two_window_minor,
  };
}
