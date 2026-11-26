"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, Card, FormField, Icon, Input, StatusBadge } from "@fxp/design-system";
import { PAYMENT_STATE_LABEL, agreedDueLine, settleDateLine } from "@/lib/shortlist";
import { PLAYER_ID_LABEL, PLAYER_ID_PENDING, sheetRowText } from "@/lib/player-id";
import { failureMessage } from "@/lib/http";
import type { AdminShortlist } from "@/server/shortlist";

/**
 * Issue #297: the "Shortlist" card on /players/<contact id> (`players.detail`, behind `shortlist_v1`): shortlisted or why not, the payment state, the settle or agreed date,
 * the player ID and the YouTube link. Admins (`players.list`, `manage`) also record the Onboarding Sheet row and mark an unknown payment checked. Notices sit under their button.
 */
export function ShortlistAdminCard({ contactId, data, manage }: { contactId: string; data: AdminShortlist; manage: boolean }) {
  const router = useRouter();
  const [row, setRow] = useState(data.number?.sheetRow ? String(data.number.sheetRow) : ""), [busy, setBusy] = useState("");
  const [notice, setNotice] = useState<{ at: string; tone: "error" | "success"; text: string } | null>(null);
  async function send(at: string, path: string, method: string, body: unknown, done: string) {
    setBusy(at); setNotice(null);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}/${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setNotice({ at, tone: "error", text: await failureMessage(response, "The change could not be saved. Try again.") }); return; }
      setNotice({ at, tone: "success", text: done }); router.refresh();
    } catch { setNotice({ at, tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(""); }
  }
  const noticeAt = (at: string) => (notice?.at === at ? <Alert tone={notice.tone}>{notice.text}</Alert> : null);
  const why = !data.live ? "profile not live yet" : data.paymentState === "unknown" ? "payment not checked" : "balance outstanding";
  return (
    <Card>
      <h2 className="section-title">Shortlist</h2>
      <p><StatusBadge tone={data.shortlisted ? "success" : "warning"}>{data.shortlisted ? "Shortlisted" : `Not shortlisted: ${why}`}</StatusBadge></p>
      <dl className="player-info">
        <div><dt>Payment</dt><dd>{PAYMENT_STATE_LABEL[data.paymentState]}{data.paymentState === "unknown" && data.checked ? " · checked" : ""}{data.newFlow ? "" : " (old flow)"}</dd></div>
        {(data.agreedOn || data.settleOn) && <div><dt>Balance date</dt><dd>{data.agreedOn ? agreedDueLine(data.agreedOn) : settleDateLine(data.settleOn!).replace(/^You plan/, "Player plans")}</dd></div>}
        <div><dt>{PLAYER_ID_LABEL}</dt><dd>{data.playerId ?? PLAYER_ID_PENDING}{data.number ? ` · ${sheetRowText(data.number.sheetRow)}` : ""}</dd></div>
        <div><dt>YouTube</dt><dd>{data.youtubeUrl
          ? <a className="player-link" href={data.youtubeUrl} target="_blank" rel="noopener noreferrer">Open on YouTube <Icon name="youtube-logo" size={16} /></a>
          : "Not added"}</dd></div>
      </dl>
      {manage && data.paymentState === "unknown" && !data.checked && (
        <div className="fxp-stack">
          <p className="muted">No price is on record. Check the payment outside the portal, then mark it checked so the player can be shortlisted.</p>
          <div className="fxp-row"><Button type="button" variant="secondary" loading={busy === "check"} disabled={!!busy}
            onClick={() => void send("check", "payment-check", "POST", { submissionId: data.submissionId }, "Payment marked checked.")}>Payment checked</Button></div>
          {noticeAt("check")}
        </div>
      )}
      {manage && data.number && (
        <div className="fxp-stack">
          <FormField label="Onboarding Sheet row" help="Optional. The row of this player in the Onboarding Sheet.">
            <Input inputMode="numeric" value={row} maxLength={4} onChange={event => setRow(event.target.value.replace(/\D/g, ""))} />
          </FormField>
          <div className="fxp-row"><Button type="button" variant="secondary" loading={busy === "row"} disabled={!!busy || !row || row === String(data.number.sheetRow ?? "")}
            onClick={() => void send("row", "player-number", "PUT", { sheetRow: Number(row) }, "Sheet row saved.")}>Save sheet row</Button></div>
          {noticeAt("row")}
        </div>
      )}
    </Card>
  );
}
