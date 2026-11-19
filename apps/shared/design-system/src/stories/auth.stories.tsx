import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { AuthCard, AuthForm, AuthFormLinks, AuthLayout, AuthSwitch, Button, Checkbox, FormField, Input, PasswordField, PublicLayout } from "@fxp/design-system";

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
