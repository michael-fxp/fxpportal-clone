"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, FieldGrid, FormField, Item, Select, StatusBadge, TextareaField } from "@fxp/design-system";
import { FEEDBACK_ACTIONS, FEEDBACK_ACTION_LABEL, FEEDBACK_KINDS, FEEDBACK_KIND_LABEL, FEEDBACK_MAX } from "@/lib/market";
import type { FeedbackRow, MarketChange, MarketRow } from "@/lib/market";
import { COUNTRIES } from "@/lib/payment-plan";
import { levelOptions } from "@/lib/levels";
import { playerDate } from "@/lib/dates";
import { LINK_KIND_LABEL } from "@/lib/video";
import type { AdminMarket } from "@/server/market";

/**
 * Issue #230: the admin's "Market" section on /players/<contact id>, under #229's Player status card: the markets FXP works for the player (add, edit, remove; the level tier from the
 * shared tier list), the curated club feedback (add, mark resolved; adding notifies the player) and the extra clips the player sent (open, mark reviewed). Every change is logged on the server.
 * Each notice sits under the button that triggered it.
 */
type Change = MarketChange;
function useChange(contactId: string) {
  const router = useRouter();
  const [busy, setBusy] = useState(""), [notice, setNotice] = useState<{ at: string; tone: "error" | "success"; text: string } | null>(null);
  async function send(at: string, change: Change, done: string): Promise<boolean> {
    setBusy(at); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/market`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(change) });
      const body = await response.json().catch(() => ({})) as { error?: string };
      if (!response.ok) { setNotice({ at, tone: "error", text: body.error ?? "The change could not be saved. Try again." }); return false; }
      setNotice({ at, tone: "success", text: done }); router.refresh(); return true;
    } catch { setNotice({ at, tone: "error", text: "The change could not be saved. Try again." }); return false; }
    finally { setBusy(""); }
  }
  const noticeAt = (at: string) => (notice?.at === at ? <Alert tone={notice.tone}>{notice.text}</Alert> : null);
  return { busy, send, noticeAt };
}

const countryOptions = [{ value: "", label: "Choose a country" }, ...COUNTRIES];
function MarketFields({ country, tier, setCountry, setTier, disabled }: { country: string; tier: string; setCountry: (value: string) => void; setTier: (value: string) => void; disabled: boolean }) {
  // Player Detail Stitch mockup (portal 0.118.0): country and level tier side by side.
  return (
    <FieldGrid>
      <FormField label="Country"><Select value={country} disabled={disabled} onChange={event => setCountry(event.target.value)}>{countryOptions.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}</Select></FormField>
      <FormField label="Level tier"><Select value={tier} disabled={disabled} onChange={event => setTier(event.target.value)}><option value="">Choose the level tier</option>{levelOptions(tier).map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</Select></FormField>
    </FieldGrid>
  );
}

function MarketItem({ row, change }: { row: MarketRow; change: ReturnType<typeof useChange> }) {
  const [editing, setEditing] = useState(false), [country, setCountry] = useState(row.country), [tier, setTier] = useState(row.levelTier), at = `market-${row.id}`;
  if (editing) return (
    <div className="fxp-stack">
      <MarketFields country={country} tier={tier} setCountry={setCountry} setTier={setTier} disabled={!!change.busy} />
      <div className="fxp-row">
        <Button type="button" loading={change.busy === at} disabled={!!change.busy} onClick={async () => { if (await change.send(at, { op: "edit_market", id: row.id, country, levelTier: tier as never }, "Market saved.")) setEditing(false); }}>Save market</Button>
        <Button type="button" variant="secondary" disabled={!!change.busy} onClick={() => setEditing(false)}>Cancel</Button>
      </div>
      {change.noticeAt(at)}
    </div>
  );
  return (
    <>
      <Item variant="outline" icon="globe" title={row.countryName} description={row.levelTier} actions={<>
        <Button type="button" variant="secondary" size="small" disabled={!!change.busy} onClick={() => setEditing(true)}>Edit</Button>
        <Button type="button" variant="secondary" size="small" loading={change.busy === at} disabled={!!change.busy} onClick={() => void change.send(at, { op: "remove_market", id: row.id }, "Market removed.")}>Remove</Button>
      </>} />
      {change.noticeAt(at)}
    </>
  );
}

export function MarketAdminCard({ contactId, market }: { contactId: string; market: Omit<AdminMarket, "accountId"> }) {
  const change = useChange(contactId);
  const [country, setCountry] = useState(""), [tier, setTier] = useState("");
  const [body, setBody] = useState(""), [kind, setKind] = useState(""), [action, setAction] = useState("");
  const feedbackStatus = (row: FeedbackRow) => row.resolvedAt ? "Resolved" : row.actionDoneAt ? "Player did the action" : "Open";
  return (
    <Card>
      <h2 className="section-title">Market</h2>
      <p>What the player sees on their Market tab. Changes are logged; new feedback notifies the player.</p>

      <h3>Markets we are working</h3>
      {market.markets.length ? market.markets.map(row => <MarketItem key={row.id} row={row} change={change} />) : <p>No markets yet.</p>}
      <MarketFields country={country} tier={tier} setCountry={setCountry} setTier={setTier} disabled={!!change.busy} />
      <div><Button type="button" loading={change.busy === "add-market"} disabled={!!change.busy || !country || !tier}
        onClick={async () => { if (await change.send("add-market", { op: "add_market", country, levelTier: tier as never }, "Market added.")) { setCountry(""); setTier(""); } }}>Add market</Button></div>
      {change.noticeAt("add-market")}

      <h3 className="admin-subgroup">Club feedback</h3>
      {market.feedback.length ? market.feedback.map(row => (
        <div key={row.id} className="fxp-stack">
          <Item variant="outline" icon="messages" title={row.body}
            description={`${FEEDBACK_KIND_LABEL[row.kind]} · ${row.action ? FEEDBACK_ACTION_LABEL[row.action] : "No action"} · ${playerDate(row.createdAt)}`}
            actions={<>
              <StatusBadge tone={row.resolvedAt ? "success" : row.actionDoneAt ? "info" : "warning"}>{feedbackStatus(row)}</StatusBadge>
              {!row.resolvedAt && <Button type="button" variant="secondary" size="small" loading={change.busy === `feedback-${row.id}`} disabled={!!change.busy}
                onClick={() => void change.send(`feedback-${row.id}`, { op: "resolve_feedback", id: row.id }, "Feedback resolved.")}>Mark resolved</Button>}
            </>} />
          {change.noticeAt(`feedback-${row.id}`)}
        </div>
      )) : <p>No club feedback yet.</p>}
      <FormField label="Feedback" help="Curated words only: no club name, contact or salary."><TextareaField value={body} maxLength={FEEDBACK_MAX} rows={3} disabled={!!change.busy} onChange={event => setBody(event.target.value)} /></FormField>
      <FieldGrid>
        <FormField label="Topic"><Select value={kind} disabled={!!change.busy} onChange={event => setKind(event.target.value)}><option value="">Choose a topic</option>{FEEDBACK_KINDS.map(item => <option key={item} value={item}>{FEEDBACK_KIND_LABEL[item]}</option>)}</Select></FormField>
        <FormField label="Action for the player"><Select value={action} disabled={!!change.busy} onChange={event => setAction(event.target.value)}><option value="">No action</option>{FEEDBACK_ACTIONS.map(item => <option key={item} value={item}>{FEEDBACK_ACTION_LABEL[item]}</option>)}</Select></FormField>
      </FieldGrid>
      <div><Button type="button" loading={change.busy === "add-feedback"} disabled={!!change.busy || !body.trim() || !kind}
        onClick={async () => { if (await change.send("add-feedback", { op: "add_feedback", body, kind: kind as never, action: (action || null) as never }, "Feedback added. The player is notified.")) { setBody(""); setKind(""); setAction(""); } }}>Add feedback</Button></div>
      {change.noticeAt("add-feedback")}

      <h3 className="admin-subgroup">Extra clips</h3>
      {market.clips.length ? market.clips.map(clip => (
        <div key={clip.id} className="fxp-stack">
          <Item variant="outline" icon="video-camera" title={<a href={clip.url} target="_blank" rel="noreferrer">{clip.title || "Extra clip"}</a>} description={[clip.linkKind && LINK_KIND_LABEL[clip.linkKind], clip.timestamps, `Sent ${playerDate(clip.createdAt)}`].filter(Boolean).join(" · ")}
            actions={<>
              <StatusBadge tone={clip.status === "reviewed" ? "success" : "warning"}>{clip.status === "reviewed" ? "Reviewed" : "Pending review"}</StatusBadge>
              {clip.status === "pending_review" && <Button type="button" variant="secondary" size="small" loading={change.busy === `clip-${clip.id}`} disabled={!!change.busy}
                onClick={() => void change.send(`clip-${clip.id}`, { op: "review_clip", id: clip.id }, "Clip marked reviewed.")}>Mark reviewed</Button>}
            </>} />
          {change.noticeAt(`clip-${clip.id}`)}
        </div>
      )) : <p>No extra clips yet.</p>}
    </Card>
  );
}
