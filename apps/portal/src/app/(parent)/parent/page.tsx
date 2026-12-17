import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { GuardianEntry } from "@/components/guardian-entry";
import { portalForPage } from "@/server/portal-page";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your children · FUTXPERFORM" };

/**
 * Issue #605 (epic #606): a guardian's entry. The old read-only summary is retired: a guardian uses the Player Portal (`/player/*`) for their child. One linked child (or the child
 * last picked, from the HttpOnly cookie, checked against `parent_links`): straight to `/player/home`. Two or more and none picked: the child picker. None linked: the empty state
 * with Sign out. Anyone who is not an active guardian leaves: signed out to /login, any other role to `/`.
 */
export default async function Parent() {
  const portal = await portalForPage();
  if (portal.kind === "signed_out") redirect("/login");
  if (portal.kind === "other") redirect("/");
  if (portal.kind === "context") redirect(portal.context.guardian ? "/player/home" : "/");
  if (portal.reason === "inactive") redirect("/login");
  return <GuardianEntry parentName={portal.actor.name} items={portal.children} />;
}
