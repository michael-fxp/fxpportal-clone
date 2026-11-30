import { AboutCard } from "@/components/about-card";
import { SignInSessions } from "@/components/sign-in-sessions";
import { Card, ThemeSelector } from "@fxp/design-system";
import { GuardianCard } from "@/components/guardian-card";
import { SettingsPasswordForm } from "@/components/settings-password-form";
import { APP_VERSION } from "@/lib/version";
import { session } from "@/server/auth";
import { db } from "@/server/db";
import { appEnvironment } from "@/server/environment";
import { ghlConfig } from "@/server/ghl";
import { guardianCardState } from "@/server/guardian";
import { refusePasswordInUrl } from "@/server/password-url";
import { PaymentSettingsCard } from "@/components/payment-settings-card";
import { NotificationSettingsCard } from "@/components/notification-settings-card";
import { canUseNotifications, readNotificationSound } from "@/server/notifications";
import { readPaymentSettings } from "@/server/payment-flow";
import { SignOutCard } from "@/components/sign-out-card";
import { usesPlayerShell } from "@/lib/player-wizard";
import { PrivacySettingsCard } from "@/components/privacy-settings-card";
import { openDeletionRequest } from "@/server/privacy";
import { can } from "@/lib/permissions";
import { canWithSettings } from "@/server/permissions";
import { WelcomePackCard } from "@/components/welcome-pack-card";
import { listPackVersions } from "@/server/welcome-pack";
import { GhlSyncCard } from "@/components/ghl-sync-card";
import { readGhlSync, showsGhlSync } from "@/server/ghl-sync";

export default async function Settings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await refusePasswordInUrl("/settings", searchParams);
  const environment = await appEnvironment();
  // Plan 0073: only a player's Settings reads GHL, for the guardian card. Other roles make no new read and see the same page.
  const user = (await session())?.user;
  const guardian = user && can(user, "player.self") ? await guardianCardState(await db(), user, ghlConfig) : null;
  // Plan 0108: the payment settings are for funds reviewers only (the API checks again).
  const payment = user && await canWithSettings(await db(), user, "funds.review") ? await readPaymentSettings(await db()) : null;
  // Issue #344: the tolerance and auto convert are editable by the funds approver only (the API checks again).
  const approver = !!payment && !!user && await canWithSettings(await db(), user, "funds.approve");
  // Issue #139: the "Play a sound" setting, for accounts with notifications only, read from D1 here.
  const sound = user && canUseNotifications(user) ? await readNotificationSound(await db(), user.id) : null;
  // Issue #279: the player's "Your data" card (download, deletion request) and whether a deletion request is already open.
  // Issue #307: the Welcome Pack versions, for admins only (the API checks again).
  const packs = user && user.status === "active" && can(user, "welcomePack.manage") ? await listPackVersions(await db()) : null;
  // Issue #329: the GHL sync switch, for admins on staging only (the API checks again). A failed read shows it as off.
  const ghlSync = showsGhlSync(user, environment) ? (await readGhlSync(await db(), Date.now())).state : null;
  const privacy = user && can(user, "player.self") ? { requestedAt: (await openDeletionRequest(await db(), user.id))?.requested_at ?? null } : null;
  return (
    <div className="admin-grid">
      <h1 className="sr-only">Settings</h1>
      {guardian && <GuardianCard state={guardian} />}
      <Card>
        <h2>Appearance</h2>
        <p className="muted">Choose Light, Dark, or follow your system theme.</p>
        <div className="settings-theme-selector"><ThemeSelector /></div>
      </Card>
      <Card className="settings-password-card">
        <h2 id="change-password-title">Change password</h2>
        <p className="muted">Choose a password of 8–256 characters. Other sessions will be signed out.</p>
        <SettingsPasswordForm />
      </Card>
      {sound !== null && <NotificationSettingsCard initialSound={sound} />}
      {payment && <PaymentSettingsCard initial={payment} approver={approver} />}
      {packs && <WelcomePackCard initial={packs} />}
      {ghlSync && <GhlSyncCard initial={ghlSync} />}
      {privacy && <PrivacySettingsCard requestedAt={privacy.requestedAt} />}
      <SignInSessions />
      {/* Issue #171: the player frame has no account menu, so its Sign out is here. Staff sign out from their own shell. */}
      {user && usesPlayerShell(user.role) && <SignOutCard />}
      <AboutCard version={APP_VERSION} environment={environment} />
    </div>
  );
}
