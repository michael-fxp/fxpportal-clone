import pkg from "../../package.json";

/** The portal version: the "version" in apps/portal/package.json, edited by hand when a release should be told apart (plan 0048). */
export const APP_VERSION: string = pkg.version;

/** The body of GET /api/health. `ready` stays the first key, so the deploy workflow's grep for `"ready":true` keeps matching. */
export const healthBody = (ready: boolean) => ({ ready, version: APP_VERSION });
