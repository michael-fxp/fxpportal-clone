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
/** A timestamp to its day, "November 26, 2026", in the viewer's time zone unless one is given. */
export const longDay = (iso: string, timeZone?: string) => new Date(iso).toLocaleDateString("en-US", { ...DAY, ...(timeZone ? { timeZone } : {}) });
/** A timestamp to "November 26, 2026 at 3:04 PM", in the viewer's time zone unless one is given. */
export const longDateTime = (iso: string, timeZone?: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", ...(timeZone ? { timeZone } : {}) });
