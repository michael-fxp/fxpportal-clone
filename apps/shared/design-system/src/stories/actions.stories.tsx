import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { Alert, Button, Card, CardHeader, CardNotices, Icon, IconButton, IconLink, JoinedButtonGroup } from "@fxp/design-system";

const meta = {
  title: "Actions/Button",
  component: Button,
  tags: ["autodocs"],
  args: { children: "Save changes", onClick: fn() },
  argTypes: {
    variant: { control: "select", options: ["primary", "secondary", "outline", "text", "danger"] },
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

export const Outline: Story = { args: { variant: "outline", children: "Cancel" } };
export const Secondary: Story = { args: { variant: "secondary", children: "Secondary" } };
export const TextButton: Story = { args: { variant: "text", children: "Skip for now" } };
export const Danger: Story = { args: { variant: "danger", children: "Delete player" } };
export const WithIcon: Story = {
  name: "With icon",
  render: args => (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <Button {...args}><Icon name="plus" size={16} /> Add payment</Button>
      <Button {...args} variant="outline"><Icon name="calendar" size={16} /> Propose schedule</Button>
      <Button {...args} size="small" variant="outline"><Icon name="check-circle" size={16} /> Verify</Button>
      <Button {...args} size="large"><Icon name="plus" size={20} /> Add payment</Button>
    </div>
  ),
};

export const CardWithHeaderActions: Story = {
  name: "Card header with actions",
  render: () => (
    <Card>
      <CardHeader title="Payments">
        <Button><Icon name="plus" size={16} /> Add payment</Button>
        <Button variant="outline"><Icon name="calendar" size={16} /> Propose schedule</Button>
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
  parameters: { docs: { description: { story: "While `loading` is set the button keeps its width, shows a spinner and ignores clicks." } } },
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
      <Button variant="outline" className="is-hover">Outline hover</Button>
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
