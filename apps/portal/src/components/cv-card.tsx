"use client";
import { useState } from "react";
import { NavLink } from "./nav-link";
import { Alert, Button, ButtonGroup, Card, ButtonGroupItem, ButtonGroupLink, buttonClass, Icon, ReasonModal, StatusBadge, UploadDropzone } from "@fxp/design-system";
import { CV_ACCEPT, CV_NOTE_MAX, CV_OWN_FILE, CV_PROMPT, CV_STATUS_LABEL, CV_STATUS_TONE, CV_TYPE_LABEL, cvAwaitsPlayer, cvCan, cvFlow } from "@/lib/cv";
import type { CvAction, CvStatus, PlayerCv } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { PLAYER_TEAM_HREF } from "@/lib/messages";
import { MAX_RECEIPT_BYTES } from "@/lib/receipt";
import { cvProgress } from "@/lib/cv-progress";
import { pdfModalLinkProps } from "@/lib/cv-opened";
import { CvPdfModal, CvPdfThumbnail } from "./cv-pdf-modal";
import { CvSteps } from "./cv-steps";
import { CvAnswersForm } from "./cv-answers-form";
import { WithdrawButton } from "./withdraw-button";
import { CV_DELETE_CONFIRM, cvDeletable } from "@/lib/withdrawals";

const FILE_ROUTE = CV_OWN_FILE;

type Step = "start" | "choose";

/** The statuses in which the card shows the CV form (issue #653: the CV lifecycle table). */
export function cvFormOpen(cv: PlayerCv | null): boolean {
  const status: CvStatus = cv?.status ?? "not_started", flow = cvFlow(cv?.portalFlow);
  return cvCan("player", status, flow, "start_form") || cvCan("player", status, flow, "send_to_team");
}

/** A button-styled link that opens the player's own CV in the PDF modal (plan 0104); a modifier click or middle click still opens a new tab. */
function PdfLink({ onOpen, children, variant = "secondary", className, href = FILE_ROUTE }: { onOpen: () => void; children: React.ReactNode; variant?: "primary" | "secondary"; className?: string; href?: string }) {
  return <a className={buttonClass({ variant, className })} href={href} {...pdfModalLinkProps(onOpen)}><Icon name="file-pdf" size={16} /> {children}</a>;
}

/** The PDF upload box of the player's card and of CV Review. A refused file goes to `onRefused`, so its reason shows with the form's other notices under the button. */
export function CvDropzone({ id, label, help = "One PDF file, up to 10 MB.", files, onFiles, onRefused, disabled }: { id: string; label: string; help?: string; files: File[]; onFiles: (files: File[]) => void; onRefused: (message: string) => void; disabled?: boolean }) {
  return <UploadDropzone id={id} label={label} accept={CV_ACCEPT} typeLabel={CV_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES} prompt={CV_PROMPT} help={help} value={files} onChange={onFiles} onReject={onRefused} singleFileName disabled={disabled} />;
}

/**
 * The player's CV card on the Assets tab (plan 0075). Every move is the server's to allow; this only offers the buttons for the current status. `onChanged` fetches the page's data again, so the status, Next Action and the frame all come from the server.
 * An old GHL link stays beside the flow until a new CV is approved (decision 7). Notices sit under the button that triggers them.
 */
/** Issue #164: Create CV with us is the portal form (`CvAnswersForm`), not the GHL form. In For Revision (issue #654, either kind of CV) the card shows the note and that the team is updating the CV. */
/** Plan 0113: under Open CV of an approved CV, so the player knows partners see it only once the team checked it. */
export const CV_PARTNER_HINT = "Clubs can open this link after the FUTXPERFORM team checks your CV.";

export function CvCard({ cv, oldLink, publicLink = "", onChanged }: { cv: PlayerCv | null; oldLink: string; /** The approved CV's public link, copied from the PDF modal. */ publicLink?: string; onChanged?: () => void }) {
  const status: CvStatus = cv?.status ?? "not_started", replacing = !cv && Boolean(oldLink);
  const [step, setStep] = useState<Step>(status === "own_failed" ? "choose" : replacing ? "start" : "choose");
  const [pdfOpen, setPdfOpen] = useState(false), openPdf = () => setPdfOpen(true);
  // Issue #164: the PDF the player is shown in Sent to Player; the decision and the file link carry it, so a replaced PDF is a 409.
  const shownFile = status === "ready_for_player" && cv?.pdfRef ? `${FILE_ROUTE}?ref=${cv.pdfRef}` : FILE_ROUTE;
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [revising, setRevising] = useState(false), [reviseError, setReviseError] = useState("");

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
  const decision = (body: Record<string, unknown>, setFailure?: (message: string) => void) => send("/api/player/cv/decision", { headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, pdfRef: cv?.pdfRef }) }, "Your answer could not be saved.", setFailure);

  // Issue #653: which buttons and which form the card shows come from the CV lifecycle table (`CV_RULES`); the words stay with the status.
  const can = (action: CvAction) => cvCan("player", status, cvFlow(cv?.portalFlow), action), formOpen = cvFormOpen(cv);
  return (
    // Issue #171 (owner): one card, full width and left aligned, the work for the player. Issue #368: no CV progress here; the journey tracker shows where the CV is.
    <div className="cv-card--player">
      <Card className="cv-card__main">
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

      {/* Issue #654: a change request is a note; there is no form and no "send again" in For Revision. A change the player asked for is the team's work. One the team asked for is the player's to answer: reply in Messages. */}
      {status === "revision_requested" && (
        <>
          <p className="cv-card__text">{cvAwaitsPlayer(status, cv?.revisionBy) ? "The team asked you for a change to your CV." : "The team is updating your CV."}</p>
          {cv?.note && <p className="cv-card__note">{cv.note}</p>}
          {cvAwaitsPlayer(status, cv?.revisionBy) && (
            <>
              <p className="cv-card__text">Reply to the team in Messages with what to change. The team updates your CV, then you review it.</p>
              <div className="cv-card__actions"><NavLink className={buttonClass({ variant: "primary" })} href={PLAYER_TEAM_HREF}><Icon name="messages" size={16} /> Reply to the team</NavLink></div>
            </>
          )}
        </>
      )}

      {formOpen && step !== "start" && (
        <div className="cv-choice">
          {/* Issue #235: a new CV starts with "Upload my CV" or "Start blank"; the upload only prefills this form. */}
          <CvAnswersForm onSubmitted={onChanged} startChoice={can("start_form")} intro="Fill in your details on the FUTXPERFORM CV form. We generate your FXP-branded CV from your answers and review it for accuracy." />
          {error && <Alert tone="error">{error}</Alert>}
        </div>
      )}

      {status === "own_check" && <p className="cv-card__text">We are doing a quick check of the CV you uploaded. We will let you know if it needs a change.</p>}

      {status === "for_review" && (
        <>
          <p className="cv-card__text">Your FUTXPERFORM CV has been generated and sent to the team for a final accuracy check.</p>
          {cv?.hasFile && <div className="cv-card__actions"><PdfLink onOpen={openPdf}>Preview my CV</PdfLink></div>}
        </>
      )}

      {status === "ready_for_player" && (
        <>
          <p className="cv-card__text">Your CV is ready. Have a look, then approve it or ask for a change.</p>
          <PdfLink onOpen={openPdf} className="cv-card__open" href={shownFile}>Open my CV</PdfLink>
          <div className="cv-card__actions">
            {can("approve") && <Button type="button" loading={busy} onClick={() => decision({ action: "approve" })} icon="check-circle">Approve</Button>}
            {can("ask_change") && <Button type="button" variant="secondary" disabled={busy} onClick={() => { setReviseError(""); setRevising(true); }} icon="edit">Ask for a change</Button>}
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
      {/* Issue #163: an own CV the team has not passed can be deleted, then the player starts again from "Add your CV". */}
      {cvDeletable(cv) && cv?.fileId && (
        <div className="cv-card__actions">
          <WithdrawButton path="/api/player/cv" body={{ fileId: cv.fileId }} label="Delete CV" confirm={CV_DELETE_CONFIRM} onDone={onChanged} />
        </div>
      )}
      {pdfOpen && <CvPdfModal title="Your CV" src={shownFile} copyLink={publicLink || FILE_ROUTE} downloadHref={`${FILE_ROUTE}?download=1`} zoomMenuClassName="ds-player-menu" onClose={() => setPdfOpen(false)} />}
      </Card>
    </div>
  );
}

/** What an admin sees on the Assets tab: where the CV stands, and the way to CV Review, where the actions are. */
/** `contactId` (issue #488): with no CV record, a link to CV Review's Attach approved CV for this player. `removed` (issue #727): the player was anonymised, so there is nothing to do. */
export function CvAdminSummary({ cv, contactId, removed }: { cv: PlayerCv | null; contactId?: string; removed?: boolean }) {
  if (removed) return (
    <section className="cv-card cv-card--flat" aria-labelledby="cv-admin-title">
      <div className="cv-card__head">
        <h3 id="cv-admin-title">CV workflow</h3>
        <StatusBadge tone="neutral">Removed</StatusBadge>
      </div>
      <p className="cv-card__text">The CV was removed when this player was anonymised.</p>
    </section>
  );
  return (
    <section className="cv-card cv-card--flat" aria-labelledby="cv-admin-title">
      <div className="cv-card__head">
        <h3 id="cv-admin-title">CV workflow</h3>
        <StatusBadge tone={CV_STATUS_TONE[cv?.status ?? "not_started"]}>{CV_STATUS_LABEL[cv?.status ?? "not_started"]}</StatusBadge>
      </div>
      <CvSteps bare progress={cvProgress(cv?.status ?? "not_started", cv?.source ?? "own", "admin")} />
      {cv?.held ? <p className="cv-card__text">CV Review opens once the player's payment proof and invoice details are in.</p> : cv?.contactId ? <NavLink className="player-link" href={`/cv-review/${encodeURIComponent(cv.contactId)}`}>Open in CV Review <Icon name="arrow-right" size={16} /></NavLink> : <><p className="cv-card__text">The player has not chosen how to add a CV.</p>{contactId && <NavLink className="player-link" href={`/cv-review/${encodeURIComponent(contactId)}`}>Attach approved CV <Icon name="arrow-right" size={16} /></NavLink>}</>}
    </section>
  );
}
