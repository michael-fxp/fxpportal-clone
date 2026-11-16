import type { Meta, StoryObj } from "@storybook/react-vite";
import { useState } from "react";
import { expect, fn, userEvent } from "storybook/test";
import { ButtonGroup, ButtonGroupItem, ButtonGroupText } from "@fxp/design-system";

const meta = {
  title: "Actions/ButtonGroup",
  component: ButtonGroup,
  tags: ["autodocs"],
  args: { label: "Document actions", size: "md", variant: "default", children: null, onClick: fn() },
  argTypes: {
    size: { control: "inline-radio", options: ["md", "sm"] },
    variant: { control: "inline-radio", options: ["default", "solid"] },
  },
} satisfies Meta<typeof ButtonGroup>;
export default meta;
type Story = StoryObj<typeof meta>;

function Zoom() {
  const [zoom, setZoom] = useState(100);
  return (
    <ButtonGroup label="Zoom" size="sm">
      <ButtonGroupItem icon="minus" aria-label="Zoom out" disabled={zoom <= 50} onClick={() => setZoom(zoom - 10)} />
      <ButtonGroupText aria-live="polite">{zoom}%</ButtonGroupText>
      <ButtonGroupItem icon="plus" aria-label="Zoom in" disabled={zoom >= 200} onClick={() => setZoom(zoom + 10)} />
    </ButtonGroup>
  );
}

/** The reference set: an outlined group with a menu, a small zoom cluster and a solid primary row. */
export const Overview: Story = {
  render: args => (
    <div className="story-stack" style={{ alignItems: "flex-start" }}>
      <ButtonGroup label="Document actions" size={args.size} variant={args.variant} menu={{ items: [{ label: "Rename", onSelect: () => {} }, { label: "Move", onSelect: () => {} }, { divider: true }, { label: "Delete", tone: "danger", onSelect: () => {} }] }}>
        <ButtonGroupItem icon="share" onClick={args.onClick}>Share</ButtonGroupItem>
        <ButtonGroupItem icon="copy">Duplicate</ButtonGroupItem>
        <ButtonGroupItem icon="archive">Archive</ButtonGroupItem>
      </ButtonGroup>
      <Zoom />
      <ButtonGroup label="Save" variant="solid">
        <ButtonGroupItem>Save</ButtonGroupItem>
        <ButtonGroupItem icon="eye">Preview</ButtonGroupItem>
      </ButtonGroup>
    </div>
  ),
  play: async ({ args, canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Share" }));
    await expect(args.onClick).toHaveBeenCalledTimes(1);
    await expect(canvas.getByRole("group", { name: "Zoom" })).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "Zoom in" }));
    await expect(canvas.getByText("110%")).toBeInTheDocument();
    await userEvent.click(canvas.getByRole("button", { name: "More actions" }));
    await expect(await canvas.findByRole("menuitem", { name: "Rename" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
  },
};

export const Sizes: Story = {
  render: () => (
    <div className="story-stack" style={{ alignItems: "flex-start" }}>
      {(["md", "sm"] as const).map(size => (
        <ButtonGroup key={size} label={`Size ${size}`} size={size}>
          <ButtonGroupItem icon="edit">Edit</ButtonGroupItem>
          <ButtonGroupItem icon="refresh">Sync</ButtonGroupItem>
          <ButtonGroupItem icon="download" aria-label="Download" />
        </ButtonGroup>
      ))}
    </div>
  ),
};

export const Solid: Story = {
  render: () => (
    <ButtonGroup label="Publish" variant="solid" menu={{ label: "More publish options", items: [{ label: "Schedule", onSelect: () => {} }] }}>
      <ButtonGroupItem icon="check">Save</ButtonGroupItem>
      <ButtonGroupItem icon="eye">Preview</ButtonGroupItem>
    </ButtonGroup>
  ),
};

export const DisabledAndLoading: Story = {
  name: "Disabled and loading",
  render: () => (
    <ButtonGroup label="States">
      <ButtonGroupItem icon="paper-plane" disabled>Send</ButtonGroupItem>
      <ButtonGroupItem loading>Sync</ButtonGroupItem>
      <ButtonGroupItem icon="edit">Edit</ButtonGroupItem>
    </ButtonGroup>
  ),
};

/** `stack`: on a phone (560px and narrower) the segments stack full width, one per row. Narrow the preview to see it. */
export const StackOnPhones: Story = {
  name: "Stack on phones",
  render: () => (
    <ButtonGroup label="Decisions" stack>
      <ButtonGroupItem icon="paper-plane">Send payment link</ButtonGroupItem>
      <ButtonGroupItem icon="check-circle">Approve</ButtonGroupItem>
      <ButtonGroupItem icon="arrow-u-turn-left">Request changes</ButtonGroupItem>
      <ButtonGroupItem icon="pause">Put on hold</ButtonGroupItem>
    </ButtonGroup>
  ),
};
