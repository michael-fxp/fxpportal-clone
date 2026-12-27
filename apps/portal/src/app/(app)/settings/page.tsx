import { Suspense } from "react";
import { AboutCard } from "@/components/about-card";
import { PrivacySettingsCard } from "@/components/privacy-settings-card";
import { SettingsView } from "@/components/settings-view";
import { SignOutCard } from "@/components/sign-out-card";
import { can } from "@/lib/permissions";
import { usesPlayerShell } from "@/lib/player-wizard";
import { APP_VERSION } from "@/lib/version";
import { portalForPage } from "@/server/portal-page";
import { PLAYER_ONLY_SURFACES } from "@/lib/portal-context";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { readGhlSync, showsGhlSync } from "@/server/ghl-sync";
import { managesContactSyncCron, readContactSyncCron } from "@/server/contact-sync-cron";
import { managesCvAi, readCvAi } from "@/server/cv-ai-setting";
import { managesOpportunityVideo, readOpportunityVideo } from "@/server/opportunity-video";
import { canUseNotifications, readNotificationSound } from "@/server/notifications";
import { refusePasswordInUrl } from "@/server/password-url";
import { readR3Settings } from "@/lib/r3-settings";
import { readPaymentSettings } from "@/server/payment-flow";
import { canWithSettings } from "@/server/permissions";
import { openDeletionRequest } from "@/server/privacy";
import { listPackVersions } from "@/server/welcome-pack";
import { pageHeld } from "@/server/app-gate";
import { GUARDIAN_PLACEHOLDER, GuardianSection } from "@/components/settings-sections";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/settings", searchParams);
  // Issue #537 (PRD #535, decision 11): while a gate holds the pages the layout shows the gate, not this page, and Next.js still renders it into the payload: read nothing.
  if (await pageHeld()) return null;
  const environment = await appEnvironment();
  // Issue #605: for a guardian `user` is the child they act for (the guardian card is the child's), and `acting` is true: the password and the sign-in history below are the guardian's
  // own login, and what stays with the player (`PLAYER_ONLY_SURFACES`: the sound setting of the player's bell, "Your data" and the account deletion) is not shown.
  const portal = await portalForPage(), acting = portal.kind === "context" && portal.context.guardian;
  const user = portal.kind === "context" ? portal.context.player : portal.kind === "other" ? portal.user : undefined;
  // Plan 0073: only a player's Settings reads the GHL contact, for the guardian card. Issue #539 (PRD #535, AC 6): the card streams in its own Suspense (D1 copy first,
  // GHL live only with no copy); the page and every other card paint with the shell without waiting for it.
  const guardian = user && can(user, "player.self");
  // Plan 0108: the payment settings are for funds reviewers only (the API checks again).
  const payment = user && await canWithSettings(await db(), user, "funds.review") ? await readPaymentSettings(await db()) : null;
  // Issue #592: the R3 settings go to the same viewers as the payment settings.
  const rules = payment ? await readR3Settings(await db()) : null;
  // Issue #344: the tolerance and auto convert are editable by the funds approver only (the API checks again).
  const approver = !!payment && !!user && await canWithSettings(await db(), user, "funds.approve");
  // Issue #139: the "Play a sound" setting, for accounts with notifications only, read from D1 here.
  const sound = user && !acting && canUseNotifications(user) ? await readNotificationSound(await db(), user.id) : null;
  // Issue #279: the player's "Your data" card (download, deletion request) and whether a deletion request is already open.
  // Issue #307: the Welcome Pack versions, for admins only (the API checks again).
  const packs = user && user.status === "active" && can(user, "welcomePack.manage") ? await listPackVersions(await db()) : null;
  // Issue #329: the GHL sync switch, for admins on staging only (the API checks again). A failed read shows it as off.
  const ghlSync = showsGhlSync(user, environment) ? (await readGhlSync(await db(), Date.now())).state : null;
  // The scheduled contact sync switch, for admins on every environment (the API checks again).
  const contactSyncCron = managesContactSyncCron(user) ? await readContactSyncCron(await db()) : null;
  // Issue #817: the AI reading switch, for admins on every environment (the API checks again).
  const cvAi = managesCvAi(user) ? await readCvAi(await db()) : null;
  // Issue #825: the video on the Opportunities page, for admins on every environment (the API checks again).
  const opportunityVideo = managesOpportunityVideo(user) ? await readOpportunityVideo(await db()) : null;
  const privacy = user && !acting && can(user, "player.self") ? { requestedAt: (await openDeletionRequest(await db(), user.id))?.requested_at ?? null } : null;
  return (
    <div className="settings-page">
      <SettingsView
        sound={sound}
        payment={payment}
        rules={rules}
        approver={approver}
        packs={packs}
        ghlSync={ghlSync}
        contactSyncCron={contactSyncCron}
        cvAi={cvAi}
        opportunityVideo={opportunityVideo}
        guardian={guardian ? <Suspense fallback={GUARDIAN_PLACEHOLDER}><GuardianSection /></Suspense> : null}
        privacy={privacy ? <PrivacySettingsCard requestedAt={privacy.requestedAt} /> : null}
        note={acting && portal.kind === "context" ? `These settings are for your own guardian login. ${portal.context.player.name}'s password and sign-in history stay with them, and ${PLAYER_ONLY_SURFACES.privacy.label.toLowerCase()} are theirs to manage.` : undefined}
      />
      {/* Issue #171: the player frame has no account menu, so its Sign out is here. Staff sign out from their own shell. */}
      {user && usesPlayerShell(user.role) && <SignOutCard />}
      <AboutCard version={APP_VERSION} environment={environment} />
    </div>
  );
}
