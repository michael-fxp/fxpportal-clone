import { z } from "zod";
import { countryName } from "./payment-plan";
import { regionListText } from "./regions";
import type { RegionMapping } from "./regions";

/**
 * Window Dates (issue #179): the transfer windows per country, kept by LORE on an admin page, and the countdown message on the unpaid Home. Pure: no database, no clock
 * (today is passed in, in the plan's time zone). Country is ISO alpha-2, or `ALL` for "All other leagues".
 */
export const ALL_LEAGUES = "ALL";
export const ALL_LEAGUES_LABEL = "All other leagues";
export const WINDOWS = ["Winter", "Spring", "Summer"] as const;
export type WindowName = typeof WINDOWS[number];
export const WINDOW_STATUSES = [{ value: "confirmed", label: "Confirmed" }, { value: "estimate", label: "Estimate" }, { value: "default", label: "Default" }] as const;
export type WindowStatus = typeof WINDOW_STATUSES[number]["value"];

export type WindowRow = { id: string; country: string; window: WindowName; opensOn: string; closesOn: string | null; status: WindowStatus };

/**
 * The spring message (Brief 10.5). PLACEHOLDER until JAY confirms the Brief's text as written (and its ending, the summer window opening): change `SPRING_MESSAGE_VERSION` with the text.
 */
export const SPRING_MESSAGE_VERSION = "2026-11-23-placeholder";
export const SPRING_MESSAGE = "Spring is when clubs plan the summer. Your CV, video and shortlist need to be ready before the summer window opens.";
export const PREPARATION_MESSAGE = "Preparation phase. Clubs plan squads now. Your CV, video and shortlist need to be ready before the window opens.";
/** A next window this many days away or more is the preparation phase (rule 4). */
export const PREPARATION_DAYS = 90;
/** Where the player's country is not known yet (no target country on the plan): the "All other leagues" rows, named this way. */
export const UNKNOWN_COUNTRY = "your target country";

const WINDOW_WORD: Record<WindowName, string> = { Winter: "January", Spring: "spring", Summer: "summer" };
const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const dayCount = (count: number) => `${count} ${count === 1 ? "day" : "days"}`;
const byOpens = (a: WindowRow, b: WindowRow) => a.opensOn.localeCompare(b.opensOn) || (a.closesOn ?? "9999").localeCompare(b.closesOn ?? "9999");

/** The rows that apply to a country: its own, and the "All other leagues" Summer row when it has no Summer row of its own (or is not in the table, or is unknown). */
export function windowsFor(rows: readonly WindowRow[], country: string | null): WindowRow[] {
  const own = country ? rows.filter(row => row.country === country) : [];
  return own.some(row => row.window === "Summer") ? own : [...own, ...rows.filter(row => row.country === ALL_LEAGUES && row.window === "Summer")];
}

/** The countdown: the message, and the date it counts to ("about" before an estimate). `rule` is the rule that matched (1 to 5), for tests and support. */
export type WindowMessage = { rule: 1 | 2 | 3 | 4 | 5; text: string; date: { label: "Closes" | "Opens"; on: string; about: boolean; /** Issue #229: the window it counts to, for the Home tile. */ window: WindowName } | null };

/**
 * The countdown message (issue #179), first match wins:
 * 1. Until the country's January (Winter) window closes (the nearest Winter row that closes today or later): "[X] days until the January window closes in [country]."
 * 2. From 1 February until the summer window opens: the spring message, for every player, with a countdown to the country's spring close when it has a Spring row not closed yet.
 * 3. While any other window is open (opens ≤ today ≤ closes): "[X] days until the [window] window closes in [country]." A window with no close date: "The summer window is open in [country]".
 * 4. The next window (the first row that opens after today) is 90 days away or more, or there is none: the preparation message.
 * 5. Otherwise: "[X] days until the [window] window opens in [country]."
 */
export function windowMessage(input: { today: string; country: string | null; rows: readonly WindowRow[]; /** Issue #790: what to call the place when no country is known. */ unknown?: string | null }): WindowMessage {
  const { today } = input, rows = windowsFor(input.rows, input.country).sort(byOpens);
  const place = input.country ? countryName(input.country) : input.unknown || UNKNOWN_COUNTRY;
  const closes = (row: WindowRow) => ({ label: "Closes" as const, on: row.closesOn!, about: row.status === "estimate", window: row.window });
  const opens = (row: WindowRow) => ({ label: "Opens" as const, on: row.opensOn, about: row.status === "estimate", window: row.window });

  const winter = rows.filter(row => row.window === "Winter" && row.closesOn && row.closesOn >= today).sort((a, b) => a.closesOn!.localeCompare(b.closesOn!))[0];
  if (winter) return { rule: 1, text: `${dayCount(days(today, winter.closesOn!))} until the January window closes in ${place}.`, date: closes(winter) };

  const summer = rows.find(row => row.window === "Summer" && row.opensOn > today && row.opensOn.slice(0, 4) === today.slice(0, 4));
  if (summer && today.slice(5) >= "02-01") {
    const spring = input.country ? rows.find(row => row.window === "Spring" && row.country === input.country && row.closesOn && row.closesOn >= today) : undefined;
    return spring
      ? { rule: 2, text: `${SPRING_MESSAGE} ${dayCount(days(today, spring.closesOn!))} until the spring window closes in ${place}.`, date: closes(spring) }
      : { rule: 2, text: SPRING_MESSAGE, date: null };
  }

  const open = rows.find(row => row.opensOn <= today && (!row.closesOn || row.closesOn >= today));
  if (open) return open.closesOn
    ? { rule: 3, text: `${dayCount(days(today, open.closesOn))} until the ${WINDOW_WORD[open.window]} window closes in ${place}.`, date: closes(open) }
    : { rule: 3, text: `The ${WINDOW_WORD[open.window]} window is open in ${place}`, date: null };

  const next = rows.find(row => row.opensOn > today);
  if (!next || days(today, next.opensOn) >= PREPARATION_DAYS) return { rule: 4, text: PREPARATION_MESSAGE, date: null };
  return { rule: 5, text: `${dayCount(days(today, next.opensOn))} until the ${WINDOW_WORD[next.window]} window opens in ${place}.`, date: opens(next) };
}

/**
 * Issue #201: the countries the countdown looks at for the player's ticked target regions: every Window Dates country whose region (the admin mapping) is ticked.
 * Never `ALL`. Sorted by code.
 */
export function candidateCountries(rows: readonly WindowRow[], regions: readonly string[], mapping: RegionMapping): string[] {
  const wanted = new Set(regions);
  return [...new Set(rows.map(row => row.country).filter(country => country !== ALL_LEAGUES))]
    .filter(country => { const region = mapping(country); return region !== null && wanted.has(region); }).sort();
}

/**
 * Issue #201 (Senior Developer, decision 2): the message to show of one per candidate country. First: the earliest close date (rules 1 to 3 with a date); then a window open
 * with no close date (rule 3); then the spring message with no date (rule 2); then the earliest opening date (rule 5); then the preparation message (rule 4).
 * Ties: Confirmed before Estimate, then the country name. Null when there is no candidate.
 */
export function soonestWindow(messages: readonly { country: string; message: WindowMessage }[]): { country: string; message: WindowMessage } | null {
  const rank = ({ message }: { message: WindowMessage }) =>
    message.date?.label === "Closes" ? 0 : message.rule === 3 ? 1 : message.rule === 2 ? 2 : message.rule === 5 ? 3 : 4;
  const sorted = [...messages].sort((a, b) => rank(a) - rank(b) || (a.message.date?.on ?? "").localeCompare(b.message.date?.on ?? "")
    || Number(a.message.date?.about ?? false) - Number(b.message.date?.about ?? false) || countryName(a.country).localeCompare(countryName(b.country)));
  return sorted[0] ?? null;
}

/**
 * Issue #201: the unpaid Home's countdown. No saved regions (an older plan): the target country, as in #179. Regions saved: `windowMessage` once per candidate country and
 * the soonest (`soonestWindow`); the message names that country. Regions with no Window Dates country: the "All other leagues" rows, and the message
 * names the regions.
 */
export function regionCountdown(input: { today: string; rows: readonly WindowRow[]; regions: readonly string[]; mapping: RegionMapping; targetCountry: string | null }): WindowMessage {
  const { today, rows } = input;
  if (!input.regions.length) return windowMessage({ today, country: input.targetCountry, rows });
  const candidates = candidateCountries(rows, input.regions, input.mapping);
  return soonestWindow(candidates.map(country => ({ country, message: windowMessage({ today, country, rows }) })))?.message ?? windowMessage({ today, country: null, rows, unknown: regionListText(input.regions) });
}

/**
 * Issue #229: the live Home's "days to the window" tile from the countdown: a whole number of days and its label. Counting to an opening: "Days to the January window";
 * while a window is open: "Days until the January window closes". No date (the spring or preparation message, an open window with no close): null, the tile is hidden.
 */
export function windowTile(message: WindowMessage, today: string): { days: number; label: string } | null {
  if (!message.date) return null;
  const name = message.date.window === "Winter" ? "January" : message.date.window;
  return message.date.label === "Opens"
    ? { days: days(today, message.date.on), label: `Days to the ${name} window` }
    : { days: days(today, message.date.on), label: `Days until the ${name} window closes` };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const realDay = (value: string) => DAY.test(value) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
/** The admin form's body (create and edit). */
export const windowSchema = z.strictObject({
  country: z.string().trim().transform(value => value.toUpperCase()).refine(value => value === ALL_LEAGUES || /^[A-Z]{2}$/.test(value), "Choose the country."),
  window: z.enum(WINDOWS, { message: "Choose the window." }),
  opensOn: z.string().refine(realDay, "Enter the date the window opens."),
  closesOn: z.string().refine(value => value === "" || realDay(value), "Enter the date the window closes, or leave it empty.").transform(value => value || null),
  status: z.enum(["confirmed", "estimate", "default"], { message: "Choose the status." }),
}).refine(value => !value.closesOn || value.closesOn >= value.opensOn, { message: "The window cannot close before it opens.", path: ["closesOn"] });
export type WindowInput = z.infer<typeof windowSchema>;
export const windowCountryLabel = (country: string) => country === ALL_LEAGUES ? ALL_LEAGUES_LABEL : countryName(country);
