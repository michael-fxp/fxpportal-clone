import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Checkbox, Field, FormField, FormSection, Input, PhoneField, TextareaField, UploadDropzone } from "@fxp/design-system";

const meta = {
  title: "Forms/Fields",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const StackedField: Story = {
  name: "Field (stacked, inline, plain)",
  render: () => (
    <div className="story-grid">
      <Field label="Stacked" variant="stacked" placeholder="Stacked field" />
      <Field label="Inline" variant="inline" placeholder="Inline field" />
      <Field label="Plain" variant="plain" placeholder="Plain field" />
    </div>
  ),
};

export const FieldStates: Story = {
  name: "Field states",
  render: () => (
    <div className="story-grid">
      <Field label="Default" placeholder="Default" />
      <Field label="Hover" placeholder="Hover" state="hover" />
      <Field label="Focus" placeholder="Focus" state="focus" />
      <Field label="Disabled" placeholder="Disabled" disabled />
      <Field label="Invalid" placeholder="Invalid" invalid defaultValue="not an email" />
    </div>
  ),
};

export const WizardFormFields: Story = {
  name: "FormField with help and error",
  render: () => (
    <FormSection title="Contact details" description="These details are shared with your club only.">
      <FormField label="Email address" required help="Use the email you sign in with.">
        <Input name="email" type="email" autoComplete="email" />
      </FormField>
      <FormField label="Nickname" error="Use at least 3 characters.">
        <Input name="nickname" defaultValue="Jo" />
      </FormField>
      <FormField label="Disabled" help="Locked after review.">
        <Input name="locked" defaultValue="Locked value" disabled />
      </FormField>
    </FormSection>
  ),
};

export const Textarea: Story = {
  name: "Textarea with counter",
  render: () => <TextareaField aria-label="Bio" maxLength={200} defaultValue="Left-footed midfielder with five seasons in the academy." />,
};

function TypeDemo() {
  const [value, setValue] = useState("");
  return (
    <FormField label="Club name" help={value ? `You typed ${value.length} characters.` : "Type to see the count update."}>
      <Input name="club" value={value} onChange={event => setValue(event.target.value)} aria-describedby={undefined} />
    </FormField>
  );
}
export const Typing: Story = {
  name: "Typing updates help text",
  render: () => <TypeDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("textbox", { name: /Club name/ }), "Hackney");
    await expect(canvas.getByText("You typed 7 characters.")).toBeInTheDocument();
  },
};

export const Checkboxes: Story = {
  name: "Checkbox",
  render: () => (
    <div className="story-stack">
      <Checkbox name="confirm" label="Details confirmed" description="You have checked that your information is accurate." />
      <Checkbox name="confirm-checked" label="Permission to share references" description="Your references have agreed to be contacted." defaultChecked />
      <Checkbox name="confirm-disabled" label="Unavailable option" disabled />
      <Checkbox name="confirm-compact" label="Compact" compact />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const box = canvas.getByRole("checkbox", { name: /Details confirmed/ });
    await userEvent.click(box);
    await expect(box).toBeChecked();
  },
};

export const Phone: Story = {
  name: "Phone number",
  render: () => <PhoneField name="whatsapp" label="WhatsApp number" defaultCountry="ph" />,
};

export const Upload: Story = {
  name: "Upload dropzone",
  render: () => (
    <UploadDropzone label="Profile image" help="One image, up to 10 MB." onChange={() => undefined} />
  ),
};
