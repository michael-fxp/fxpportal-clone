import type { AppEnvironment } from "@/lib/version";

/**
 * The Better Auth dashboard plugin (plan 0081) and Sentinel (plan 0082): staging and, since plan 0090, production, each only when its own BETTER_AUTH_API_KEY is set. A local run never: these checks
 * refuse at runtime for any other environment, whatever key is there. The package is imported only after the check, so it is not on the start-up path.
 * Outbound while on: events to dash.better-auth.com and identification calls to kv.better-auth.com; with Sentinel also on, security checks to dash.better-auth.com at sign-in.
 * The owner accepted what a vendor-signed token can reach (plan 0081, Decisions 12 and 16; for production, plan 0090) and what Sentinel sends (plan 0082, Decision 4).
 */
export const DASH_ENVIRONMENTS: readonly string[] = ["staging", "production"];

export function dashEnabled({ appEnv, key }: { appEnv: AppEnvironment | string | undefined; key: string | undefined }) {
  return !!appEnv && DASH_ENVIRONMENTS.includes(appEnv) && !!key?.trim();
}

/** The setting that turns Sentinel on (plan 0082). Off unless it says exactly "on": missing, empty, "off" or anything else is off. A Worker variable of the same name overrides the file, with no redeploy. */
export const SENTINEL_SETTING = "BETTER_AUTH_SENTINEL";

/** Sentinel runs only where the dashboard plugin may, and only when its setting is on. */
export function sentinelEnabled({ appEnv, key, setting }: { appEnv: AppEnvironment | string | undefined; key: string | undefined; setting: string | undefined }) {
  return dashEnabled({ appEnv, key }) && setting?.trim().toLowerCase() === "on";
}

/** Open, unsigned invitation routes in the plugin: `accept-invitation` signs someone in with no password. Invites here are custom, so these stay 404 even with the plugin on. */
export const DASH_BLOCKED_PATHS: readonly string[] = ["/dash/accept-invitation", "/dash/complete-invitation", "/dash/complete-invitation-handoff", "/dash/complete-invitation-social"];

/** How often a signed-in account's `lastActiveAt` may be written again (plan 0082): the plugin's default, 5 minutes. */
export const ACTIVITY_INTERVAL_MS = 300_000;

/**
 * Sentinel's checks (plan 0082, Decision 3): log only, nothing blocks. Email normalization and validation are off: the portal owns its email rules, and normalizing would rewrite the typed address.
 * Impossible travel, stale users, compromised passwords and free-trial abuse are off: the first needs the browser client, the second can make the vendor send mail, the last two act on routes the library
 * does not serve here.
 */
export const SENTINEL_SECURITY = {
  credentialStuffing: { enabled: true, action: "log" },
  velocity: { enabled: true, action: "log" },
  botBlocking: { action: "log" },
  suspiciousIpBlocking: { action: "log" },
  impossibleTravel: { enabled: false },
  staleUsers: { enabled: false },
  compromisedPassword: { enabled: false },
  freeTrialAbuse: { enabled: false },
  emailValidation: { enabled: false },
  emailNormalization: { enabled: false },
} as const;

/** The dashboard plugin, with activity tracking (plan 0082), or undefined when it must not run. */
export async function loadDash(options: { appEnv: AppEnvironment | string | undefined; key: string | undefined }) {
  if (!dashEnabled({ appEnv: options.appEnv, key: options.key })) return undefined;
  const { dash } = await import("@better-auth/infra");
  return dash({ apiKey: options.key!.trim(), activityTracking: { enabled: true, updateInterval: ACTIVITY_INTERVAL_MS } });
}

/** Sentinel, held to observe only, or undefined when it must not run. A short timeout: its check is awaited before the password is (plan 0082). */
export async function loadSentinel(options: { appEnv: AppEnvironment | string | undefined; key: string | undefined; setting: string | undefined }) {
  if (!sentinelEnabled(options)) return undefined;
  const { sentinel } = await import("@better-auth/infra");
  return observeOnly(sentinel({ apiKey: options.key!.trim(), sentinelHeaders: "modern", apiOptions: { timeout: 1500 }, kvOptions: { timeout: 1000, retry: { attempts: 0 } }, security: SENTINEL_SECURITY }));
}

type Hook = { matcher: (context: never) => boolean; handler: (input: { path?: string }) => Promise<unknown> };
/**
 * Whatever Sentinel's before hooks throw is logged and dropped, so a sign-in goes on as if Sentinel were off (plan 0082, Decisions 3 and 6). That covers a vendor verdict and the plugin's own
 * fail-closed answer to an unexpected vendor error (a 400 or 402 becomes "Access denied." for everyone). The log names the path and the status, never a value from the request.
 */
export function observeOnly<P extends { hooks?: { before?: unknown[] } }>(plugin: P): P {
  const before = (plugin.hooks?.before ?? []) as Hook[];
  const wrapped = before.map(hook => ({
    ...hook,
    handler: async (input: { path?: string }) => {
      try { return await hook.handler(input); }
      catch (error) {
        const status = (error as { statusCode?: unknown; status?: unknown }).statusCode ?? (error as { status?: unknown }).status ?? "unknown";
        console.warn(`Sentinel would have refused ${input.path ?? "a request"} (${String(status)}); observe only, so it goes on.`);
        return undefined;
      }
    },
  }));
  return { ...plugin, hooks: { ...plugin.hooks, before: wrapped } } as P;
}
