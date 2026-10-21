/** Pure helpers for the dashboard greeting and date. */
export function greeting(hour: number) {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

/** Hour of day (0-23) in the given IANA time zone. */
export function hourIn(date: Date, timeZone: string) {
  return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone }).format(date));
}

/** For example "Wed, Oct 21, 2026". */
export function formatLongDate(date: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone }).format(date);
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;
