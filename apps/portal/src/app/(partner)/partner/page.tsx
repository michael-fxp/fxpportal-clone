import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PartnerHome } from "@/components/partner-home";
import { partnerPage } from "@/server/partner-page";
import { listPartnerPlayers } from "@/server/partner-portal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Partner portal · FUTXPERFORM" };

/**
 * Issue #268: a placement partner's landing page. Only a partner session reaches it (`allowPartner`, `partner.self`); anyone else goes to their own home.
 * Slice B: every player assigned to the partner, with the allow-listed fields only (`PartnerPlayer`). Issue #473: one searchable table; Open shows a player in a modal.
 */
export default async function Partner() {
  const { env, partner } = await partnerPage();
  if (!partner) redirect("/login");
  return <PartnerHome players={await listPartnerPlayers(env, partner.id)} />;
}
