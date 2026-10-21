import { SignInSessions } from "@/components/sign-in-sessions";
import { Card } from "@fxp/design-system";
import { SettingsPasswordForm } from "@/components/settings-password-form";

export default function Settings() {
  return (
    <div className="admin-grid">
      <div className="page-title"><h1>Settings</h1></div>
      <Card className="settings-password-card">
        <h2 id="change-password-title">Change password</h2>
        <p className="muted">Choose a password of 8–256 characters. Other sessions will be signed out.</p>
        <SettingsPasswordForm />
      </Card>
      <SignInSessions />
    </div>
  );
}
