import { useState } from "react";
import { ActivityTable, Button, FormField, Input, Modal, ModalFooter, ModalSection } from "@fxp/design-system";
import type { ModalTone } from "@fxp/design-system";

const examples: { label: string; tone: ModalTone; icon: "check" | "warning" | "info" | "edit"; title: string; text: string }[] = [
  { label: "Success", tone: "success", icon: "check", title: "Changes saved", text: "Your changes are live. Team members can edit and republish." },
  { label: "Brand", tone: "brand", icon: "edit", title: "Edit details", text: "Update the details below and save." },
  { label: "Danger", tone: "danger", icon: "warning", title: "Disable account", text: "This person will be signed out and unable to sign in." },
  { label: "Info", tone: "info", icon: "info", title: "Heads up", text: "Information the person should read before continuing." },
];

/** Modal tones. Each button opens one; the last example shows a form inside a modal. */
export function ModalDemo() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      {examples.map(example => (
        <div key={example.label}>
          <Button variant="secondary" onClick={() => setOpen(example.label)}>{example.label}</Button>
          {open === example.label && <Modal open tone={example.tone} title={example.title} description={example.text} onClose={() => setOpen(null)}
            footer={<><Button variant="secondary" onClick={() => setOpen(null)}>Cancel</Button><Button variant={example.tone === "danger" ? "destructive" : "primary"} onClick={() => setOpen(null)}>Confirm</Button></>} />}
        </div>
      ))}
      <Button onClick={() => setOpen("Form")}>With form</Button>
      {open === "Form" && (
        <Modal open size="lg" title="Invite user" description="Forms sit in the body; put ModalFooter inside the form so submit works." onClose={() => setOpen(null)}>
          <form onSubmit={event => { event.preventDefault(); setOpen(null); }} style={{ display: "grid", gap: 16 }}>
            <FormField label="Name"><Input name="name" required /></FormField>
            <ModalFooter><Button type="button" variant="secondary" onClick={() => setOpen(null)}>Cancel</Button><Button type="submit">Invite</Button></ModalFooter>
          </form>
        </Modal>
      )}
      <Button variant="secondary" onClick={() => setOpen("Panes")}>Two panes</Button>
      {open === "Panes" && (
        <Modal open size="2xl" title="Ada Lovelace" eyebrow={<span>Final Check</span>} onClose={() => setOpen(null)}
          aside={<ModalSection icon="clock" title="Activity"><ActivityTable rows={[
            { id: "2", time: "10 Nov 2026, 2:30 AM PHT", dateTime: "2026-11-09T18:30:00.000Z", activity: "Grace: Returned to editor", detail: "Trim the intro." },
            { id: "1", time: "9 Nov 2026, 9:05 AM PHT", dateTime: "2026-11-09T01:05:00.000Z", activity: "Grace: Editor assigned" },
          ]} /></ModalSection>}>
          <ModalSection icon="requests" title="Details"><p>Header goal, jersey 9.</p></ModalSection>
          <ModalSection icon="bolt" title="Actions"><p>Nothing to do at this step.</p></ModalSection>
        </Modal>
      )}
    </div>
  );
}
