"use client";
import { useState } from "react";
import dynamic from "next/dynamic";
import { Alert, Button, Card, Modal } from "@fxp/design-system";
import { PARTNER_JPEG_QUALITY, candidateNotice, partnerScale, publishedNotice } from "@/lib/cv-redact";
import type { PartnerSection } from "@/lib/cv-redact";
import { checkCvFile, cvNoFileNotice } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { CvDropzone } from "./cv-card";

/** The review modal uses pdf.js: browser only, loaded when it first opens. */
const CvPartnerReview = dynamic(() => import("./cv-partner-review").then(module => module.CvPartnerReview), { ssr: false });

export const PREPARE_FAILED = "The partner copy could not be prepared. Try again.";
export const UPLOAD_COPY_HELP = "The same CV with the phone number, email and home address blacked out. One PDF file, up to 10 MB. You review it before clubs can see it.";

/**
 * CV Review's "Partner copy" section of an approved CV (plan 0113). Partners see a CV only after an admin prepared an image-only copy of the redacted pages, reviewed every page of
 * the stored copy and confirmed it clean. Each admin prepares their own copy. Calls `onChange` (router.refresh) after an action.
 * Issue #742: when no copy could be made, or it was not clean, the admin uploads one they blacked out themselves; it is prepared, reviewed and confirmed the same way.
 */
export function CvPartnerCopy({ contactId, section, onChange }: { contactId: string; section: PartnerSection; onChange: () => void }) {
  const id = encodeURIComponent(contactId), base = `/api/cv-review/${id}`, { published, candidate } = section;
  const [preparing, setPreparing] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const [review, setReview] = useState<null | { key: string; sha256: string; stem?: string; rejectBody?: Record<string, unknown> }>(null);
  const [files, setFiles] = useState<File[]>([]), [uploading, setUploading] = useState(false);
  const notice = candidateNotice(section);

  /** Renders every page of the redacted copy in the browser, uploads them as JPEGs and opens the review of the stored partner copy. */
  async function prepare() {
    if (!candidate?.sha256) return;
    setPreparing(true); setError("");
    try {
      const { renderPdfPages } = await import("@fxp/design-system/pdf");
      const { canvases } = await renderPdfPages(`${base}/redacted?stem=${encodeURIComponent(candidate.stem)}`, page => partnerScale(page.width, page.height));
      const body = new FormData();
      body.append("stem", candidate.stem); body.append("sha256", candidate.sha256);
      for (const [index, canvas] of canvases.entries()) {
        const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/jpeg", PARTNER_JPEG_QUALITY));
        if (!blob) throw new Error("encode");
        body.append("pages", new File([blob], `page-${index + 1}.jpg`, { type: "image/jpeg" }));
      }
      const response = await fetch(`${base}/redaction/prepare`, { method: "POST", body });
      if (!response.ok) { setError(await failureMessage(response, PREPARE_FAILED)); return; }
      const copy = await response.json() as { key: string; sha256: string };
      setReview({ key: copy.key, sha256: copy.sha256, stem: candidate.stem });
    } catch { setError(PREPARE_FAILED); } finally { setPreparing(false); }
  }

  async function upload() {
    const file = files[0];
    if (!file) { setError(current => cvNoFileNotice(current, "Choose the partner copy as a PDF file.")); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    setUploading(true); setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch(`${base}/redaction/upload`, { method: "POST", body });
      if (!response.ok) { setError(await failureMessage(response, "The partner copy could not be uploaded. Try again.")); return; }
      setFiles([]);
      onChange();
    } catch { setError("Unable to connect. Please try again."); } finally { setUploading(false); }
  }

  async function reject(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${base}/redaction/reject`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This did not work. Reload the page and try again.")); return; }
      onChange();
    } catch { setError("Unable to connect. Please try again."); } finally { setBusy(false); }
  }

  const done = () => { setReview(null); onChange(); };
  return (
    <Card>
      <h2 className="section-title">Partner copy</h2>
      <div className="fxp-stack">
        {published && (
          <>
            <Alert tone="success">{publishedNotice(published)}</Alert>
            <div className="cv-card__actions">
              <Button type="button" variant="secondary" icon="file-pdf" onClick={() => setReview({ key: published.key, sha256: published.sha256, rejectBody: { target: "published", confirmationId: published.confirmationId } })}>View published copy</Button>
              <Button type="button" variant="secondary" disabled={busy} onClick={() => void reject({ target: "published", confirmationId: published.confirmationId })}>Not clean</Button>
            </div>
          </>
        )}
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {candidate?.state === "ready" && (
          <div className="cv-card__actions">
            {candidate.prepared
              ? <Button type="button" icon="eye" disabled={busy} onClick={() => setReview({ key: candidate.prepared!.key, sha256: candidate.prepared!.sha256, stem: candidate.stem })}>Review partner copy</Button>
              : <Button type="button" icon="file-pdf" loading={preparing} disabled={busy || !candidate.sha256} onClick={() => void prepare()}>Prepare partner copy</Button>}
            <Button type="button" variant="secondary" disabled={busy || preparing} onClick={() => void reject({ target: "candidate", stem: candidate.stem })}>Not clean</Button>
          </div>
        )}
        {candidate?.state === "failed" && (
          <>
            <CvDropzone id="cv-partner-upload" label="Your own partner copy" help={UPLOAD_COPY_HELP} files={files} onFiles={next => { setError(""); setFiles(next); }} onRefused={setError} disabled={busy || uploading} />
            <div className="cv-card__actions"><Button type="button" icon="upload" loading={uploading} disabled={busy || uploading} onClick={() => void upload()}>Upload partner copy</Button></div>
          </>
        )}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      {preparing && <Modal open onClose={() => undefined} title="Preparing the partner copy"><p className="cv-card__text" role="status">Drawing each page and storing the copy. Keep this page open.</p></Modal>}
      {review && <CvPartnerReview contactId={contactId} copyKey={review.key} sha256={review.sha256} stem={review.stem} expectedConfirmationId={section.pointerConfirmationId ?? null}
        rejectBody={review.rejectBody} onClose={() => { setReview(null); onChange(); }} onConfirmed={done} onRejected={done} />}
    </Card>
  );
}
