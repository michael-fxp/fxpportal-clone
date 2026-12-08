import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Alert, AuthCard, AuthForm, AuthFormLinks, AuthLayout, AuthSwitch, Button, Checkbox, FormField, Input, OtpInput, PasswordField, PublicLayout } from "@fxp/design-system";

const meta = {
  title: "Sign-in",
  tags: ["autodocs"],
  parameters: { layout: "fullscreen" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const SignInPage: Story = {
  name: "AuthLayout and AuthCard",
  render: () => (
    <AuthLayout
      brand="FUTXPERFORM"
      brandLabel="Player portal"
      eyebrow="Staff access"
      title="Manage players and approvals"
      description="Sign in to review onboarding submissions."
      features={[{ title: "Approvals", description: "Review each submission before it reaches the club." }, { title: "Audit trail", description: "Every decision keeps its reason." }]}
      footnote="Need access? Ask an administrator."
    >
      <AuthCard eyebrow="Welcome back" title="Sign in" description="Use your staff email and password." logo>
        <AuthForm onSubmit={event => event.preventDefault()}>
          <FormField label="Email" required><Input name="email" type="email" autoComplete="email" /></FormField>
          <PasswordField label="Password" name="password" />
          <AuthFormLinks><Checkbox name="remember" label="Keep me signed in" /><a href="#forgot">Forgot password?</a></AuthFormLinks>
          <Button type="submit">Sign in</Button>
        </AuthForm>
        <AuthSwitch>Need access? <a href="#request">Ask an administrator</a></AuthSwitch>
      </AuthCard>
    </AuthLayout>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByLabelText(/Password/), "example-only");
    await userEvent.click(canvas.getByRole("button", { name: /Show password|show/i }));
    await expect(canvas.getByLabelText(/Password/)).toHaveAttribute("type", "text");
  },
};

/** Issue #310: the portal's shared sign-in screens in the player theme, for every visitor: dark only, no light/dark switch, the photo panel kept (the portal passes its photo; Storybook has no copy of it). With the error and success alerts. */
function PlayerSignIn() {
  return (
    <AuthLayout brand="FUTXPERFORM Portal" brandLabel="Sign in" brandHref="#login" title="Welcome back" description="Your pathway starts here." playerTheme>
      <AuthCard hideTitle title="Sign in">
        <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
          <FormField label="Email address"><Input name="email" type="email" autoComplete="username" /></FormField>
          <PasswordField name="password" />
          <Alert tone="error" title="Couldn’t sign you in">Check your email and password and try again.</Alert>
          <Button>Sign in</Button>
          <AuthFormLinks><a href="#forgot">Forgot password?</a><Button type="button" variant="clear">Send me a new link</Button></AuthFormLinks>
        </AuthForm>
        <Alert tone="success" title="Password saved">You can now sign in with your new password.</Alert>
      </AuthCard>
      <p className="auth-legal"><a href="#privacy">Privacy Policy</a></p>
    </AuthLayout>
  );
}

export const PlayerSignInPage: Story = { name: "AuthLayout (player theme)", render: () => <PlayerSignIn /> };
export const PlayerSignInPhone: Story = { name: "AuthLayout (player theme) at 390px", parameters: { viewport: { defaultViewport: "mobile2" } }, render: () => <PlayerSignIn /> };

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

/** Issue #478: the 6-digit code of /launch. Paste a code, type, Backspace and the arrow keys. */
function CodeEntry() {
  const [code, setCode] = useState("");
  return (
    <AuthLayout brand="FUTXPERFORM Portal" brandLabel="Activate your account" title="Activate your account" playerTheme>
      <AuthCard title="Enter your code" description="If your email is on our list, we sent a 6-digit code.">
        <AuthForm aria-labelledby="auth-title" onSubmit={event => event.preventDefault()}>
          <OtpInput label="6-digit code" value={code} onChange={setCode} />
          <Button disabled={code.length < 6}>Verify</Button>
        </AuthForm>
      </AuthCard>
    </AuthLayout>
  );
}
export const OtpCode: Story = {
  name: "OtpInput (6-digit code)",
  render: () => <CodeEntry />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByLabelText("Digit 1 of 6"));
    await userEvent.paste("123456");
    await expect(canvas.getByLabelText("Digit 6 of 6")).toHaveValue("6");
  },
};
export const OtpCodePhone: Story = { name: "OtpInput at 375px", parameters: { viewport: { defaultViewport: "mobile1" } }, render: () => <CodeEntry /> };
