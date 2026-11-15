import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, userEvent, within } from "storybook/test";
import { Button, ManualSteps, Modal, RecordDataTable } from "@fxp/design-system";
import type { ManualStepItem } from "@fxp/design-system";

const placeholder = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800"><rect width="1280" height="800" fill="#f0ece3"/><text x="640" y="410" font-size="48" text-anchor="middle" fill="#796643">Screenshot</text></svg>')}`;

const steps: ManualStepItem[] = [
  { title: "Open Users", lines: ["Go to Users.", "Click Invite user."], image: { src: placeholder, alt: "The Users page with the Invite user button", caption: "The Users page.", width: 1280, height: 800 } },
  { title: "Send the payment link", lines: ["Click Send payment link.", "Click Send link."], facts: [{ label: "Subject", value: "Upload your payment receipt" }, { label: "To", value: "The player" }, { label: "Link valid for", value: "24 hours" }] },
];
const manuals = [{ id: "user-management", title: "User management", summary: "Create, edit and disable accounts.", lastChecked: "15 Nov 2026" }, { id: "onboarding", title: "Onboarding", summary: "Register a player.", lastChecked: "15 Nov 2026" }];

const meta = { title: "Data/Manual", tags: ["autodocs"], parameters: { layout: "padded" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function ManualDemo() {
  const [open, setOpen] = useState<string | null>(null);
  const manual = manuals.find(item => item.id === open);
  return (
    <>
      <RecordDataTable label="Manuals" rows={manuals} rowKey={row => row.id} pageSize={10} onPageSizeChange={() => {}} recordNoun={["manual", "manuals"]}
        onRowClick={row => setOpen(row.id)} rowLabel={row => `Open ${row.title}`}
        columns={[{ key: "title", header: "Feature", render: row => <strong>{row.title}</strong> }, { key: "summary", header: "Summary", render: row => row.summary }, { key: "checked", header: "Last checked", render: row => row.lastChecked }]}
        rowActions={row => <Button type="button" variant="secondary" size="small" icon="book" onClick={() => setOpen(row.id)}>Open</Button>} />
      {manual && <Modal open size="lg" title={manual.title} description={manual.summary} onClose={() => setOpen(null)}><ManualSteps steps={steps} /></Modal>}
    </>
  );
}

export const Manuals: Story = {
  render: () => <ManualDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getAllByRole("button", { name: /Open/ })[0]!);
    await expect(within(document.body).getByRole("dialog", { name: "User management" })).toBeInTheDocument();
  },
};
