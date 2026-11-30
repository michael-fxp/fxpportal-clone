import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicLayout } from "@fxp/design-system";
import { PlayerClubCard } from "@/components/player-club-card";
import { publicClubCardView } from "@/server/player-card-runtime";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Player card · FUTXPERFORM", robots: { index: false, follow: false }, referrer: "no-referrer" };

/**
 * Issue #232: the public share page of a player's club card, `/card/<contactId>`, on the hosted CV page's rules (#182, partner rules #142): no sign-in, noindex and
 * no-referrer, no contact details and no CV download. "Contact via FXP" goes to FXP. An unknown id, or a player with no approved CV, is a 404.
 */
export default async function SharedClubCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let view: Awaited<ReturnType<typeof publicClubCardView>>;
  try { view = await publicClubCardView(id); } catch {
    console.error(JSON.stringify({ event: "club_card_public_failed" }));
    view = undefined;
  }
  if (!view) notFound();
  return (
    <PublicLayout brandLabel="Player card" brandHref="/">
      <div className="club-share-page">
        <PlayerClubCard audience="public" card={view.card} contactHref={view.contactHref} />
      </div>
    </PublicLayout>
  );
}
