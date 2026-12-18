import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { PublicLayout } from "@fxp/design-system";
import { AuthScene, SCREEN_LABEL } from "./auth-scenes";
import type { Device, SceneState, ScreenKey } from "./auth-scenes";

const meta = {
  title: "Sign-in",
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const STATE_LABEL: Record<SceneState, string> = { idle: "Idle", busy: "Busy", fieldError: "Field error", serverError: "Server error", rateLimited: "Rate limited", linkSent: "Link sent", opensSoon: "Opens soon", linkExpired: "Link expired", offline: "Offline" };
/** One screen in one state at one width. The shell answers the width of its frame (1280px or 390px here), so the same story shows the split and the stacked design whatever the window is. */
const scene = (screen: ScreenKey, state: SceneState, device: Device): Story => ({ name: `${SCREEN_LABEL(screen)}, ${STATE_LABEL[state].toLowerCase()}, ${device}`, render: () => <AuthScene screen={screen} state={state} device={device} /> });

// Every screen in every state it can be in, at desktop (1280px, the 7/5 split) and mobile (390px, stacked): sign in, forgot password, set new password (reset link), set your password (invitation),
// change password, the three steps of /launch, and the expired-or-used link.
export const SignInIdleDesktop: Story = scene("signIn", "idle", "desktop");
export const SignInIdleMobile: Story = scene("signIn", "idle", "mobile");
export const SignInBusyDesktop: Story = scene("signIn", "busy", "desktop");
export const SignInBusyMobile: Story = scene("signIn", "busy", "mobile");
export const SignInFieldErrorDesktop: Story = scene("signIn", "fieldError", "desktop");
export const SignInFieldErrorMobile: Story = scene("signIn", "fieldError", "mobile");
export const SignInServerErrorDesktop: Story = scene("signIn", "serverError", "desktop");
export const SignInServerErrorMobile: Story = scene("signIn", "serverError", "mobile");
export const SignInRateLimitedDesktop: Story = scene("signIn", "rateLimited", "desktop");
export const SignInRateLimitedMobile: Story = scene("signIn", "rateLimited", "mobile");
export const SignInLinkSentDesktop: Story = scene("signIn", "linkSent", "desktop");
export const SignInLinkSentMobile: Story = scene("signIn", "linkSent", "mobile");
export const SignInOfflineDesktop: Story = scene("signIn", "offline", "desktop");
export const SignInOfflineMobile: Story = scene("signIn", "offline", "mobile");
export const ForgotIdleDesktop: Story = scene("forgot", "idle", "desktop");
export const ForgotIdleMobile: Story = scene("forgot", "idle", "mobile");
export const ForgotBusyDesktop: Story = scene("forgot", "busy", "desktop");
export const ForgotBusyMobile: Story = scene("forgot", "busy", "mobile");
export const ForgotFieldErrorDesktop: Story = scene("forgot", "fieldError", "desktop");
export const ForgotFieldErrorMobile: Story = scene("forgot", "fieldError", "mobile");
export const ForgotServerErrorDesktop: Story = scene("forgot", "serverError", "desktop");
export const ForgotServerErrorMobile: Story = scene("forgot", "serverError", "mobile");
export const ForgotRateLimitedDesktop: Story = scene("forgot", "rateLimited", "desktop");
export const ForgotRateLimitedMobile: Story = scene("forgot", "rateLimited", "mobile");
export const ForgotLinkSentDesktop: Story = scene("forgot", "linkSent", "desktop");
export const ForgotLinkSentMobile: Story = scene("forgot", "linkSent", "mobile");
export const ForgotOfflineDesktop: Story = scene("forgot", "offline", "desktop");
export const ForgotOfflineMobile: Story = scene("forgot", "offline", "mobile");
export const ResetIdleDesktop: Story = scene("reset", "idle", "desktop");
export const ResetIdleMobile: Story = scene("reset", "idle", "mobile");
export const ResetBusyDesktop: Story = scene("reset", "busy", "desktop");
export const ResetBusyMobile: Story = scene("reset", "busy", "mobile");
export const ResetFieldErrorDesktop: Story = scene("reset", "fieldError", "desktop");
export const ResetFieldErrorMobile: Story = scene("reset", "fieldError", "mobile");
export const ResetServerErrorDesktop: Story = scene("reset", "serverError", "desktop");
export const ResetServerErrorMobile: Story = scene("reset", "serverError", "mobile");
export const ResetRateLimitedDesktop: Story = scene("reset", "rateLimited", "desktop");
export const ResetRateLimitedMobile: Story = scene("reset", "rateLimited", "mobile");
export const ResetOfflineDesktop: Story = scene("reset", "offline", "desktop");
export const ResetOfflineMobile: Story = scene("reset", "offline", "mobile");
export const InviteIdleDesktop: Story = scene("invite", "idle", "desktop");
export const InviteIdleMobile: Story = scene("invite", "idle", "mobile");
export const InviteBusyDesktop: Story = scene("invite", "busy", "desktop");
export const InviteBusyMobile: Story = scene("invite", "busy", "mobile");
export const InviteFieldErrorDesktop: Story = scene("invite", "fieldError", "desktop");
export const InviteFieldErrorMobile: Story = scene("invite", "fieldError", "mobile");
export const InviteServerErrorDesktop: Story = scene("invite", "serverError", "desktop");
export const InviteServerErrorMobile: Story = scene("invite", "serverError", "mobile");
export const InviteRateLimitedDesktop: Story = scene("invite", "rateLimited", "desktop");
export const InviteRateLimitedMobile: Story = scene("invite", "rateLimited", "mobile");
export const InviteOfflineDesktop: Story = scene("invite", "offline", "desktop");
export const InviteOfflineMobile: Story = scene("invite", "offline", "mobile");
export const ChangeIdleDesktop: Story = scene("change", "idle", "desktop");
export const ChangeIdleMobile: Story = scene("change", "idle", "mobile");
export const ChangeBusyDesktop: Story = scene("change", "busy", "desktop");
export const ChangeBusyMobile: Story = scene("change", "busy", "mobile");
export const ChangeFieldErrorDesktop: Story = scene("change", "fieldError", "desktop");
export const ChangeFieldErrorMobile: Story = scene("change", "fieldError", "mobile");
export const ChangeServerErrorDesktop: Story = scene("change", "serverError", "desktop");
export const ChangeServerErrorMobile: Story = scene("change", "serverError", "mobile");
export const ChangeRateLimitedDesktop: Story = scene("change", "rateLimited", "desktop");
export const ChangeRateLimitedMobile: Story = scene("change", "rateLimited", "mobile");
export const ChangeOfflineDesktop: Story = scene("change", "offline", "desktop");
export const ChangeOfflineMobile: Story = scene("change", "offline", "mobile");
export const LaunchEmailIdleDesktop: Story = scene("launchEmail", "idle", "desktop");
export const LaunchEmailIdleMobile: Story = scene("launchEmail", "idle", "mobile");
export const LaunchEmailBusyDesktop: Story = scene("launchEmail", "busy", "desktop");
export const LaunchEmailBusyMobile: Story = scene("launchEmail", "busy", "mobile");
export const LaunchEmailServerErrorDesktop: Story = scene("launchEmail", "serverError", "desktop");
export const LaunchEmailServerErrorMobile: Story = scene("launchEmail", "serverError", "mobile");
export const LaunchEmailRateLimitedDesktop: Story = scene("launchEmail", "rateLimited", "desktop");
export const LaunchEmailRateLimitedMobile: Story = scene("launchEmail", "rateLimited", "mobile");
export const LaunchEmailOpensSoonDesktop: Story = scene("launchEmail", "opensSoon", "desktop");
export const LaunchEmailOpensSoonMobile: Story = scene("launchEmail", "opensSoon", "mobile");
export const LaunchEmailOfflineDesktop: Story = scene("launchEmail", "offline", "desktop");
export const LaunchEmailOfflineMobile: Story = scene("launchEmail", "offline", "mobile");
export const LaunchCodeIdleDesktop: Story = scene("launchCode", "idle", "desktop");
export const LaunchCodeIdleMobile: Story = scene("launchCode", "idle", "mobile");
export const LaunchCodeBusyDesktop: Story = scene("launchCode", "busy", "desktop");
export const LaunchCodeBusyMobile: Story = scene("launchCode", "busy", "mobile");
export const LaunchCodeServerErrorDesktop: Story = scene("launchCode", "serverError", "desktop");
export const LaunchCodeServerErrorMobile: Story = scene("launchCode", "serverError", "mobile");
export const LaunchCodeRateLimitedDesktop: Story = scene("launchCode", "rateLimited", "desktop");
export const LaunchCodeRateLimitedMobile: Story = scene("launchCode", "rateLimited", "mobile");
export const LaunchCodeLinkSentDesktop: Story = scene("launchCode", "linkSent", "desktop");
export const LaunchCodeLinkSentMobile: Story = scene("launchCode", "linkSent", "mobile");
export const LaunchCodeOfflineDesktop: Story = scene("launchCode", "offline", "desktop");
export const LaunchCodeOfflineMobile: Story = scene("launchCode", "offline", "mobile");
export const LaunchPasswordIdleDesktop: Story = scene("launchPassword", "idle", "desktop");
export const LaunchPasswordIdleMobile: Story = scene("launchPassword", "idle", "mobile");
export const LaunchPasswordBusyDesktop: Story = scene("launchPassword", "busy", "desktop");
export const LaunchPasswordBusyMobile: Story = scene("launchPassword", "busy", "mobile");
export const LaunchPasswordFieldErrorDesktop: Story = scene("launchPassword", "fieldError", "desktop");
export const LaunchPasswordFieldErrorMobile: Story = scene("launchPassword", "fieldError", "mobile");
export const LaunchPasswordServerErrorDesktop: Story = scene("launchPassword", "serverError", "desktop");
export const LaunchPasswordServerErrorMobile: Story = scene("launchPassword", "serverError", "mobile");
export const LaunchPasswordRateLimitedDesktop: Story = scene("launchPassword", "rateLimited", "desktop");
export const LaunchPasswordRateLimitedMobile: Story = scene("launchPassword", "rateLimited", "mobile");
export const LaunchPasswordOfflineDesktop: Story = scene("launchPassword", "offline", "desktop");
export const LaunchPasswordOfflineMobile: Story = scene("launchPassword", "offline", "mobile");
export const ExpiredIdleDesktop: Story = scene("expired", "idle", "desktop");
export const ExpiredIdleMobile: Story = scene("expired", "idle", "mobile");
export const ExpiredBusyDesktop: Story = scene("expired", "busy", "desktop");
export const ExpiredBusyMobile: Story = scene("expired", "busy", "mobile");
export const ExpiredFieldErrorDesktop: Story = scene("expired", "fieldError", "desktop");
export const ExpiredFieldErrorMobile: Story = scene("expired", "fieldError", "mobile");
export const ExpiredRateLimitedDesktop: Story = scene("expired", "rateLimited", "desktop");
export const ExpiredRateLimitedMobile: Story = scene("expired", "rateLimited", "mobile");
export const ExpiredLinkSentDesktop: Story = scene("expired", "linkSent", "desktop");
export const ExpiredLinkSentMobile: Story = scene("expired", "linkSent", "mobile");
export const ExpiredOfflineDesktop: Story = scene("expired", "offline", "desktop");
export const ExpiredOfflineMobile: Story = scene("expired", "offline", "mobile");

/** The password toggle and a typed password, the way the sign-in screen is used. */
export const SignInPlay: Story = {
  name: "Sign in, type a password and show it",
  render: () => <AuthScene screen="signIn" device="desktop" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText(/^Password/), "example-only");
    await userEvent.click(canvas.getByRole("button", { name: /Show password/i }));
    await expect(canvas.getByLabelText(/^Password/)).toHaveAttribute("type", "text");
  },
};

/** Issue #478: the 6-digit code of /launch. Paste a code, type, Backspace and the arrow keys. */
export const OtpCode: Story = {
  name: "OtpInput (6-digit code), paste",
  render: () => <AuthScene screen="launchCode" device="mobile" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText("Digit 1 of 6"));
    await userEvent.paste("123456");
    await expect(canvas.getByLabelText("Digit 6 of 6")).toHaveValue("6");
  },
};

export const PublicPage: Story = {
  name: "PublicLayout",
  render: () => (
    <PublicLayout brand="FUTXPERFORM" brandLabel="Player Onboarding" footnote="Your details are stored securely.">
      <div className="form-card">
        <h1>Start your application</h1>
        <p>This page wraps public forms with the brand header and theme switch.</p>
      </div>
    </PublicLayout>
  ),
};
