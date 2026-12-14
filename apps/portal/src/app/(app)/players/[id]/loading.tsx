import { Skeleton } from "@fxp/design-system";

/**
 * Issue #538 (PRD #535, decisions 4 and 8): Player Detail's own Suspense placeholder, fitted to the page: the header card (avatar, name, meta line and actions), the Next
 * Action banner, the folder tabs, the open Profile & Status card and the closed section cards under it. The shell is already on screen; with no D1 copy of the player's
 * GHL contact, the live GHL read waits here, never before the shell.
 */
export default function PlayerDetailLoading() {
  return (
    <div className="player-detail player-detail-loading" aria-busy="true">
      <div className="player-detail-loading__header">
        <Skeleton variant="circle" size={64} />
        <div className="player-detail-loading__identity">
          <Skeleton variant="line" height={32} width="40%" label="Loading the player" />
          <Skeleton variant="line" height={20} width="60%" />
        </div>
      </div>
      <Skeleton height={88} />
      <Skeleton variant="line" height={44} width="70%" />
      <Skeleton height={360} />
      <Skeleton height={64} />
      <Skeleton height={64} />
      <Skeleton height={64} />
    </div>
  );
}
