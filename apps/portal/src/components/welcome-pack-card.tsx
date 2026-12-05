"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, FormField, Icon, Input, PropertyList, PropertyRow, SectionCard, ToneChip, UploadDropzone, buttonClass } from "@fxp/design-system";
import { longDateTime } from "@/lib/dates";
import { NO_PACK_TEXT, NO_PACK_TITLE, WELCOME_PACK_LABEL_MAX, WELCOME_PACK_MAX_BYTES } from "@/lib/welcome-pack";
import type { WelcomePackVersion } from "@/lib/welcome-pack";

const fileHref = (id: string, download = false) => `/api/welcome-pack/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;
const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

/**
 * Issue #307 (plan 0114): the Welcome Pack in Settings, admins only (`welcomePack.manage`; the API checks again). The current version (the newest upload) with Preview and
 * Download, the older versions, and Upload new version (a PDF of at most 10 MB and a version label). The result shows under the Upload button.
 */
export function WelcomePackCard({ initial, sectionValue }: { initial: WelcomePackVersion[]; sectionValue?: string }) {
  const [versions, setVersions] = useState(initial), [files, setFiles] = useState<File[]>([]), [label, setLabel] = useState("");
  const [message, setMessage] = useState<{ tone: "success" | "error"; text: string } | null>(null), [busy, setBusy] = useState(false);
  const current = versions[0], older = versions.slice(1);
  async function upload() {
    const file = files[0];
    if (!file) { setMessage({ tone: "error", text: "Choose a PDF file." }); return; }
    if (!label.trim()) { setMessage({ tone: "error", text: "Enter a version label, for example 1.0." }); return; }
    setBusy(true); setMessage(null);
    try {
      const form = new FormData();
      form.set("file", file); form.set("label", label.trim());
      const response = await fetch("/api/welcome-pack", { method: "POST", body: form });
      const data = await response.json().catch(() => ({})) as { versions?: WelcomePackVersion[]; error?: string };
      if (response.ok && data.versions) {
        setVersions(data.versions); setFiles([]); setLabel("");
        setMessage({ tone: "success", text: `Version ${data.versions[0]?.label ?? ""} uploaded. Welcome emails from now on carry it.` });
      } else setMessage({ tone: "error", text: data.error || "The Welcome Pack could not be uploaded. Try again." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  const badge = current
    ? <ToneChip tone="success" mono>{current.label}</ToneChip>
    : <ToneChip tone="gold">Not uploaded</ToneChip>;
  const body = (
    <div className="fxp-stack settings-welcome-pack">
      {current ? (
        <>
          <PropertyList aria-label="Current Welcome Pack" labelWidth={140}>
            <PropertyRow label="File"><span className="fxp-row"><Icon name="file-pdf" size={18} />{current.fileName} ({size(current.sizeBytes)})</span></PropertyRow>
            <PropertyRow label="Version">{current.label}</PropertyRow>
            <PropertyRow label="Uploaded">{longDateTime(current.uploadedAt)}</PropertyRow>
            <PropertyRow label="Uploaded by">{current.uploadedBy ?? "Seed"}</PropertyRow>
          </PropertyList>
          <div className="fxp-row">
            <a className={buttonClass({ variant: "secondary", size: "small" })} href={fileHref(current.id)} target="_blank" rel="noopener">Preview</a>
            <a className={buttonClass({ variant: "secondary", size: "small" })} href={fileHref(current.id, true)}>Download</a>
          </div>
        </>
      ) : <Alert tone="warning" title={NO_PACK_TITLE}>{NO_PACK_TEXT}</Alert>}
      {older.length > 0 && (
        <details>
          <summary>Older versions ({older.length})</summary>
          <ul className="fxp-stack">
            {older.map(version => (
              <li key={version.id}>
                Version {version.label} · {longDateTime(version.uploadedAt)} · {version.uploadedBy ?? "Seed"} · <a href={fileHref(version.id)} target="_blank" rel="noopener">Preview</a> · <a href={fileHref(version.id, true)}>Download</a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <h3 className="settings-subheading">Upload new version</h3>
      <UploadDropzone label="Welcome Pack PDF" accept="application/pdf,.pdf" typeLabel="PDF file" maxBytes={WELCOME_PACK_MAX_BYTES} help="PDF · Up to 10 MB" prompt="Drag the PDF here, or choose a file" value={files} onChange={setFiles} disabled={busy} singleFileName />
      <FormField label="Version label" help="For example 1.0 or 1.1. Up to 40 characters.">
        <Input name="welcomePackLabel" value={label} maxLength={WELCOME_PACK_LABEL_MAX} placeholder="e.g. 1.0 or 1.1" autoComplete="off" disabled={busy} onChange={event => setLabel(event.target.value)} />
      </FormField>
      <ActionStack notice={message ? <Alert tone={message.tone} title={message.tone === "error" ? "Not uploaded" : "Uploaded"}>{message.text}</Alert> : undefined}>
        <Button type="button" variant="secondary" disabled={busy || !files.length || !label.trim()} onClick={() => void upload()}><Icon name="upload" size={18} />Upload new version</Button>
      </ActionStack>
    </div>
  );
  if (sectionValue) {
    return (
      <SectionCard
        id="settings-welcome-pack"
        value={sectionValue}
        className="welcome-pack-card"
        title="Welcome Pack"
        badge={badge}
        description="PDF attached to welcome emails after Funds received."
      >
        {body}
      </SectionCard>
    );
  }
  return (
    <Card className="welcome-pack-card">
      <h2>Welcome Pack</h2>
      <p className="muted">PDF attached to welcome emails after Funds received.</p>
      {body}
    </Card>
  );
}
