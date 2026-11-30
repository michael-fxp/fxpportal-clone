import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PartnerPlayerView } from "@/components/partner-player";
import { partnerPage } from "@/server/partner-page";
import { partnerPlayer } from "@/server/partner-portal";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Player · Partner portal · FUTXPERFORM", robots: { index: false, follow: false } };

/** Issue #268, slice B: one of the partner's players by assignment ref. A malformed, unknown or another partner's ref is 404. */
export default async function PartnerPlayerPage({ params }: { params: Promise<{ ref: string }> }) {
  const { user, env, partner } = await partnerPage();
  if (!partner) redirect("/login");
  const player = await partnerPlayer(env, partner.id, (await params).ref);
  if (!player) notFound();
  return <PartnerPlayerView name={user.name} player={player} />;
}
