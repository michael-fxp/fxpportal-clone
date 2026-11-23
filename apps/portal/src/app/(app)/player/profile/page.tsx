import { redirect } from "next/navigation";
import { Alert, Card } from "@fxp/design-system";
import { PlayerDetail } from "@/components/player-detail";
import { ownPlayerPage } from "@/server/own-player-page";

export const dynamic = "force-dynamic";

/**
 * My profile (issue #143): the player's own Overview and Activity (owner, 18 Nov: no Intake tab or Next Action). Read only.
 * An old `?tab=cv`, `?tab=assets` or `?tab=video` goes to that step of the wizard.
 */
export default async function PlayerProfile({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const { tab } = await searchParams;
  if (tab === "cv" || tab === "assets") redirect("/player/home?step=cv");
  if (tab === "video") redirect("/player/home?step=video");
  const { detail, accountId, failure } = await ownPlayerPage();
  if (detail) return <PlayerDetail detail={detail} now={Date.now()} audience="player" avatarSeed={accountId} />;
  return (
    <div className="admin-grid">
      <h1 className="sr-only">My profile</h1>
      {failure ? <Alert tone="error">{failure}</Alert> : (
        <Card>
          <h2 className="section-title">Your profile is being set up</h2>
          <p>If you need anything in the meantime, contact the FUTXPERFORM team using the details in your Welcome guide.</p>
        </Card>
      )}
    </div>
  );
}
