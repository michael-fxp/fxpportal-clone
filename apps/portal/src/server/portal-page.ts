import { cache } from "react";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { ACTIVE_CHILD_COOKIE } from "@/lib/portal-context";
import type { PlayerOnlySurface } from "@/lib/portal-context";
import { session } from "./auth";
import { db } from "./db";
import { resolvePortalContext } from "./portal-context";
import type { PortalContext, PortalResolution, PortalUser } from "./portal-context";

/**
 * Issue #605: the page side of the Player Portal boundary (`server/portal-context.ts` is the API side). One resolution per request (`cache`), shared by the `(app)` layout's
 * gates and every page and streamed section: who is signed in (a parent session counts here, as does a partner's, which stays `other` and is sent to /partner by the layout)
 * and, for a guardian, the child the HttpOnly cookie names, checked against `parent_links` on this request.
 */
export const portalForPage = cache(async (): Promise<PortalResolution> => {
  // A password still to change counts here too: the `(app)` gates send that session to /change-password (`gateRedirect`).
  const current = await session({ allowParent: true, allowPartner: true, allowPasswordChange: true });
  const jar = await cookies();
  return resolvePortalContext(db, current?.user, jar.get(ACTIVE_CHILD_COOKIE)?.value);
});

/**
 * The context of a `/player/*` page: the player (for a guardian, the child) and who acts. Anyone else leaves: a guardian who has not picked a child, or whose cookie names a child no longer linked, goes to /parent to pick; a
 * guardian with no usable child, or on a surface that stays with the player (`surface`), gets the not-found page; a password still to change goes to /change-password; any other session goes to `/`, as before.
 */
export async function playerForPage(options: { surface?: PlayerOnlySurface } = {}): Promise<PortalContext> {
  const portal = await portalForPage();
  if (portal.kind === "context") {
    // A password still to change reads nothing (the `(app)` gates send it to /change-password, `gateRedirect`).
    if (portal.context.player.mustChangePassword) redirect("/change-password");
    if (portal.context.guardian && options.surface) notFound();
    return portal.context;
  }
  if (portal.kind === "refused") { if (portal.reason === "choose" || portal.reason === "unlinked") redirect("/parent"); notFound(); }
  return redirect("/");
}

/** The player this request serves (the child, for a guardian), or undefined for anyone else (signed out, another role, a guardian with no usable child, a password still to change): the quiet read of `portalForPage`. */
export async function portalPlayer(): Promise<PortalUser | undefined> {
  const portal = await portalForPage();
  return portal.kind === "context" && !portal.context.player.mustChangePassword ? portal.context.player : undefined;
}
