import { contactViaFxp, cvDownload, shareCardPath } from "@/lib/club-card";
import type { CardAudience, ClubCardData, CvDownload } from "@/lib/club-card";
import type { PlayerDetail } from "@/lib/player-detail";
import { appBaseUrl } from "./approval-notice-runtime";
import { db } from "./db";
import { clubCard, publicClubCard } from "./player-card";
import { envValue } from "./runtime-env";

/** Issue #232: what the Me tab and the share page render. `contactHref`: FXP Support (never the player); null hides the action. */
export type ClubCardView = { card: ClubCardData; contactHref: string | null; download?: CvDownload; shareUrl?: string };

const env = (key: string) => envValue(key).catch(() => undefined);

async function contactFor(audience: CardAudience, card: ClubCardData) {
  const [whatsapp, contact, base] = await Promise.all([env("SUPPORT_WHATSAPP"), env("SUPPORT_CONTACT"), appBaseUrl()]);
  const cardUrl = base ? `${base.replace(/\/+$/, "")}${shareCardPath(card.contactId)}` : shareCardPath(card.contactId);
  return contactViaFxp({ whatsapp, contact, audience, playerName: card.name, cardUrl });
}

/** The signed-in player's own card for Me, from the record `ownPlayerPage` already read (already made safe by `toPlayerView`). Undefined when it could not be built: Me then shows the rest. */
export async function ownClubCardView(detail: PlayerDetail, accountId: string | undefined): Promise<ClubCardView | undefined> {
  try {
    const { player } = detail;
    const card = await clubCard(await db(), { contactId: player.id, audience: "player", accountId, profile: player, zone: await env("BUSINESS_TIME_ZONE") });
    return { card, contactHref: await contactFor("player", card), download: cvDownload(detail.cv), shareUrl: shareCardPath(player.id) };
  } catch {
    console.error(JSON.stringify({ event: "club_card_own_failed" }));
    return undefined;
  }
}

/** The public share page's card, or undefined (404) for an unknown id or a player with no approved CV. */
export async function publicClubCardView(contactId: string): Promise<ClubCardView | undefined> {
  const card = await publicClubCard(await db(), contactId, await env("BUSINESS_TIME_ZONE"));
  return card && { card, contactHref: await contactFor("public", card) };
}
