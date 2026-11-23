"use client";
import { useState } from "react";
import Link from "next/link";
import { Alert, Button, ButtonGroup, Card, ButtonGroupItem, ButtonGroupLink, buttonClass, Icon, ProgressStepsDisclosure, ReasonModal, SegmentedControl, StatusBadge, UploadDropzone } from "@fxp/design-system";
import { CV_ACCEPT, CV_MESSAGES, CV_NOTE_MAX, CV_OWN_FILE, CV_PROMPT, CV_STATUS_LABEL, CV_STATUS_TONE, CV_TYPE_LABEL, checkCvFile, cvNoFileNotice } from "@/lib/cv";
import type { CvStatus, PlayerCv } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { MAX_RECEIPT_BYTES } from "@/lib/receipt";
import { cvProgress } from "@/lib/cv-progress";
import { pdfModalLinkProps } from "@/lib/cv-opened";
import { CvPdfModal, CvPdfThumbnail } from "./cv-pdf-modal";
import { CvSteps } from "./cv-steps";
import { CvAnswersForm } from "./cv-answers-form";

const FILE_ROUTE = CV_OWN_FILE;

type Step = "start" | "choose";
type Mode = "own" | "form";
const CV_MODES = [{ value: "own", label: "Upload my own CV" }, { value: "form", label: "Create one with us" }] as const;

/** A button-styled link that opens the player's own CV in the PDF modal (plan 0104); a modifier click or middle click still opens a new tab. */
function PdfLink({ onOpen, children, variant = "secondary", className, href = FILE_ROUTE }: { onOpen: () => void; children: React.ReactNode; variant?: "primary" | "secondary"; className?: string; href?: string }) {
  return <a className={buttonClass({ variant, className })} href={href} {...pdfModalLinkProps(onOpen)}><Icon name="file-pdf" size={16} /> {children}</a>;
}

/** The PDF upload box of the player's card and of CV Review. A refused file goes to `onRefused`, so its reason shows with the form's other notices under the button. */
export function CvDropzone({ id, label, files, onFiles, onRefused, disabled }: { id: string; label: string; files: File[]; onFiles: (files: File[]) => void; onRefused: (message: string) => void; disabled?: boolean }) {
  return <UploadDropzone id={id} label={label} accept={CV_ACCEPT} typeLabel={CV_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES} prompt={CV_PROMPT} help="One PDF file, up to 10 MB." value={files} onChange={onFiles} onReject={onRefused} singleFileName disabled={disabled} />;
}

/**
 * The player's CV card on the Assets tab (plan 0075). Every move is the server's to allow; this only offers the buttons for the current status. `onChanged` fetches the page's data again, so the status, Next Action and the frame all come from the server.
 * An old GHL link stays beside the flow until a new CV is approved (decision 7). Notices sit under the button that triggers them.
 */
/** Issue #164: Create CV with us is the portal form (`CvAnswersForm`), not the GHL form. A portal CV in For Revision shows the note and "Edit your answers"; a legacy one shows the note only. */
/** Plan 0113: under Open CV of an approved CV, so the player knows partners see it only once the team checked it. */
export const CV_PARTNER_HINT = "Clubs can open this link after the FUTXPERFORM team checks your CV.";

export function CvCard({ cv, oldLink, publicLink = "", onChanged }: { cv: PlayerCv | null; oldLink: string; /** The approved CV's public link, copied from the PDF modal. */ publicLink?: string; onChanged?: () => void }) {
  const status: CvStatus = cv?.status ?? "not_started", replacing = !cv && Boolean(oldLink);
  const [step, setStep] = useState<Step>(status === "own_failed" ? "choose" : replacing ? "start" : "choose");
  const [pdfOpen, setPdfOpen] = useState(false), openPdf = () => setPdfOpen(true);
  const [mode, setMode] = useState<Mode>(status === "form_sent" ? "form" : "own");
  // Issue #164: the PDF the player is shown in Sent to Player; the decision and the file link carry it, so a replaced PDF is a 409.
  const shownFile = status === "ready_for_player" && cv?.pdfRef ? `${FILE_ROUTE}?ref=${cv.pdfRef}` : FILE_ROUTE;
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
  /** Picking the form records the choice once (the admin's queue lists the player); going back to upload needs no call. */
  async function pick(next: Mode) {
    setError("");
    if (next === "form" && status !== "form_sent" && !(await chooseForm())) return;
    setMode(next);
  }
  async function upload() {
    const file = files[0];
    if (!file) { setError(current => cvNoFileNotice(current, CV_MESSAGES.missing)); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    const body = new FormData();
    body.append("file", file);
    if (await send("/api/player/cv/upload", { body }, "Your CV could not be uploaded.")) setFiles([]);
  }
  const decision = (body: Record<string, unknown>, setFailure?: (message: string) => void) => send("/api/player/cv/decision", { headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, pdfRef: cv?.pdfRef }) }, "Your answer could not be saved.", setFailure);

  const needsChoice = status === "not_started" || status === "own_failed";
  return (
    // Issue #171 (owner): one card, full width and left aligned: the CV progress as its flush head, then the work for the player.
    <div className="cv-card--player">
      <Card className="cv-card__main">
      <ProgressStepsDisclosure className="cv-card__progress" flush="head" orientation="vertical" label="CV progress" {...cvProgress(status, cv?.source ?? "own", "player")} />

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

      {(needsChoice || status === "form_sent") && step !== "start" && (
        <div className="cv-choice">
          <div className="cv-choice__switch">
            <SegmentedControl label="How to add your CV" clearable={false} disabled={busy} options={CV_MODES} value={mode} onChange={next => { if (next) void pick(next); }} />
          </div>
          {mode === "own" && (
            <>
              <p className="cv-card__text">{status === "own_failed" ? "Upload your CV again as one PDF." : "Partners see this CV. Upload one ready-to-send PDF with your details, clubs and contacts."}</p>
              <CvDropzone id="cv-file" label="Your CV (PDF)" files={files} onFiles={next => { setFiles(next); setError(""); }} onRefused={message => { setFiles([]); setError(message); }} disabled={busy} />
              <div className="cv-card__actions"><Button type="button" loading={busy} onClick={upload} icon="upload">Upload</Button></div>
            </>
          )}
          {mode === "form" && status === "form_sent" && (
            <CvAnswersForm onSubmitted={onChanged} intro="Fill in your details and send them to the team. We make your CV from your answers, then you review it here." />
          )}
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}

      {status === "own_check" && <p className="cv-card__text">We are doing a quick check of the CV you uploaded. We will let you know if it needs a change.</p>}

      {status === "for_review" && <p className="cv-card__text">The team is preparing your CV. We will email you when it is ready to review.</p>}

      {status === "revision_requested" && (cv?.portalFlow
        ? (
          <>
            <p className="cv-card__text">You asked for this change. Edit your answers, then send them to the team again.</p>
            {cv.note && <p className="cv-card__note">{cv.note}</p>}
            <h3 className="section-title">Edit your answers</h3>
            <CvAnswersForm onSubmitted={onChanged} />
          </>
        )
        : (
          <>
            <p className="cv-card__text">The team is working on the change you asked for. We will email you when it is ready to review.</p>
            {cv?.note && <p className="cv-card__note">{cv.note}</p>}
          </>
        ))}

      {status === "ready_for_player" && (
        <>
          <p className="cv-card__text">Your CV is ready. Have a look, then approve it or ask for a change.</p>
          <PdfLink onOpen={openPdf} className="cv-card__open" href={shownFile}>Open my CV</PdfLink>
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
        <>
          <div className="cv-card__actions"><PdfLink onOpen={openPdf} variant="primary">Open CV</PdfLink></div>
          <p className="cv-card__text">{CV_PARTNER_HINT}</p>
        </>
      )}

      {cv?.hasFile && (status === "own_check" || status === "own_failed" || status === "revision_requested") && (
        <div className="cv-card__pdf"><CvPdfThumbnail src={FILE_ROUTE} label={status === "own_check" ? "The CV you uploaded" : "Previous version"} onOpen={openPdf} /></div>
      )}
      {pdfOpen && <CvPdfModal title="Your CV" src={shownFile} copyLink={publicLink || FILE_ROUTE} downloadHref={`${FILE_ROUTE}?download=1`} zoomMenuClassName="ds-player-menu" onClose={() => setPdfOpen(false)} />}
      </Card>
    </div>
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
      {cv?.held ? <p className="cv-card__text">CV Review opens once the player's funds are received.</p> : cv?.contactId ? <Link className="player-link" href={`/cv-review/${encodeURIComponent(cv.contactId)}`}>Open in CV Review <Icon name="arrow-right" size={16} /></Link> : <p className="cv-card__text">The player has not chosen how to add a CV.</p>}
    </section>
  );
}
