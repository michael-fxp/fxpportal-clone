import { Card, ThemeSelector } from "@fxp/design-system";
import { SettingsPasswordForm } from "./settings-password-form";
import { SignOutCard } from "./sign-out-card";

/**
 * Issue #398: the partner's Settings (/partner/settings): the theme, Change password (the same form and API as staff Settings, `/api/auth/settings/change-password`,
 * which signs the partner's other sessions out) and Sign out. Nothing else: the staff Settings cards are not for partners.
 */
export function PartnerSettings() {
  return (
    <div className="admin-grid partner-settings">
      <h1 className="sr-only">Settings</h1>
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
      <SignOutCard />
    </div>
  );
}
