import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Button, buttonClass, Card, ChecklistRow, ConfirmationPanel, ProgressSteps, ContextCard, DecisionHistory, Divider, DraftStatus, FormActions, FormSection, ReviewCard, ReviewSections, StatusPill, StepHeading, Wizard, WizardActions, WizardProgress, Field } from "@fxp/design-system";

const steps = [
  { title: "Account", description: "Create your login" },
  { title: "Player details", description: "Name and contact" },
  { title: "Football profile", description: "Position and history" },
  { title: "Review", description: "Check before you send" },
];

const meta = {
  title: "Onboarding",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function WizardDemo() {
  const [step, setStep] = useState(1);
  const [completed, setCompleted] = useState(0);
  const [draft, setDraft] = useState("");
  return (
    <Wizard
      steps={steps}
      step={step}
      completed={completed}
      onNavigate={index => setStep(index)}
      onBack={() => setStep(current => Math.max(0, current - 1))}
      onContinue={() => {
        setCompleted(current => Math.max(current, step));
        setStep(current => Math.min(steps.length - 1, current + 1));
      }}
      onSaveDraft={() => setDraft("Draft saved just now.")}
      draftStatus={draft}
    >
      <StepHeading title={steps[step].title} description={steps[step].description} badge={`Step ${step + 1} of ${steps.length}`} />
      <FormSection title="Basics" description="These fields match your registration.">
        <Field label="Full name" placeholder="As on your passport" />
      </FormSection>
    </Wizard>
  );
}
export const WizardFlow: Story = {
  name: "Wizard",
  render: () => <WizardDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Continue/ }));
    await expect(canvas.getByRole("heading", { name: "Football profile" })).toBeInTheDocument();
  },
};

export const Progress: Story = {
  name: "WizardProgress",
  render: () => <WizardProgress steps={steps.map(item => item.title)} step={2} completed={1} onNavigate={fn()} />,
};

export const ReviewAndHistory: Story = {
  name: "ReviewCard and decision history",
  render: () => (
    <div className="story-grid">
      <ReviewCard title="Player details" rows={[["Name", "Jordan Ellis"], ["Date of birth", "1 Jan 2006"], ["Club", undefined]]} onEdit={fn()} />
      <ReviewSections sections={[{ title: "Contact", rows: [{ label: "Email", value: "jordan@example.com" }, { label: "Phone", value: undefined }] }]} />
      <DecisionHistory items={[{ id: "h1", title: "Approved", meta: "Staff · 12 Oct", tone: "success" }, { id: "h2", title: "Changes requested", meta: "Staff · 10 Oct", reason: "Upload a clearer photo.", tone: "warning" }]} />
    </div>
  ),
};

/** Plan 0088: inside a card the sections and the history items have no box of their own; dotted lines separate them, and a `Divider` separates two different blocks. */
export const FlatReviewAndHistory: Story = {
  name: "ReviewSections and DecisionHistory, flat",
  render: () => (
    <Card>
      <h2 className="section-title">Application</h2>
      <ReviewSections variant="flat" sections={[
        { title: "Program and payment", rows: [{ label: "Program", value: "Single Window" }, { label: "Form completed by", value: "Player" }] },
        { title: "Payment details", rows: [{ label: "Payment plan", value: "Full" }, { label: "Total program price", value: "USD 1,200.00", figure: true }, { label: "Additional notes", value: undefined }] },
      ]} />
      <Divider />
      <DecisionHistory variant="flat" items={[{ id: "h1", title: "Approved", meta: "Staff · 12 Oct", tone: "success" }, { id: "h2", title: "Changes requested", meta: "Staff · 10 Oct", reason: "Upload a clearer photo.", tone: "warning" }, { id: "h3", title: "Rejected", meta: "Staff · 9 Oct", tone: "danger" }]} />
    </Card>
  ),
};

export const Context: Story = {
  name: "ContextCard, status and checklist",
  render: () => (
    <div className="story-stack">
      <ContextCard title="Welcome" welcome action={<StatusPill>Draft</StatusPill>}>Complete each step to send your application.</ContextCard>
      <ChecklistRow number={1} title="Upload a headshot" description="A clear face photo helps staff." status="Done" />
      <ChecklistRow number={2} title="Add a payment method" description="Choose how you will pay." status="Pending" action={<button type="button" className="text-action">Choose</button>} />
    </div>
  ),
};

export const Actions: Story = {
  name: "Actions, drafts and submit",
  render: () => (
    <div className="story-stack">
      <WizardActions showBack onBack={fn()} onSaveDraft={fn()} nextLabel="Continue" />
      <FormActions submitLabel="Submit application" onSaveDraft={fn()} />
      <FormActions align="start" divided submitLabel="Save registration" aside={<><DraftStatus>Draft saved at 10:42.</DraftStatus><Button type="button" variant="clear" size="small">Clear form</Button></>} />
    </div>
  ),
};

export const ConfirmationWithButton: Story = {
  name: "ConfirmationPanel with action button",
  render: () => (
    <ConfirmationPanel status="Pending Approval" title="Sent for review" description="The player's details are Pending Approval in Player Approvals." reference="FXP-C9BC2EE4">
      <h3 className="mini-heading">What happens next</h3>
      <p>The approver reviews the submission. You can enter another player now.</p>
      <Button type="button">Onboard another player</Button>
      <a className={buttonClass()} href="#back">Back to Closer Dashboard</a>
    </ConfirmationPanel>
  ),
};

export const Confirmation: Story = {
  name: "ConfirmationPanel",
  render: () => (
    <ConfirmationPanel title="Application received" description="Staff will review your details. You will get an email when there is an update." reference="FXP-2026-0412" action={<button type="button" className="text-action">Back to home</button>}>
      <p>Keep this reference for your records.</p>
    </ConfirmationPanel>
  ),
};

const flow = [
  { title: "Player details", description: "Contact and payment" },
  { title: "Payment link", description: "Sent to the player" },
  { title: "Receipt", description: "Player pays and uploads" },
  { title: "Approval", description: "Admin reviews" },
];

/** Read-only steps of a flow that spans several pages: complete, current, upcoming, and a step needing attention. */
export const ProgressStepsStates: Story = {
  render: () => (
    <div style={{ display: "grid", gap: 40 }}>
      <ProgressSteps steps={flow} current={0} label="Start" />
      <ProgressSteps steps={flow} current={2} label="In progress" />
      <ProgressSteps steps={flow.map((step, index) => index === 1 ? { ...step, description: "Link expired: resend" } : step)} current={1} error label="Needs attention" />
      <ProgressSteps steps={flow} current={4} label="Complete" />
      <ProgressSteps steps={flow} current={0} orientation="horizontal" label="Horizontal strip" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole("list", { name: "In progress" }).querySelector('[aria-current="step"]')).toHaveTextContent("Receipt");
    await expect(canvas.getByRole("list", { name: "Complete" }).querySelector('[aria-current="step"]')).toBeNull();
  },
};
