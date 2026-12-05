import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Alert, Button, Checkbox, CheckboxGroup, EmailLookupField, Field, FormField, FormSection, Input, PhoneField, TextareaField, UploadDropzone } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";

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

export const TextareaSingleBox: Story = {
  name: "Textarea, single box",
  render: () => (
    <div style={{ display: "grid", gap: 20, maxWidth: 480 }}>
      <FormField label="Additional notes" wide><TextareaField bare rows={3} maxLength={1000} placeholder="Anything the team should know." /></FormField>
      <FormField label="Letter opening" required wide labelAside="0/1200"><TextareaField bare counter={false} rows={3} maxLength={1200} placeholder="Right-aligned counter in the label row." /></FormField>
      <FormField label="Filled to the limit" wide><TextareaField bare rows={3} maxLength={40} defaultValue="Receipt 4471 from the club office, paid." /></FormField>
      <FormField label="Invalid" error="Keep the note under 1000 characters." wide><TextareaField bare rows={3} maxLength={1000} invalid defaultValue="Too long" /></FormField>
      <FormField label="Disabled" wide><TextareaField bare rows={3} maxLength={1000} disabled defaultValue="Locked while saving" /></FormField>
      <TextareaField bare aria-label="Without a counter" rows={3} placeholder="No maxLength, no counter" />
    </div>
  ),
};

export const CheckboxGroupColumns: Story = {
  name: "CheckboxGroup (multi-column grids)",
  render: () => {
    function Demo() {
      const [regions, setRegions] = useState<string[]>(["scandinavia"]);
      const [struggles, setStruggles] = useState<string[]>([]);
      const toggle = (list: string[], value: string, checked: boolean) => checked ? [...list, value] : list.filter(item => item !== value);
      return (
        <div className="story-stack">
          <CheckboxGroup label="Target regions" required columns={4} value={regions} onChange={(value, checked) => setRegions(current => toggle(current, value, checked))}
            options={[{ value: "scandinavia", label: "Scandinavia" }, { value: "central", label: "Central Europe" }, { value: "eastern", label: "Eastern Europe" }, { value: "western", label: "Western Europe" }, { value: "uk", label: "UK and Ireland" }, { value: "na", label: "North America" }, { value: "asia", label: "Asia" }, { value: "oceania", label: "Oceania" }]} />
          <CheckboxGroup label="Struggles" columns={3} value={struggles} onChange={(value, checked) => setStruggles(current => toggle(current, value, checked))}
            options={[{ value: "minutes", label: "No men's minutes" }, { value: "video", label: "Weak or no video" }, { value: "network", label: "No network" }, { value: "passport", label: "Passport limits" }, { value: "level", label: "Unsure of level" }, { value: "past", label: "Bad past experience" }]} />
        </div>
      );
    }
    return <Demo />;
  },
};

export const CheckboxGroupCards: Story = {
  name: "CheckboxGroup (cards variant with aside and descriptions)",
  render: () => {
    function Demo() {
      const [selected, setSelected] = useState<string[]>(["declan"]);
      const toggle = (value: string, checked: boolean) => setSelected(current => checked ? [...current, value] : current.filter(item => item !== value));
      return (
        <CheckboxGroup label="Assigned closers" aside="One list per closer" variant="cards" columns={3} value={selected} onChange={toggle}
          help="Checking a closer on another list moves them on save."
          options={[
            { value: "declan", label: "Declan", description: "On this list" },
            { value: "kaz", label: "Kaz", description: selected.includes("kaz") ? "Moves from Kaz" : "On Kaz" },
            { value: "alex", label: "Alex", description: "No list" },
          ]} />
      );
    }
    return <Demo />;
  },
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

/** `prompt` names what is wanted. With `onReject` the field shows no message of its own: the form shows the reason, here under its button. */
function UploadPdfExample() {
  const [files, setFiles] = useState<File[]>([]), [reason, setReason] = useState("");
  return (
    <>
      <UploadDropzone label="Your CV (PDF)" accept="application/pdf" typeLabel="PDF file" prompt="Drag your PDF here, or choose a file" help="One PDF file, up to 10 MB." value={files} onChange={next => { setFiles(next); setReason(""); }} onReject={setReason} singleFileName />
      <Button type="button">Upload</Button>
      {reason && <Alert tone="error">{reason}</Alert>}
    </>
  );
}

export const UploadPdf: Story = {
  name: "Upload dropzone, PDF with the reason under the button",
  render: () => <UploadPdfExample />,
};

const lookupMatches: EmailMatch[] = [{ id: "c1", name: "Jane Doe", email: "jane.doe@example.com" }, { id: "c2", name: "", email: "jane.d@example.com" }];
function EmailLookupDemo() {
  const [email, setEmail] = useState(""), [picked, setPicked] = useState("");
  return (
    <FormField label="Player's email address" required help={picked ? `Chosen: ${picked}` : "Choose a match to fill the name."}>
      <EmailLookupField name="playerEmail" placeholder="player@example.com" value={email} onChange={setEmail}
        matches={email.includes("@") ? lookupMatches : []} fillHint="Fills first and last name" onSelectMatch={match => { setEmail(match.email); setPicked(match.email); }} />
    </FormField>
  );
}
export const EmailLookup: Story = {
  name: "EmailLookupField",
  render: () => <EmailLookupDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("combobox", { name: /Player's email address/ }), "jane");
    await userEvent.type(canvas.getByRole("combobox", { name: /Player's email address/ }), "@example.com");
    await expect(canvas.getByRole("listbox", { name: "Contacts found" })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("option", { name: /Jane Doe/ }));
    await expect(canvas.getByText("Chosen: jane.doe@example.com")).toBeInTheDocument();
  },
};

function NameLookupDemo() {
  const [name, setName] = useState(""), [picked, setPicked] = useState("");
  return (
    <FormField label="First name" required help={picked ? `Chosen: ${picked}` : "Type two letters, then choose a contact to fill the name and email."}>
      <EmailLookupField type="text" name="firstName" placeholder="Player's first name" value={name} onChange={setName}
        matches={name.trim().length >= 2 ? lookupMatches : []} fillHint="Fills first name, last name and email" onSelectMatch={match => { setName(match.name.split(" ")[0] ?? ""); setPicked(match.email); }} />
    </FormField>
  );
}
export const NameLookup: Story = {
  name: "EmailLookupField as a name field",
  render: () => <NameLookupDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("combobox", { name: /First name/ }), "ja");
    await expect(canvas.getByRole("listbox", { name: "Contacts found" })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("option", { name: /Jane Doe/ }));
    await expect(canvas.getByText("Chosen: jane.doe@example.com")).toBeInTheDocument();
  },
};
