import type { Meta, StoryObj } from "@storybook/react-vite";
import { OpportunityGuide } from "@fxp/design-system";

/** Portal issue #825: what a player checks before they request an opportunity. The video shows only when the team has set one. */
const meta = { title: "Player/OpportunityGuide", tags: ["autodocs"] } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const base = {
  title: "Check before you request", note: "Only request roles you meet. Repeated mismatches pause your requests.",
  checks: [{ label: "Level", text: "You play at the minimum level or higher." }, { label: "Passport or visa", text: "You have the passport the role asks for, or you can get the visa." }],
};
export const TextOnly: Story = { name: "No video set", render: () => <div style={{ maxWidth: 358 }}><OpportunityGuide {...base} /></div> };
export const WithVideo: Story = { name: "With a video", render: () => <div style={{ maxWidth: 358 }}><OpportunityGuide {...base} videoSrc="https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4" /></div> };
