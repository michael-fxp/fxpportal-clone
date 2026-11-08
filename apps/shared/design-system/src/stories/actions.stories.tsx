import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Alert, Button, buttonClass, Card, CardHeader, CardNotices, Icon, IconButton, IconLink, JoinedButtonGroup } from "@fxp/design-system";

const meta = {
  title: "Actions/Button",
  component: Button,
  tags: ["autodocs"],
  args: { children: "Save changes", onClick: fn() },
  argTypes: {
    variant: { control: "select", options: ["primary", "secondary", "destructive", "clear"] },
    size: { control: "inline-radio", options: ["small", "medium", "large"] },
  },
} satisfies Meta<typeof Button>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Primary: Story = {
  args: { variant: "primary" },
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Save changes" }));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};

export const Secondary: Story = { args: { variant: "secondary", children: "Cancel" } };
export const Destructive: Story = { args: { variant: "destructive", children: "Delete player" } };
export const Clear: Story = { args: { variant: "clear", children: "Skip for now" } };
export const Variants: Story = {
  name: "All variants",
  render: () => (
    <div className="story-stack">
      {(["small", "medium", "large"] as const).map(size => (
        <div key={size} className="story-row">
          <Button size={size} variant="destructive">Delete project</Button>
          <Button size={size} variant="secondary">Stage for publish</Button>
          <Button size={size} icon="check">Publish now</Button>
          <Button size={size} variant="clear">Skip for now</Button>
        </div>
      ))}
    </div>
  ),
};

export const DisabledVariants: Story = {
  name: "Disabled and loading",
  render: () => (
    <div className="story-stack">
      {(["primary", "secondary", "destructive", "clear"] as const).map(variant => (
        <div key={variant} className="story-row">
          <Button variant={variant} disabled>Disabled</Button>
          <Button variant={variant} loading>Saving</Button>
        </div>
      ))}
    </div>
  ),
};

export const LinkAsButton: Story = {
  name: "Link that looks like a button",
  render: () => <a className={buttonClass({ variant: "secondary" })} href="#open">Open the guide</a>,
};

export const WithIcon: Story = {
  name: "With icon",
  render: args => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <Button {...args} icon="plus">Add payment</Button>
      <Button {...args} variant="secondary" icon="calendar">Propose schedule</Button>
      <Button {...args} size="small" variant="secondary" icon="check-circle">Verify</Button>
      <Button {...args} size="large" icon="plus">Add payment</Button>
    </div>
  ),
};

export const CardWithHeaderActions: Story = {
  name: "Card header with actions",
  render: () => (
    <Card>
      <CardHeader title="Payments">
        <Button icon="plus">Add payment</Button>
        <Button variant="secondary" icon="calendar">Propose schedule</Button>
      </CardHeader>
      <CardNotices><Alert tone="success">Payment verified.</Alert></CardNotices>
      <p>The summary follows the notice, with a margin between them.</p>
    </Card>
  ),
};

export const Small: Story = { args: { size: "small", children: "Small" } };
export const Large: Story = { args: { size: "large", children: "Large" } };
export const Disabled: Story = { args: { disabled: true, children: "Unavailable" } };
export const Loading: Story = {
  args: { loading: true, children: "Saving" },
  parameters: { docs: { description: { story: "While `loading` is set the button shows Loading…, hides its icon and ignores clicks." } } },
};

export const IconButtons: Story = {
  name: "Icon buttons and links",
  render: () => (
    <div className="story-row">
      <IconButton aria-label="Close" onClick={() => undefined}><Icon name="close" /></IconButton>
      <IconButton aria-label="Disabled icon button" disabled><Icon name="close" /></IconButton>
      <IconLink href="https://www.futxperform.com/" aria-label="Open the website"><Icon name="external-link" /></IconLink>
    </div>
  ),
};

export const States: Story = {
  name: "Hover, focus and pressed",
  render: () => (
    <div className="story-row">
      <Button className="is-hover">Hover</Button>
      <Button className="is-pressed">Pressed</Button>
      <Button variant="secondary" className="is-hover">Secondary hover</Button>
      <Button variant="destructive" className="is-hover">Destructive hover</Button>
      <Button variant="clear" className="is-hover">Clear hover</Button>
    </div>
  ),
};

export const Joined: Story = {
  name: "JoinedButtonGroup",
  render: args => <JoinedButtonGroup label="Export" items={[{ label: "PDF", onClick: args.onClick }, { label: "CSV" }, { label: "Excel", disabled: true }]} />,
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "PDF" }));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(canvas.getByRole("button", { name: "Excel" })).toBeDisabled();
  },
};

export const JoinedWithIcons: Story = {
  name: "JoinedButtonGroup with icons",
  render: () => (
    <div className="story-stack">
      <JoinedButtonGroup label="Icon before the text" items={[{ label: "Copy", iconBefore: "copy" }, { label: "Upload", iconBefore: "upload" }, { label: "Download", iconBefore: "download" }]} />
      <JoinedButtonGroup label="Icon after the text" items={[{ label: "Copy", iconAfter: "copy" }, { label: "Upload", iconAfter: "upload" }, { label: "Download", iconAfter: "download" }]} />
      <JoinedButtonGroup label="Icons on both sides" items={[{ label: "Report", iconBefore: "file-pdf", iconAfter: "download" }, { label: "Table", iconBefore: "table", iconAfter: "download" }, { label: "Archive", iconBefore: "file-archive", iconAfter: "download", disabled: true }]} />
    </div>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("button", { name: "Copy" })).toHaveLength(2);
    await expect(canvas.getByRole("button", { name: "Report" })).toBeEnabled();
  },
};
