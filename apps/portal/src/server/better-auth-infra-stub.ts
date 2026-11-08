/**
 * What `@better-auth/infra` resolves to in any build whose target is not staging (next.config.ts, plans 0081 and 0082). If either runs, a build for another environment tried to start a vendor plugin, so
 * it stops rather than sending anything.
 */
export function dash(): never {
  throw new Error("The Better Auth dashboard plugin is not part of this build.");
}

export function sentinel(): never {
  throw new Error("The Better Auth Sentinel plugin is not part of this build.");
}
