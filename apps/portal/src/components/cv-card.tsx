"use client";
import { useState } from "react";
import Link from "next/link";
import { Alert, Button, ButtonGroup, ButtonGroupItem, ButtonGroupLink, buttonClass, EmbeddedFrame, Icon, ReasonModal, StatusBadge, UploadDropzone } from "@fxp/design-system";
import { CV_ACCEPT, CV_MESSAGES, CV_NOTE_MAX, CV_OWN_FILE, CV_PLAYER_LABEL, CV_PROMPT, CV_STATUS_LABEL, CV_STATUS_TONE, CV_TYPE_LABEL, checkCvFile, cvNoFileNotice } from "@/lib/cv";
import type { CvStatus, PlayerCv } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { MAX_RECEIPT_BYTES } from "@/lib/receipt";
import { cvProgress } from "@/lib/cv-progress";
import { pdfModalLinkProps } from "@/lib/cv-opened";
import { CvPdfModal } from "./cv-pdf-modal";
import { CvSteps } from "./cv-steps";

const FILE_ROUTE = CV_OWN_FILE;

type Step = "start" | "choose" | "own" | "upload";

/** A button-styled link to a PDF or an outside page, in a new tab. */
function OpenLink({ href, children, variant = "secondary", className }: { href: string; children: React.ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  return <a className={buttonClass({ variant, className })} href={href} target="_blank" rel="noopener noreferrer">{children} <Icon name="external-link" size={16} /></a>;
}

/** A button-styled link that opens the player's own CV in the PDF modal (plan 0104); a modifier click or middle click still opens a new tab. */
function PdfLink({ onOpen, children, variant = "secondary", className }: { onOpen: () => void; children: React.ReactNode; variant?: "primary" | "secondary"; className?: string }) {
  return <a className={buttonClass({ variant, className })} href={FILE_ROUTE} {...pdfModalLinkProps(onOpen)}><Icon name="file-pdf" size={16} /> {children}</a>;
}

/** The PDF upload box of the player's card and of CV Review. A refused file goes to `onRefused`, so its reason shows with the form's other notices under the button. */
export function CvDropzone({ id, label, files, onFiles, onRefused, disabled }: { id: string; label: string; files: File[]; onFiles: (files: File[]) => void; onRefused: (message: string) => void; disabled?: boolean }) {
  return <UploadDropzone id={id} label={label} accept={CV_ACCEPT} typeLabel={CV_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES} prompt={CV_PROMPT} help="One PDF file, up to 10 MB." value={files} onChange={onFiles} onReject={onRefused} singleFileName disabled={disabled} />;
}

/**
 * The player's CV card on the Assets tab (plan 0075). Every move is the server's to allow; this only offers the buttons for the current status. `onChanged` fetches the page's data again, so the status, Next Action and the frame all come from the server.
 * An old GHL link stays beside the flow until a new CV is approved (decision 7). Notices sit under the button that triggers them.
 */
export function CvCard({ cv, oldLink, publicLink = "", onChanged }: { cv: PlayerCv | null; oldLink: string; /** The approved CV's public link, copied from the PDF modal. */ publicLink?: string; onChanged?: () => void }) {
  const status: CvStatus = cv?.status ?? "not_started", replacing = !cv && Boolean(oldLink);
  const [step, setStep] = useState<Step>(status === "own_failed" ? "choose" : replacing ? "start" : "choose");
  const [pdfOpen, setPdfOpen] = useState(false), openPdf = () => setPdfOpen(true);
  const [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [revising, setRevising] = useState(false), [reviseError, setReviseError] = useState("");

  /** Calls a player route. The answer is ignored on success: `onChanged` reloads what the page shows. */
  async function send(path: string, init: RequestInit, fallback: string, setFailure: (message: string) => void = setError) {
    setBusy(true); setFailure("");
    try {
      const response = await fetch(path, { method: "POST", ...init });
      if (!response.ok) { setFailure(await failureMessage(response, fallback)); return false; }
      onChanged?.();
      return true;
    } catch { setFailure("Unable to connect. Please try again."); return false; }
    finally { setBusy(false); }
  }
  const chooseForm = () => send("/api/player/cv/choice", {}, "Your choice could not be saved.");
  async function upload() {
    const file = files[0];
    if (!file) { setError(current => cvNoFileNotice(current, CV_MESSAGES.missing)); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    const body = new FormData();
    body.append("file", file);
    if (await send("/api/player/cv/upload", { body }, "Your CV could not be uploaded.")) setFiles([]);
  }
  const decision = (body: unknown, setFailure?: (message: string) => void) => send("/api/player/cv/decision", { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, "Your answer could not be saved.", setFailure);

  const needsChoice = status === "not_started" || status === "own_failed";
  return (
    <section className="cv-card" aria-labelledby="cv-card-title">
      <div className="cv-card__head">
        <h3 id="cv-card-title">Your CV</h3>
        {cv && <StatusBadge tone={CV_STATUS_TONE[status]}>{CV_PLAYER_LABEL[status]}</StatusBadge>}
      </div>
      <CvSteps bare progress={cvProgress(status, cv?.source ?? "own", "player")} />

      {oldLink && status !== "approved" && (
        <div className="cv-card__actions">
          <span className="cv-card__text">Your current CV</span>
          <ButtonGroup label="Current CV">
            <ButtonGroupLink href={oldLink} target="_blank" rel="noopener noreferrer">Open CV <Icon name="external-link" size={16} /></ButtonGroupLink>
            {replacing && step === "start" && <ButtonGroupItem onClick={() => setStep("choose")}>Replace my CV</ButtonGroupItem>}
          </ButtonGroup>
        </div>
      )}

      {status === "own_failed" && cv?.note && <><p className="cv-card__text">The team checked your CV and left you this note.</p><p className="cv-card__note">{cv.note}</p></>}

      {needsChoice && step === "choose" && (
        <>
          <p className="cv-card__text">{status === "own_failed" ? "Upload it again, or create one with us." : "Upload your own CV, or create one with us."}</p>
          <div className="cv-card__actions">
            <Button type="button" onClick={() => { setError(""); setStep(status === "own_failed" ? "upload" : "own"); }} icon="upload">{status === "own_failed" ? "Upload my CV again" : "Upload my own CV"}</Button>
            <Button type="button" variant="secondary" loading={busy} onClick={chooseForm}>Create one with us</Button>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </>
      )}

      {needsChoice && step === "own" && (
        <>
          <p className="cv-card__text">Partners will see the CV you upload, so it needs to be ready to send: one PDF with your details, clubs and contact information.</p>
          <div className="cv-card__actions">
            <Button type="button" onClick={() => { setError(""); setStep("upload"); }}>Continue</Button>
            <Button type="button" variant="secondary" loading={busy} onClick={chooseForm}>Create one with us instead</Button>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </>
      )}

      {needsChoice && step === "upload" && (
        <>
          <CvDropzone id="cv-file" label="Your CV (PDF)" files={files} onFiles={next => { setFiles(next); setError(""); }} onRefused={message => { setFiles([]); setError(message); }} disabled={busy} />
          <div className="cv-card__actions">
            <Button type="button" loading={busy} onClick={upload}>Upload</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setError(""); setStep("choose"); }}>Back</Button>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
        </>
      )}

      {status === "own_check" && <p className="cv-card__text">We are doing a quick check of the CV you uploaded. We will let you know if it needs a change.</p>}

      {status === "form_sent" && (cv?.formUrl
        ? (
          <>
            <p className="cv-card__text">Fill in the CV form here. The team prepares your CV from it.</p>
            <EmbeddedFrame src={cv.formUrl} title="CV form" />
            <OpenLink href={cv.formUrl} className="cv-card__open">Open the form in a new tab</OpenLink>
          </>
        )
        : <Alert tone="warning" title="CV form unavailable">Try again later, or contact the FutXPerform team.</Alert>)}

      {status === "for_review" && <p className="cv-card__text">The team is preparing your CV. We will email you when it is ready to review.</p>}

      {status === "revision_requested" && (
        <>
          <p className="cv-card__text">The team is working on the change you asked for. We will email you when it is ready to review.</p>
          {cv?.note && <p className="cv-card__note">{cv.note}</p>}
        </>
      )}

      {status === "ready_for_player" && (
        <>
          <p className="cv-card__text">Your CV is ready. Have a look, then approve it or ask for a change.</p>
          <PdfLink onOpen={openPdf} className="cv-card__open">Open my CV</PdfLink>
          <div className="cv-card__actions">
            <Button type="button" loading={busy} onClick={() => decision({ action: "approve" })} icon="check-circle">Approve</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => { setReviseError(""); setRevising(true); }} icon="edit">Ask for a change</Button>
          </div>
          {error && <Alert tone="error">{error}</Alert>}
          {revising && <ReasonModal open title="Ask for a change" label="What should change?" placeholder="Say what should be different in your CV." maxLength={CV_NOTE_MAX} confirmLabel="Send" busy={busy} error={reviseError}
            onClose={() => setRevising(false)} onSubmit={note => { void decision({ action: "revise", note }, setReviseError).then(done => { if (done) setRevising(false); }); }} />}
        </>
      )}

      {status === "approved" && (
        <div className="cv-card__actions"><PdfLink onOpen={openPdf} variant="primary">Open CV</PdfLink></div>
      )}

      {cv?.hasFile && (status === "own_check" || status === "own_failed" || status === "revision_requested") && (
        <dl className="cv-card__pdf"><dt>PDF</dt><dd><a className="player-link" href={FILE_ROUTE} {...pdfModalLinkProps(openPdf)}><Icon name="file-pdf" size={16} /> {status === "own_check" ? "The CV you uploaded" : "Previous version"}</a></dd></dl>
      )}
      {pdfOpen && <CvPdfModal title="Your CV" src={FILE_ROUTE} copyLink={publicLink || FILE_ROUTE} onClose={() => setPdfOpen(false)} />}
    </section>
  );
}

/** What an admin sees on the Assets tab: where the CV stands, and the way to CV Review, where the actions are. */
export function CvAdminSummary({ cv }: { cv: PlayerCv | null }) {
  return (
    <section className="cv-card cv-card--flat" aria-labelledby="cv-admin-title">
      <div className="cv-card__head">
        <h3 id="cv-admin-title">CV workflow</h3>
        <StatusBadge tone={CV_STATUS_TONE[cv?.status ?? "not_started"]}>{CV_STATUS_LABEL[cv?.status ?? "not_started"]}</StatusBadge>
      </div>
      <CvSteps bare progress={cvProgress(cv?.status ?? "not_started", cv?.source ?? "own", "admin")} />
      {cv?.contactId ? <Link className="player-link" href={`/cv-review/${encodeURIComponent(cv.contactId)}`}>Open in CV Review <Icon name="arrow-right" size={16} /></Link> : <p className="cv-card__text">The player has not chosen how to add a CV.</p>}
    </section>
  );
}
