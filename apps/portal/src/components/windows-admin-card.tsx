"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, Card, DatePicker, FormField, PropertyList, PropertyRow } from "@fxp/design-system";
import { DATES_SAVED, DATES_SAVE_FAILED, DATE_ORDER_ERROR } from "@/lib/player-windows";
import type { AdminWindowBlock } from "@/lib/player-windows";
import { longDate } from "@/lib/dates";

/**
 * Issue #141: the admin's "Windows" card on /players/<contact id>, for Double Window registrations only (`players.windows`). One block per eligible registration, named when
 * siblings share the contact: "First window ends on" and "Program ends on" (editable, Save; either may be cleared), the closer's ideal level of window 2, and the player's preferred
 * next window with its answer date. The program end is pre-filled with activation + 18 months until the first save. The result or the error shows under Save.
 */
export function WindowsAdminCard({ contactId, blocks }: { contactId: string; blocks: AdminWindowBlock[] }) {
  return (
    <Card>
      <h2 className="section-title">Windows</h2>
      {blocks.map(block => <WindowsBlock key={block.submissionId} contactId={contactId} block={block} named={blocks.length > 1} />)}
    </Card>
  );
}

function WindowsBlock({ contactId, block, named }: { contactId: string; block: AdminWindowBlock; named: boolean }) {
  const router = useRouter();
  const [first, setFirst] = useState(block.firstWindowEndsOn), [end, setEnd] = useState(block.programEndsOn);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [saved, setSaved] = useState(false);
  const order = first && end && end < first ? DATE_ORDER_ERROR : "";
  async function save() {
    setBusy(true); setError(""); setSaved(false);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/window`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ submissionId: block.submissionId, firstWindowEndsOn: first || null, programEndsOn: end || null }),
      });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) setError(body.error ?? DATES_SAVE_FAILED);
      else { setSaved(true); router.refresh(); }
    } catch { setError(DATES_SAVE_FAILED); }
    finally { setBusy(false); }
  }
  return (
    <section className="fxp-stack" aria-label={named ? `Windows: ${block.name}` : "Windows"}>
      {named && <h3>{block.name}</h3>}
      <FormField label="First window ends on" help="The alert shows the day after this date.">
        <DatePicker value={first} onChange={value => { setFirst(value); setSaved(false); }} disabled={busy} />
      </FormField>
      {first && <div><Button type="button" variant="clear" size="small" onClick={() => setFirst("")} disabled={busy}>Clear first window end</Button></div>}
      <FormField label="Program ends on" help={block.prefilled ? "Pre-filled: activation plus 18 months. Save to keep it." : "The days remain count to this date."} error={order}>
        <DatePicker value={end} min={first || undefined} onChange={value => { setEnd(value); setSaved(false); }} disabled={busy} />
      </FormField>
      {end && <div><Button type="button" variant="clear" size="small" onClick={() => setEnd("")} disabled={busy}>Clear program end</Button></div>}
      <PropertyList>
        <PropertyRow label="Window 2 ideal level">{block.window2Level || "Not set"}</PropertyRow>
        <PropertyRow label="Preferred next window">{block.preferredLabel}</PropertyRow>
        <PropertyRow label="Answered on">{block.answeredAt ? longDate(block.answeredAt) : "No answer yet"}</PropertyRow>
      </PropertyList>
      <ActionStack notice={error ? <Alert tone="error">{error}</Alert> : saved ? <Alert tone="success">{DATES_SAVED}</Alert> : undefined}>
        <Button type="button" onClick={save} loading={busy} disabled={busy}>Save</Button>
      </ActionStack>
    </section>
  );
}
