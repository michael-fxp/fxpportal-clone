import { notFound, redirect } from "next/navigation";
import { can, type Action } from "@/lib/permissions";
import { appGate } from "./app-gate";

/**
 * The access check a staff page runs itself, before its first read. Next.js renders a page even when its layout redirects, so a check in `layout.tsx` alone sent the
 * page's data in the redirect body and the RSC payload to anyone (signed out, a player, a closer, staff without the permission): the Opportunity Bank's pay and the
 * default password on /users, for example. Uses the `(app)` gates (signed out, disabled, parent, partner, password to change), then the page's permission.
 */
export async function staffPage(action: Action) {
  const gate = await appGate();
  if (gate.kind === "redirect") redirect(gate.to);
  // Issue #605: a guardian with no usable child gets the not-found page, as in the layout.
  if (gate.kind === "not_found") notFound();
  if (!can(gate.user, action)) redirect("/forbidden");
  return gate.user;
}
