import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { GuideVideoGate } from "@fxp/design-system";
import type { GuideVideoGateProps } from "@fxp/design-system";

/** Portal issue #228: the filming guide gate on the footage form. The tick opens only after the video has played to its end; these stories start at each state. */
const meta = {
  title: "Forms/GuideVideoGate",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const base: Omit<GuideVideoGateProps, "done" | "onConfirm"> = {
  eyebrow: "Step 4 of 6 · CV and footage", title: "How clubs watch your video", src: "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4",
  caption: "Watch to the end to unlock upload", tickLabel: "I've watched this and understand what to send", lockedNote: "Unlocks after the guide", unlockedNote: "Clips unlocked",
  rules: [
    { id: "best", icon: "star", text: "Best clips first, at least 2 minutes in total" },
    { id: "label", icon: "t-shirt", text: "Label every clip with date, opponent, your shirt" },
    { id: "youtube", icon: "youtube-logo", text: "Upload the file, or a YouTube link set to unlisted" },
  ],
};

/** Ticking stores after a short wait, as the portal's request does. */
function Live(props: Partial<GuideVideoGateProps>) {
  const [done, setDone] = useState(false), [busy, setBusy] = useState(false);
  return <GuideVideoGate {...base} {...props} done={done} busy={busy} onConfirm={() => { setBusy(true); setTimeout(() => { setBusy(false); setDone(true); }, 600); }}>
    <p className="muted">The written filming steps sit here, under the video.</p>
  </GuideVideoGate>;
}

export const Locked: Story = { name: "Locked (play to the end to open the tick)", render: () => <Live /> };
export const Ended: Story = { name: "Ended (the tick can be ticked)", render: () => <Live defaultEnded /> };
export const Done: Story = { name: "Done (stored)", render: () => <GuideVideoGate {...base} done onConfirm={() => undefined} /> };
export const SaveFailed: Story = { name: "Save failed (error under the tick)", render: () => <GuideVideoGate {...base} defaultEnded done={false} error="We could not save your tick. Try again." onConfirm={() => undefined} /> };
export const Dark: Story = { name: "Dark, phone width", render: () => <div data-theme="dark" style={{ maxWidth: 375, padding: 16, background: "var(--surface)" }}><Live /></div> };
