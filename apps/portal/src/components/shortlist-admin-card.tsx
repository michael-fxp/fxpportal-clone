"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, Button, Card, Divider, FormField, Icon, Input, Modal, StatusBadge } from "@fxp/design-system";
import { PAYMENT_STATE_LABEL, agreedDueLine, paidForShortlist, settleDateLine } from "@/lib/shortlist";
import { EDIT_AFTER_FUNDS, SHORTLIST_LABEL, dayText, draftMissingLine, draftStatusLine, formStatusLine } from "@/lib/shortlist-form";
import type { ShortlistField } from "@/lib/shortlist-form";
import { PLAYER_ID_LABEL, PLAYER_ID_PENDING, sheetRowText } from "@/lib/player-id";
import { failureMessage } from "@/lib/http";
import type { PlayerLevels } from "@/lib/player-detail";
import { rangeValue } from "@/lib/player-edit";
import { LevelRangeFields, pickedRange } from "./player-level-picker";
import type { AdminShortlist } from "@/server/shortlist";
import type { AdminShortlistForm } from "@/server/shortlist-form";
import { ShortlistAnswersSummary, ShortlistForm } from "./shortlist-form";

/** Why a player is not shortlisted, in the rule's order: live, the payment, then the Shortlist form (issue #702) and its video (issue #822). */
export function notShortlistedWhy(data: Pick<AdminShortlist, "live" | "paymentState" | "checked" | "noVideo">): string {
  if (!data.live) return "profile not live yet";
  if (data.paymentState === "unknown" && !data.checked) return "payment not checked";
  if (!paidForShortlist({ paymentState: data.paymentState, checkedUnknown: data.checked })) return "balance outstanding";
  return data.noVideo ? "no highlights video yet" : "form not submitted";
}
const EVENT_LABEL: Record<string, string> = { submitted: "Submitted", edited: "Edited by the player", admin_edited: "Edited by staff", grandfathered: "Grandfathered" };

/**
 * Issue #297: the "Shortlist" card on /players/<contact id> (`players.detail`, behind `shortlist_v1`): shortlisted or why not, the payment state, the settle or agreed date,
 * the player ID and the YouTube link. Admins (`players.list`, `manage`) also record the Onboarding Sheet row and mark an unknown payment checked. Notices sit under their button.
 * Issue #702: the Shortlist form (`form`, built on the server): submitted on <date>, grandfathered or not submitted; the portal answers, else GHL's Shortlist answers; and, for
 * admins, Edit answers (the same form in a modal, logged as a staff edit) and the newest log lines. The card is the bell notice's target (`#shortlist`).
 * Issue #763: admins set the player's level here (`level`), with the Edit player save, as "Set level…" does. The closer's level is a hint only: it is stored when an admin picks it.
 */
export function ShortlistAdminCard({ contactId, data, manage, form, level }: { contactId: string; data: AdminShortlist; manage: boolean; form?: AdminShortlistForm | null; level?: PlayerLevels }) {
  const router = useRouter();
  const [row, setRow] = useState(data.number?.sheetRow ? String(data.number.sheetRow) : ""), [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ at: string; tone: "error" | "success"; text: string } | null>(null);
  async function send(at: string, path: string, method: string, body: unknown, done: string) {
    setBusy(at); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setNotice({ at, tone: "error", text: await failureMessage(response, "The change could not be saved. Try again.") }); return; }
      setNotice({ at, tone: "success", text: done }); router.refresh();
    } catch { setNotice({ at, tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(""); }
  }
  const noticeAt = (at: string) => (notice?.at === at ? <Alert tone={notice.tone}>{notice.text}</Alert> : null);
  const why = notShortlistedWhy(data), [editing, setEditing] = useState(false);
  // A pick holds only while the stored level is the one it was made over: after a save here or in Edit player, the stored level shows again.
  const [picked, setPicked] = useState<{ over: string; value: string } | null>(null);
  // Issue #844: the pick is the level field's value, "From to To" or one name, opened with the admin's range.
  const stored = level?.range ? rangeValue(level.range.from, level.range.to) : "", pick = picked?.over === stored ? picked.value : "", shown = pick || stored, range = pickedRange(shown);
  // The refresh after a save takes a moment to bring the new stored level: Save stays off and the hint is hidden meanwhile.
  const justSaved = notice?.at === "level" && notice.tone === "success";
  return (
    <Card id="shortlist">
      <h2 className="section-title">Shortlist</h2>
      <p><StatusBadge tone={data.shortlisted ? "success" : "warning"}>{data.shortlisted ? "Shortlisted" : `Not shortlisted: ${why}`}</StatusBadge></p>
      <dl className="player-info">
        <div><dt>Payment</dt><dd>{PAYMENT_STATE_LABEL[data.paymentState]}{data.paymentState === "unknown" && data.checked ? " · checked" : ""}{data.newFlow ? "" : " (old flow)"}</dd></div>
        {(data.agreedOn || data.settleOn) && <div><dt>Balance date</dt><dd>{data.agreedOn ? agreedDueLine(data.agreedOn) : settleDateLine(data.settleOn!).replace(/^You plan/, "Player plans")}</dd></div>}
        <div><dt>{PLAYER_ID_LABEL}</dt><dd>{data.playerId ?? PLAYER_ID_PENDING}{data.number ? ` · ${sheetRowText(data.number.sheetRow)}` : ""}</dd></div>
        <div><dt>Shortlist form</dt><dd>{form?.draft ? <>{draftStatusLine(data.form)}<br /><span className="muted">{draftMissingLine(form.draft.missing)}</span></> : formStatusLine(data.form)}</dd></div>
        <div><dt>YouTube</dt><dd>{data.youtubeUrl
          ? <a className="player-link" href={data.youtubeUrl} target="_blank" rel="noopener noreferrer">Open on YouTube <Icon name="youtube-logo" size={16} /></a>
          : "Not added"}</dd></div>
      </dl>
      {manage && level && <>
        <Divider />
        <div className="fxp-stack">
          <fieldset className="ds-edit-group">
            <legend>Level</legend>
            {!stored && !justSaved && <p className="muted">{level.plan ? `Not set. Matching uses the plan's level: ${level.plan}. Pick a level to confirm or change it.` : "Not set. Set a level so opportunities can match this player."}</p>}
            <div className="ds-edit-group__fields"><LevelRangeFields value={shown} onChange={value => { setNotice(null); setPicked({ over: stored, value }); }} disabled={!!busy} /></div>
          </fieldset>
          <div className="fxp-row"><Button type="button" variant="secondary" loading={busy === "level"} disabled={!!busy || justSaved || !range || shown === stored}
            onClick={() => range && void send("level", "/level", "PUT", { from: range.from, to: range.to }, "Level saved.")}>Save level</Button></div>
          {noticeAt("level")}
        </div>
      </>}
      {manage && data.paymentState === "unknown" && !data.checked && (
        <div className="fxp-stack">
          <p className="muted">No price is on record. Check the payment outside the portal, then mark it checked so the player can be shortlisted.</p>
          <div className="fxp-row"><Button type="button" variant="secondary" loading={busy === "check"} disabled={!!busy}
            onClick={() => void send("check", "/payment-check", "POST", { submissionId: data.submissionId }, "Payment marked checked.")}>Payment checked</Button></div>
          {noticeAt("check")}
        </div>
      )}
      {form && <>
        <Divider />
        <div className="fxp-stack">
          <h3 className="video-section__title">Shortlist answers</h3>
          {form.answers ? <ShortlistAnswersSummary answers={form.answers} />
            : form.ghl.some(section => section.rows.some(row => row.value)) ? <>
              <p className="muted">No portal answers yet. From GHL:</p>
              <dl className="player-info">{form.ghl.flatMap(section => section.rows).filter(row => row.value).map(row => <div key={row.label}><dt>{row.label}</dt><dd>{row.value!.text}</dd></div>)}</dl>
            </> : <p className="muted">No answers yet, in the portal or in GHL.</p>}
          {manage && !form.edit && <p className="muted">{EDIT_AFTER_FUNDS}</p>}
          {manage && form.edit && <>
            <div className="fxp-row"><Button type="button" variant="secondary" icon="edit" disabled={!!busy} onClick={() => { setNotice(null); setEditing(true); }}>Edit answers</Button></div>
            {noticeAt("form")}
            <Modal open={editing} onClose={() => setEditing(false)} title="Edit Shortlist answers" description="Your edit is saved for the player and logged as a staff edit. The player gets no notice." size="xl" fullOnNarrow>
              <ShortlistForm view={form.edit} endpoint={`/api/players/${encodeURIComponent(contactId)}/shortlist`} audience="admin" submitLabel="Save answers" onCancel={() => setEditing(false)}
                onSaved={() => { setEditing(false); setNotice({ at: "form", tone: "success", text: "Answers saved." }); return router.refreshed(); }} />
            </Modal>
          </>}
          {form.events.length > 0 && (
            <ul className="muted" aria-label="Shortlist form log">
              {form.events.map((event, index) => <li key={index}>{dayText(event.at)} · {EVENT_LABEL[event.kind] ?? event.kind} · {event.actorName}{event.fields.length ? ` · ${event.fields.map(field => SHORTLIST_LABEL[field as ShortlistField] ?? field).join(", ")}` : ""}</li>)}
            </ul>
          )}
        </div>
      </>}
      {manage && data.number && (
        <div className="fxp-stack">
          <FormField label="Onboarding Sheet row" help="Optional. The row of this player in the Onboarding Sheet.">
            <Input inputMode="numeric" value={row} maxLength={4} onChange={event => setRow(event.target.value.replace(/\D/g, ""))} />
          </FormField>
          <div className="fxp-row"><Button type="button" variant="secondary" loading={busy === "row"} disabled={!!busy || !row || row === String(data.number.sheetRow ?? "")}
            onClick={() => void send("row", "/player-number", "PUT", { sheetRow: Number(row) }, "Sheet row saved.")}>Save sheet row</Button></div>
          {noticeAt("row")}
        </div>
      )}
    </Card>
  );
}
