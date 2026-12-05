import type { Meta, StoryObj } from "@storybook/react-vite";
import { Logo, ThemeSelector, ThemeToggle } from "@fxp/design-system";

const meta = {
  title: "Foundations/Theme and brand",
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const ThemeControls: Story = {
  name: "Theme controls",
  render: () => (
    <div className="story-stack">
      <p>Use the toolbar&apos;s Theme control to change every story. Here are the in-page controls (dropdown, segmented radiogroup, and toggle).</p>
      <div className="story-row">
        <ThemeSelector />
        <ThemeSelector variant="segmented" />
        <ThemeToggle />
      </div>
    </div>
  ),
};

export const BrandLogo: Story = {
  name: "Logo",
  render: () => (
    <div className="story-row">
      <Logo width={52} />
      <Logo width={96} />
    </div>
  ),
};
