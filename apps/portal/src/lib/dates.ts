/**
 * One date format across the onboarding flow (owner, 19 Nov 2026): "November 26, 2026", and "November 26, 2026 at 3:04 PM" with a time.
 * Pinned to en-US so the server and the browser render the same text.
 */
const DAY: Intl.DateTimeFormatOptions = { month: "long", day: "numeric", year: "numeric" };

/** "2026-11-26" (a calendar day, no time zone) to "November 26, 2026". */
export function longDate(iso: string): string {
  const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", { ...DAY, timeZone: "UTC" });
}
/** "14 Mar 2007" from a YYYY-MM-DD date, for the short values of the Onboard Player form; anything else as it is. */
export function shortDate(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  return year && month && day ? new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : iso;
}
/** A timestamp to its day, "November 26, 2026", in the viewer's time zone unless one is given. */
export const longDay = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString("en-US", { ...DAY, ...(timeZone ? { timeZone } : {}) });
/** A timestamp to "November 26, 2026 at 3:04 PM", in the viewer's time zone unless one is given. */
export const longDateTime = (iso: string, timeZone?: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", ...(timeZone ? { timeZone } : {}) });

/**
 * Issue #171: every date on a player screen reads DD/MM/YYYY ("26/11/2026"), in place of `longDate` there. Staff screens keep the long form.
 * A calendar day ("2026-11-26") is read as is; a timestamp is read in the given time zone, else the viewer's.
 */
export function playerDate(iso: string, timeZone?: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) { const [year, month, day] = iso.slice(0, 10).split("-"); return `${day}/${month}/${year}`; }
  return new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", ...(timeZone ? { timeZone } : {}) });
}
/** A timestamp to "26/11/2026, 15:04" (24-hour), in the given time zone, else the viewer's. */
export const playerDateTime = (iso: string, timeZone?: string) => new Date(iso).toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(timeZone ? { timeZone } : {}) });
