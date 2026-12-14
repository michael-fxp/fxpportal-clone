"use client";
import { useState } from "react";
import { ActionGroup, Alert, Button, Card } from "@fxp/design-system";
import { LazyConfirmModal } from "./lazy-confirm-modal";
import { playerDate } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import { PRIVACY_COPY, PRIVACY_PATH, exportFileName } from "@/lib/privacy";

const DOWNLOAD_PROBLEM = "Your data could not be downloaded. Try again.";

/**
 * Issue #279: the player's "Your data" card in Settings. The Privacy Policy link, "Download my data" (the player's own JSON from GET /api/player/privacy/export, saved as a file)
 * and "Ask to delete my account" (one open request; after it the card says the request was sent). Nothing is deleted from here: the team anonymises by hand.
 */
export function PrivacySettingsCard({ requestedAt: initialRequestedAt }: { requestedAt: string | null }) {
  const [requestedAt, setRequestedAt] = useState(initialRequestedAt);
  const [downloading, setDownloading] = useState(false), [downloadError, setDownloadError] = useState("");
  const [confirming, setConfirming] = useState(false), [sending, setSending] = useState(false), [sendError, setSendError] = useState("");

  async function download() {
    setDownloading(true); setDownloadError("");
    try {
      const response = await fetch("/api/player/privacy/export", { cache: "no-store" });
      if (!response.ok) { setDownloadError(await failureMessage(response, DOWNLOAD_PROBLEM)); return; }
      const url = URL.createObjectURL(await response.blob()), link = document.createElement("a");
      link.href = url; link.download = exportFileName(new Date().toISOString());
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setDownloadError("Unable to connect. Please try again."); }
    finally { setDownloading(false); }
  }

  async function ask() {
    setSending(true); setSendError("");
    try {
      const response = await fetch("/api/player/privacy/deletion", { method: "POST" });
      if (!response.ok) { setSendError(await failureMessage(response, PRIVACY_COPY.deleteFailed)); return; }
      setRequestedAt((await response.json() as { requestedAt: string }).requestedAt);
      setConfirming(false);
    } catch { setSendError("Unable to connect. Please try again."); }
    finally { setSending(false); }
  }

  return (
    <Card className="settings-privacy-card">
      <h2 id="privacy-title">{PRIVACY_COPY.settingsTitle}</h2>
      <p className="muted">{PRIVACY_COPY.settingsLine} <a className="link" href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">{PRIVACY_COPY.policyLink}</a></p>
      <div className="fxp-stack">
        <p className="field-help">{PRIVACY_COPY.downloadHelp}</p>
        <ActionGroup label={PRIVACY_COPY.settingsTitle}>
          <Button type="button" variant="secondary" icon="download" loading={downloading} onClick={() => void download()}>{PRIVACY_COPY.download}</Button>
          {!requestedAt && <Button type="button" variant="secondary" icon="trash" onClick={() => { setSendError(""); setConfirming(true); }}>{PRIVACY_COPY.deleteButton}</Button>}
        </ActionGroup>
        {downloadError && <Alert tone="error">{downloadError}</Alert>}
        {requestedAt && <Alert tone="info" title={PRIVACY_COPY.deleteSent}>{PRIVACY_COPY.deleteSentLine(playerDate(requestedAt))}</Alert>}
      </div>
      {confirming && <LazyConfirmModal open tone="danger" title={PRIVACY_COPY.deleteConfirmTitle} description={PRIVACY_COPY.deleteConfirmBody} confirmLabel={PRIVACY_COPY.deleteConfirm}
        busy={sending} error={sendError} onConfirm={() => void ask()} onClose={() => setConfirming(false)} />}
    </Card>
  );
}
