import pkg from "../../package.json";

/** The portal version: the "version" in apps/portal/package.json, edited by hand when a release should be told apart (plan 0048). */
export const APP_VERSION: string = pkg.version;

/** Where this copy of the portal runs (plan 0055): the Worker variable APP_ENV that wrangler.jsonc sets per environment. Anything else, or nothing, is a local run. */
export const APP_ENVIRONMENTS = ["production", "staging", "local"] as const;
export type AppEnvironment = (typeof APP_ENVIRONMENTS)[number];
export const parseEnvironment = (value: string | undefined): AppEnvironment => APP_ENVIRONMENTS.find(name => name === value?.trim().toLowerCase()) ?? "local";

/** The body of GET /api/health. `ready` stays the first key, so the deploy workflow's grep for `"ready":true` keeps matching. */
export const healthBody = (ready: boolean, environment: AppEnvironment) => ({ ready, version: APP_VERSION, environment });
