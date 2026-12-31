import { redirect } from "next/navigation";
import { Alert, Card, Item, buttonClass } from "@fxp/design-system";
import { PlayerClubCard } from "@/components/player-club-card";
import { PlayerDetail } from "@/components/player-detail";
import { ownPlayerPage } from "@/server/own-player-page";
import { ownClubCardView } from "@/server/player-card-runtime";
import { playerIdFor } from "@/server/shortlist";
import { db } from "@/server/db";
import { LiveSelfService } from "@/components/live-self-service";
import { NO_SELF_SERVICE } from "@/lib/live-self-service";
import { readSelfService } from "@/server/live-self-service";
import { ownPlayerSteps } from "@/server/own-player-page";
import { playerIsLive } from "@/server/player-stage";
import { pageHeld } from "@/server/app-gate";
import { accountCompleted, readOnlyAccount } from "@/server/migrated-access";
import { readOnlyLine } from "@/lib/migrated-access";
import { PlayerPhotoRow } from "@/components/player-photo-row";
import { readPlayerPhoto } from "@/server/player-photo";
import { portalPlayer } from "@/server/portal-page";

export const dynamic = "force-dynamic";

/**
 * My profile (issue #143): the player's own Overview and Activity (owner, 18 Nov: no Intake tab or Next Action). Read only.
 * An old `?tab=cv`, `?tab=assets` or `?tab=video` goes to that step of the wizard.
 * Issue #229: this is the "Me" tab; Settings left the tab island and opens from the link at the bottom.
 * Issue #232: "How clubs see you" leads the page (the trading card, tiles, highlights, Contact via FXP, Download CV and Share card); the tabs and Settings follow.
 * Issue #384: Membership is the gold link in the card's header, not a row here; when the card cannot be built, the profile leads with the card's face instead.
 * Issue #906: the profile photo row sits above Settings, with or without a record.
 * Issue #490: a live player (`playerIsLive`, as Home) gets Request a CV update and Send new footage under the card; anyone else sees neither.
 */
export default async function PlayerProfile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === "cv" || tab === "assets") redirect("/player/home?step=cv");
  if (tab === "video") redirect("/player/home?step=video");
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const { detail, accountId, failure } = await ownPlayerPage();
  const photoRow = await profilePhotoRow();
  if (detail) {
    const view = await ownClubCardView(detail, accountId);
    // Issue #297: the permanent player ID on the Me header, once the Shortlist is on.
    const playerId = await playerIdFor(await db(), detail.player.id);
    const database = await db();
    // Issue #793: a completed player sees why Me is read only, live or not.
    const completed = !!accountId && await accountCompleted(database, accountId);
    const live = completed || (!!accountId && await playerIsLive(database, accountId, await ownPlayerSteps()));
    const actions = live && accountId ? await readSelfService(database, accountId, detail.player.id, !!detail.player.videoUrl, live) : NO_SELF_SERVICE;
    return (
      <div className="player-me">
        {view && <PlayerClubCard audience="player" card={view.card} contactHref={view.contactHref} download={view.download} shareUrl={view.shareUrl} />}
        <LiveSelfService actions={actions} files={completed ? { cv: !!(detail.cv?.hasFile || detail.player.cvUrl), video: !!(detail.journey?.video || detail.player.videoUrl) } : undefined} />
        <PlayerDetail detail={detail} now={Date.now()} audience="player" identity={!view} playerId={playerId} />
        {photoRow}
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
      {photoRow}
      {SETTINGS_LINK}
    </div>
  );
}

/** Issue #906: the player's own photo with Add, Change and Remove; a read-only (Paused or Completed) player sees it with the reason it cannot change. */
async function profilePhotoRow() {
  const player = await portalPlayer();
  if (!player) return null;
  const database = await db(), [photo, readOnly] = await Promise.all([readPlayerPhoto(database, player.id), readOnlyAccount(database, player.id)]);
  return <PlayerPhotoRow key={player.id} name={player.name} photo={photo} locked={readOnly ? readOnlyLine(readOnly) : undefined} />;
}

/** Issue #229: Settings (sign out, password, notifications) from Me, now that it is not a tab. */
const SETTINGS_LINK = <Item variant="outline" icon="settings" title="Settings"
  actions={<a className={buttonClass({ variant: "secondary", size: "small" })} href="/settings">Open</a>} />;
