import { notFound, redirect } from "next/navigation";
import { can, type Action } from "@/lib/permissions";
import { appGate } from "./app-gate";

/**
 * The `(app)` gates a page runs itself, before its first read: signed out or disabled (to /login), a guardian without a usable child, a parent, a partner, and a password
 * still to change (to /change-password). Next.js renders a page even when its layout redirects, so the layout's gates alone do not protect a page's reads. Returns the user the
 * page serves (for a guardian, the child). For a page with one permission, use `staffPage`.
 */
export async function appPage() {
  const gate = await appGate();
  if (gate.kind === "redirect") redirect(gate.to);
  // Issue #605: a guardian with no usable child gets the not-found page, as in the layout.
  if (gate.kind === "not_found") notFound();
  return gate.user;
}

/**
 * The access check a staff page runs itself, before its first read. Next.js renders a page even when its layout redirects, so a check in `layout.tsx` alone sent the
 * page's data in the redirect body and the RSC payload to anyone (signed out, a player, a closer, staff without the permission): the Opportunity Bank's pay and the
 * default password on /users, for example. Uses the `(app)` gates (`appPage`), then the page's permission.
 */
export async function staffPage(action: Action) {
  const user = await appPage();
  if (!can(user, action)) redirect("/forbidden");
  return user;
}
