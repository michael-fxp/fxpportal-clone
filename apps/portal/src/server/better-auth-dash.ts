import type { AppEnvironment } from "@/lib/version";

/**
 * The Better Auth dashboard plugin (plan 0081): staging only. Two layers keep it out of production: next.config.ts aliases `@better-auth/infra` to a stub for any build whose target is
 * not staging, and this check refuses at runtime whatever the build holds. The package is imported only after the check, so it is not on the start-up path.
 * Outbound while on: events to dash.better-auth.com and identification calls to kv.better-auth.com. The owner accepted what a vendor-signed token can reach on staging (plan 0081, Decisions 12 and 16).
 */
export function dashEnabled({ appEnv, key }: { appEnv: AppEnvironment | string | undefined; key: string | undefined }) {
  return appEnv === "staging" && !!key?.trim();
}

/** Open, unsigned invitation routes in the plugin: `accept-invitation` signs someone in with no password. Invites here are custom, so these stay 404 even with the plugin on. */
export const DASH_BLOCKED_PATHS: readonly string[] = ["/dash/accept-invitation", "/dash/complete-invitation", "/dash/complete-invitation-handoff", "/dash/complete-invitation-social"];

/** The plugin, or undefined when it must not run. */
export async function loadDash(options: { appEnv: AppEnvironment | string | undefined; key: string | undefined }) {
  if (!dashEnabled({ appEnv: options.appEnv, key: options.key })) return undefined;
  const { dash } = await import("@better-auth/infra");
  return dash({ apiKey: options.key!.trim(), activityTracking: { enabled: false } });
}
