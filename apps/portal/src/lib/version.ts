import pkg from "../../package.json";

/** The portal version: the "version" in apps/portal/package.json, edited by hand when a release should be told apart (plan 0048). */
export const APP_VERSION: string = pkg.version;

/** Where this copy of the portal runs (plan 0055): the Worker variable APP_ENV that wrangler.jsonc sets per environment. Anything else, or nothing, is a local run. */
export const APP_ENVIRONMENTS = ["production", "staging", "local"] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];
export const parseEnvironment = (value: string | undefined): AppEnvironment => APP_ENVIRONMENTS.find(name => name === value?.trim().toLowerCase()) ?? "local";

/** The origin of an address (`https://host[:port]`), or null when it is empty or not a URL. APP_URL is public, so its origin may be shown (issue #349). */
export const originOf = (value: string | undefined | null): string | null => { try { return value?.trim() ? new URL(value.trim()).origin : null; } catch { return null; } };

/**
 * The body of GET /api/health. `ready` stays the first key, so the deploy workflow's grep for `"ready":true` keeps matching. `appUrl` (issue #349) is the origin of APP_URL,
 * the address in email links; the release smoke check compares it with the expected address of the environment. Null when APP_URL is not set or cannot be read.
 */
export const healthBody = (ready: boolean, environment: AppEnvironment, appUrl: string | null = null) => ({ ready, version: APP_VERSION, environment, appUrl });
