import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerHome } from "@/components/partner-home";
import { session } from "@/server/auth";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Partner portal · FUTXPERFORM" };

/**
 * Issue #268, slice A: a placement partner's landing page. Only a partner session reaches it (`allowPartner`); anyone else goes to their own home.
 * It says what is coming: the assigned players with their CV and video (slice B) and the opportunity form (slice C). It shows no player data yet.
 */
export default async function Partner() {
  const current = await session({ allowPartner: true });
  if (!current?.user || current.user.status === "disabled") redirect("/login");
  if (!can(current.user, "partner.self")) redirect("/");
  if (current.user.mustChangePassword) redirect("/login");
  return <PartnerHome name={current.user.name} />;
}
