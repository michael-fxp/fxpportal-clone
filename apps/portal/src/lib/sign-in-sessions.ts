export const SIGN_IN_RANGES = { "1h": "1 hour", "24h": "24 hours", "7d": "7 days", "30d": "30 days" } as const;
export type SignInRange = keyof typeof SIGN_IN_RANGES;
export type SignInRecord = { id: string; location: string; device: string; ip_address: string; created_at: string; status: "success" | "failure" };
export const SIGN_IN_PAGE_SIZE = 25;

export function relativeSignInTime(timestamp: string, now = Date.now()) {
  const seconds = Math.max(0, Math.floor((now - Date.parse(timestamp)) / 1000));
  if (seconds < 60) return "Just now";
  const [value, unit] = seconds < 3600 ? [Math.floor(seconds / 60), "minute"] : seconds < 86400 ? [Math.floor(seconds / 3600), "hour"] : [Math.floor(seconds / 86400), "day"];
  return `${value} ${unit}${value === 1 ? "" : "s"} ago`;
}
