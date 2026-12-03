import { cache } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PublicLayout } from "@fxp/design-system";
import { PlayerClubCard } from "@/components/player-club-card";
import { clubCardMetadata } from "@/lib/club-card";
import { appBaseUrl } from "@/server/approval-notice-runtime";
import { publicClubCardView } from "@/server/player-card-runtime";

export const dynamic = "force-dynamic";
/** Every share page, a 404 included: not indexed, and the link sends no referrer. */
const PAGE_RULES: Metadata = { title: "Player card · FUTXPERFORM", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Issue #384: the page and its metadata read the card once per request. A failed read is logged and is a 404, like a missing card. */
const cardView = cache(async (id: string) => {
  try { return await publicClubCardView(id); } catch {
    console.error(JSON.stringify({ event: "club_card_public_failed" }));
    return undefined;
  }
});

/** Issue #384: the unfurl (title, description, image) from the public card's fields only; a 404 card gets no player metadata. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const view = await cardView(id);
  if (!view) return PAGE_RULES;
  return { ...clubCardMetadata(view.card, await appBaseUrl()), robots: PAGE_RULES.robots, referrer: PAGE_RULES.referrer };
}

/**
 * Issue #232: the public share page of a player's club card, `/card/<contactId>`, on the hosted CV page's rules (#182, partner rules #142): no sign-in, noindex and
 * no-referrer, no contact details and no CV download. "Contact via FXP" goes to FXP. An unknown id, or a player with no approved CV, is a 404.
 * Issue #384: the same trading card as the player's Me tab, in the player theme (matte gold, dark, no theme switch), with "Contact via FXP" as its one action.
 */
export default async function SharedClubCard({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await cardView(id);
  if (!view) notFound();
  return (
    <PublicLayout brandLabel="Player card" brandHref="/" playerTheme>
      <div className="club-share-page">
        <PlayerClubCard audience="public" card={view.card} contactHref={view.contactHref} />
      </div>
    </PublicLayout>
  );
}
