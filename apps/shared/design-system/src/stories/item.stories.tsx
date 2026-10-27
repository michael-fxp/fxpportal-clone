import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, ConfirmModal, Item, ItemGroup, StatusBadge } from "@fxp/design-system";

const meta = {
  title: "Feedback/Item",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Variants: Story = {
  name: "Variants",
  render: () => (
    <div className="story-stack">
      <Item icon="info" title="We need your attention!" description="Your payment was declined. To start using tools, please add a payment method." />
      <Item variant="outline" icon="info" title="Outline" description="Has a border." />
      <Item variant="muted" icon="info" title="Muted" description="Is filled." />
      <Item size="sm" variant="outline" icon="info" title="Small" description="For dialogs and dense lists." />
    </div>
  ),
};

export const Tones: Story = {
  name: "Tones",
  render: () => (
    <div className="story-stack">
      {(["neutral", "info", "success", "warning", "danger"] as const).map(tone => (
        <Item key={tone} variant="outline" tone={tone} icon={tone === "success" ? "check-circle" : tone === "danger" ? "x-circle" : tone === "warning" ? "warning" : "info"} title={`${tone[0].toUpperCase()}${tone.slice(1)}`} description="The title and description say it; the color only supports it." />
      ))}
      <Item variant="muted" tone="warning" icon="warning" title="Muted warning" description="The fill uses the tone too." />
    </div>
  ),
};

export const WithActions: Story = {
  name: "With actions",
  render: () => (
    <ItemGroup aria-label="Requirements">
      <Item variant="outline" icon="paperclip" title="CV link" description="Added 12 Oct." actions={<StatusBadge tone="success" icon="check-circle">Done</StatusBadge>} />
      <Item variant="outline" icon="play" title="Highlight video" description="Waiting for the player." actions={<Button type="button" variant="outline" size="small">Remind</Button>} />
    </ItemGroup>
  ),
};

export const InDialog: Story = {
  name: "In a confirmation dialog",
  render: () => (
    <ConfirmModal open title="Approve player" icon="check-circle" tone="success" confirmLabel="Approve" description="Approve Ada Lovelace?" onConfirm={() => {}} onClose={() => {}}>
      <ItemGroup aria-label="What approval does">
        <Item size="sm" variant="outline" icon="user-check" title="Updates GHL" description="Their existing contact (found by player or parent email) is updated, or a new one is created." />
        <Item size="sm" variant="outline" icon="tag" title="Tagged pro_pathway" description="The tag is added to the contact." />
        <Item size="sm" variant="outline" icon="paper-plane" title="Data sent to GHL" description="Only the name, the WhatsApp number and, for a guardian, the parent email." />
        <Item size="sm" variant="muted" icon="info" title="Not confirmed" description="This does not confirm payment, program status, profile or opportunity access." />
      </ItemGroup>
    </ConfirmModal>
  ),
};
