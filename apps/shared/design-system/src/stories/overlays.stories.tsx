import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ActivityFeed, ActivityTable, Button, ConfirmModal, ConfirmProvider, Dropdown, PropertyList, PropertyRow, StatusBadge, ConfirmationDialog, Dialog, Drawer, FileViewerModal, Modal, ModalFooter, ModalSection, PaymentLinkDialog, PromptModal, ReasonModal, useConfirm } from "@fxp/design-system";
import type { ConfirmOptions } from "@fxp/design-system";

const meta = {
  title: "Overlays",
  tags: ["autodocs"],
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function ModalDemo({ tone = "brand", size = "md" }: { tone?: "brand" | "success" | "danger" | "info"; size?: "md" | "lg" }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Open {tone} dialog</Button>
      {open && (
        <Modal open onClose={() => setOpen(false)} title="Archive this player?" tone={tone} size={size}
          description="Archived players stay in reports but leave the active list."
          footer={<ModalFooter><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant={tone === "danger" ? "destructive" : "primary"} onClick={() => setOpen(false)}>Archive</Button></ModalFooter>}>
          <p>Nothing is deleted. You can restore the player from the archive.</p>
        </Modal>
      )}
    </>
  );
}

export const ModalStory: Story = {
  name: "Modal",
  render: () => <ModalDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /Open brand dialog/ }));
    const dialog = within(document.body).getByRole("dialog", { name: "Archive this player?" });
    await expect(dialog).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
  },
};

export const ModalTones: Story = {
  name: "Modal tones and sizes",
  render: () => (
    <div className="story-row">
      <ModalDemo tone="success" />
      <ModalDemo tone="danger" size="lg" />
      <ModalDemo tone="info" />
    </div>
  ),
};

function ConfirmDemo() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  function remove() {
    setBusy(true);
    setError("");
    setTimeout(() => { setBusy(false); setOpen(false); }, 600);
  }
  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}>Remove player</Button>
      <ConfirmModal open={open} tone="danger" title="Remove this player?" description="This removes the player from the club roster." confirmLabel="Remove player" busy={busy} error={error} onConfirm={remove} onClose={() => setOpen(false)} />
    </>
  );
}
export const Confirm: Story = {
  name: "ConfirmModal (loading)",
  render: () => <ConfirmDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Remove player" }));
    const dialog = within(document.body).getByRole("dialog", { name: "Remove this player?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Remove player" }));
    await expect(within(document.body).getByRole("button", { name: /Remove player/ })).toBeInTheDocument();
  },
};

/** Issue #691: `useConfirm()` in place of the browser's `confirm`. Mount `ConfirmProvider` once in the app shell. */
function UseConfirmDemo() {
  const askConfirm = useConfirm(), [result, setResult] = useState("Nothing asked yet.");
  async function ask(options: ConfirmOptions) { setResult(await askConfirm(options) ? "Confirmed." : "Cancelled."); }
  return (
    <div className="fxp-stack">
      <div className="story-row">
        <Button variant="secondary" onClick={() => void ask({ title: "Tick VAT for Ada Lovelace?", body: "This is decided once for the offer. The price does not change.", confirmLabel: "Tick VAT" })}>Ask (brand)</Button>
        <Button variant="destructive" onClick={() => void ask({ title: "Remove this parent?", body: "They stop seeing this player at once. Their login stays for any other child.", confirmLabel: "Remove parent", tone: "danger" })}>Ask (danger)</Button>
      </div>
      <p role="status">{result}</p>
    </div>
  );
}
export const UseConfirm: Story = {
  name: "useConfirm",
  render: () => <ConfirmProvider><UseConfirmDemo /></ConfirmProvider>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), page = within(document.body);
    // Danger: focus starts on Cancel, and Esc answers false.
    await userEvent.click(canvas.getByRole("button", { name: "Ask (danger)" }));
    const danger = await page.findByRole("dialog", { name: "Remove this parent?" });
    await expect(within(danger).getByRole("button", { name: "Cancel" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(await canvas.findByText("Cancelled.")).toBeInTheDocument();
    await expect(canvas.getByRole("button", { name: "Ask (danger)" })).toHaveFocus();
    // Brand: focus starts on the confirm button, which answers true.
    await userEvent.click(canvas.getByRole("button", { name: "Ask (brand)" }));
    const brand = await page.findByRole("dialog", { name: "Tick VAT for Ada Lovelace?" });
    await expect(within(brand).getByRole("button", { name: "Tick VAT" })).toHaveFocus();
    await userEvent.click(within(brand).getByRole("button", { name: "Tick VAT" }));
    await expect(await canvas.findByText("Confirmed.")).toBeInTheDocument();
  },
};

function ReasonDemo() {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Reject application</Button>
      <p className="story-note">Last reason: {reason || "none"}</p>
      <ReasonModal open={open} title="Reject this application?" description="The player receives this reason by email." label="Reason" placeholder="Explain what needs correcting" maxLength={160} confirmLabel="Reject" onSubmit={value => { setReason(value); setOpen(false); }} onClose={() => setOpen(false)} />
    </>
  );
}
export const Reason: Story = {
  name: "ReasonModal",
  render: () => <ReasonDemo />,
};

function PromptDemo() {
  const [open, setOpen] = useState(false), [name, setName] = useState("EU strikers");
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>Rename view</Button>
      <p className="story-note">View name: {name}</p>
      {open && <PromptModal open title="Rename view" label="View name" initialValue={name} maxLength={60} confirmLabel="Rename" help="Up to 60 characters." onSubmit={value => { setName(value); setOpen(false); }} onClose={() => setOpen(false)} />}
    </>
  );
}
/** One short line of text, such as a saved view's name (issue #153). Confirm stays off while the text is empty or unchanged. */
export const Prompt: Story = {
  name: "PromptModal",
  render: () => <PromptDemo />,
};

function PaymentLinkDemo({ resend = false }: { resend?: boolean }) {
  const [open, setOpen] = useState(false), [sent, setSent] = useState("");
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>{resend ? "Resend payment link" : "Send payment link"}</Button>
      <p className="story-note">Last link: {sent || "none"}</p>
      {open && <PaymentLinkDialog open resend={resend} playerName="Ada Lovelace" validate={value => (value && !/^https:\/\//i.test(value) ? "Enter a full https:// link, or leave this blank." : "")} onSend={value => { setSent(value || "no payment link"); setOpen(false); }} onClose={() => setOpen(false)} />}
    </>
  );
}
export const PaymentLink: Story = {
  name: "PaymentLinkDialog",
  render: () => <PaymentLinkDemo />,
};
export const PaymentLinkResend: Story = {
  name: "PaymentLinkDialog, resend",
  render: () => <PaymentLinkDemo resend />,
};

function SurfacesDemo() {
  const [dialog, setDialog] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [confirmation, setConfirmation] = useState(false);
  return (
    <div className="story-row">
      <Button variant="secondary" onClick={() => setDialog(true)}>Open dialog</Button>
      <Button variant="secondary" onClick={() => setDrawer(true)}>Open drawer</Button>
      <Button variant="secondary" onClick={() => setConfirmation(true)}>Open confirmation</Button>
      <Dialog open={dialog} onClose={() => setDialog(false)}><h2>Dialog</h2><p>A plain surface for longer content.</p><Button onClick={() => setDialog(false)}>Done</Button></Dialog>
      <Drawer open={drawer} onClose={() => setDrawer(false)}><h2>Drawer</h2><p>Slides in for secondary details.</p><Button onClick={() => setDrawer(false)}>Close</Button></Drawer>
      <ConfirmationDialog open={confirmation} title="Changes saved" onClose={() => setConfirmation(false)}><p>Your profile was updated.</p><Button onClick={() => setConfirmation(false)}>Got it</Button></ConfirmationDialog>
    </div>
  );
}
export const SurfacesStory: Story = {
  name: "Dialog, drawer and confirmation",
  render: () => <SurfacesDemo />,
};

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

function FileViewerDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setOpen(true)}>View receipt</Button>
      {open && <FileViewerModal src={PIXEL} type="image/png" label="Payment receipt for Ada Lovelace" title="Payment receipt" description="PNG receipt, 1 KB" onClose={() => setOpen(false)} />}
    </>
  );
}

export const FileViewer: Story = {
  name: "FileViewerModal",
  render: () => <FileViewerDemo />,
};

/** Two panes, after the back of a Trello card: the record's parts on the left, its history on the right. Under 760px the panes stack. */
function TwoPaneDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open two-pane dialog</Button>
      {open && (
        <Modal open size="2xl" title="Ada Lovelace" eyebrow={<span>Final Check</span>} onClose={() => setOpen(false)}
          aside={<ModalSection icon="clock" title="Activity"><ActivityTable rows={[
            { id: "3", time: "10 Nov 2026, 2:30 AM PHT", dateTime: "2026-11-09T18:30:00.000Z", activity: "Carla: Final video sent for check" },
            { id: "2", time: "9 Nov 2026, 4:10 PM PHT", dateTime: "2026-11-09T08:10:00.000Z", activity: "Grace: Returned to editor", detail: "Trim the intro." },
            { id: "1", time: "8 Nov 2026, 9:00 AM PHT", dateTime: "2026-11-08T01:00:00.000Z", activity: "Grace: Editor assigned" },
          ]} /></ModalSection>}>
          <ModalSection icon="requests" title="Details"><p>Header goal, jersey 9.</p></ModalSection>
          <ModalSection icon="bolt" title="Actions"><Button size="small" onClick={() => setOpen(false)}>Pass to player</Button></ModalSection>
        </Modal>
      )}
    </>
  );
}

export const TwoPane: Story = {
  name: "Modal (two panes)",
  render: () => <TwoPaneDemo />,
  play: async ({ canvasElement }) => {
    const opener = within(canvasElement).getByRole("button", { name: "Open two-pane dialog" });
    await userEvent.click(opener);
    const dialog = within(document.body).getByRole("dialog", { name: "Ada Lovelace" });
    await expect(within(dialog).getByRole("heading", { name: "Activity" })).toBeInTheDocument();
    await expect(within(dialog).getByRole("table", { name: "Activity" })).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await expect(opener).toHaveFocus();
  },
};

/** An issue panel (plan 0106): breadcrumb and status above a large title, a muted description, property rows with a ghost Dropdown, plain sections and an activity feed. */
function PanelDemo() {
  const [open, setOpen] = useState(false), [editor, setEditor] = useState("");
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open issue panel</Button>
      {open && (
        <Modal open size="2xl" layout="panel" title="Ada Lovelace" description="Jersey 9, header goal in the second half." onClose={() => setOpen(false)}
          eyebrow={<><span>Videos</span><span aria-hidden="true">/</span><StatusBadge>Editing</StatusBadge></>}>
          <ModalSection variant="plain" title="Details">
            <PropertyList aria-label="Video details">
              <PropertyRow label="Status">Editing</PropertyRow>
              <PropertyRow label="Editor"><Dropdown variant="ghost" aria-label="Editor" placeholder="Carla" value={editor} onChange={setEditor} options={[{ value: "dan", label: "Dan" }, { value: "eve", label: "Eve" }]} /></PropertyRow>
              <PropertyRow label="Timeline">24-48 hours, due Nov 14</PropertyRow>
              <PropertyRow label="Note" tone="note">Trim the intro.</PropertyRow>
            </PropertyList>
          </ModalSection>
          <ModalSection variant="plain" title="Actions"><Button size="small" onClick={() => setOpen(false)}>Pass to player</Button></ModalSection>
          <ModalSection variant="plain" title="Activity"><ActivityFeed label="Video activity" rows={[
            { id: "2", time: "10 Nov, 2:30 AM", dateTime: "2026-11-09T18:30:00.000Z", actor: "Grace", activity: "Returned to editor", detail: "Trim the intro." },
            { id: "1", time: "8 Nov, 9:00 AM", dateTime: "2026-11-08T01:00:00.000Z", actor: "Grace", activity: "Editor assigned" },
          ]} /></ModalSection>
        </Modal>
      )}
    </>
  );
}

export const IssuePanel: Story = {
  name: "Modal (issue panel)",
  render: () => <PanelDemo />,
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Open issue panel" }));
    const dialog = within(document.body).getByRole("dialog", { name: "Ada Lovelace" });
    await expect(within(dialog).getByRole("list", { name: "Video activity" })).toBeInTheDocument();
    const picker = within(dialog).getByRole("combobox", { name: "Editor" });
    picker.focus();
    await userEvent.keyboard("{Enter}");
    await expect(picker).toHaveAttribute("aria-expanded", "true");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    await expect(picker).toHaveTextContent(/Dan|Eve/);
  },
};
