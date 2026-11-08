/**
 * What `@better-auth/infra` resolves to in any build whose target is not staging (next.config.ts, plan 0081). If this ever runs, a build for another environment tried to start the dashboard plugin, so it stops rather than sending anything.
 */
export function dash(): never {
  throw new Error("The Better Auth dashboard plugin is not part of this build.");
}
