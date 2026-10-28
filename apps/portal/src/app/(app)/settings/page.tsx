import { AboutCard } from "@/components/about-card";
import { SignInSessions } from "@/components/sign-in-sessions";
import { Card, ThemeSelector } from "@fxp/design-system";
import { SettingsPasswordForm } from "@/components/settings-password-form";
import { APP_VERSION } from "@/lib/version";
import { appEnvironment } from "@/server/environment";

export default async function Settings() {
  const environment = await appEnvironment();
  return (
    <div className="admin-grid">
      <div className="page-title"><h1>Settings</h1></div>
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
      <SignInSessions />
      <AboutCard version={APP_VERSION} environment={environment} />
    </div>
  );
}
