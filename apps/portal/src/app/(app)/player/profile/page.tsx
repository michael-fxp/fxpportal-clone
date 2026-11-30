import { redirect } from "next/navigation";
import { Alert, Card, Item, buttonClass } from "@fxp/design-system";
import { PlayerClubCard } from "@/components/player-club-card";
import { PlayerDetail } from "@/components/player-detail";
import { ownPlayerPage } from "@/server/own-player-page";
import { ownClubCardView } from "@/server/player-card-runtime";
import { playerIdFor } from "@/server/shortlist";
import { db } from "@/server/db";

export const dynamic = "force-dynamic";

/**
 * My profile (issue #143): the player's own Overview and Activity (owner, 18 Nov: no Intake tab or Next Action). Read only.
 * An old `?tab=cv`, `?tab=assets` or `?tab=video` goes to that step of the wizard.
 * Issue #229: this is the "Me" tab; Settings left the tab island and opens from the link at the bottom.
 * Issue #232: "How clubs see you" leads the page (the club card with the shield, tiles, highlights, Contact via FXP, Download CV and Share card); the tabs and Settings follow.
 */
export default async function PlayerProfile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === "cv" || tab === "assets") redirect("/player/home?step=cv");
  if (tab === "video") redirect("/player/home?step=video");
  const { detail, accountId, failure } = await ownPlayerPage();
  if (detail) {
    const view = await ownClubCardView(detail, accountId);
    // Issue #297: the permanent player ID on the Me header, once the Shortlist is on.
    const playerId = await playerIdFor(await db(), detail.player.id);
    return (
      <div className="player-me">
        {view && <PlayerClubCard audience="player" card={view.card} contactHref={view.contactHref} download={view.download} shareUrl={view.shareUrl} avatarSeed={accountId} />}
        <PlayerDetail detail={detail} now={Date.now()} audience="player" avatarSeed={accountId} identity={!view} playerId={playerId} />
        {MEMBERSHIP_LINK}
        {SETTINGS_LINK}
      </div>
    );
  }
  return (
    <div className="admin-grid">
      <h1 className="sr-only">My profile</h1>
      {failure ? <Alert tone="error">{failure}</Alert> : (
        <Card>
          <h2 className="section-title">Your profile is being set up</h2>
          <p>If you need anything in the meantime, contact the FUTXPERFORM team using the details in your Welcome guide.</p>
        </Card>
      )}
      {MEMBERSHIP_LINK}
      {SETTINGS_LINK}
    </div>
  );
}

/** Issue #229: Settings (sign out, password, notifications) from Me, now that it is not a tab. */
const SETTINGS_LINK = <Item variant="outline" icon="settings" title="Settings"
  actions={<a className={buttonClass({ variant: "secondary", size: "small" })} href="/settings">Open</a>} />;

/** Issue #233: the Membership page (member card, documents, the Two Window upgrade) from Me. */
const MEMBERSHIP_LINK = <Item variant="outline" icon="membership" title="Membership"
  actions={<a className={buttonClass({ variant: "secondary", size: "small" })} href="/player/membership">Open</a>} />;
