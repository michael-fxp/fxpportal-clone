"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert, Button, ButtonGroup, ButtonGroupItem, ButtonGroupLink, Card, ConfirmModal, FormField, Icon, Input, ReasonModal, StatusBadge, Timeline } from "@fxp/design-system";
import type { TimelineItem } from "@fxp/design-system";
import { CV_NOTE_MAX, CV_REVIEW_URL_MESSAGE, CV_STATUS_LABEL, CV_STATUS_TONE, checkCvFile, cvNoFileNotice, cvReviewFile, cvReviewUrl, publicCvPage } from "@/lib/cv";
import type { PartnerSection } from "@/lib/cv-redact";
import type { CvMailResult, CvReview } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { eventDate, relativeTime } from "@/lib/player-detail";
import { cvProgress } from "@/lib/cv-progress";
import { cvOpenedFor, cvOpenedKey, markCvOpened, pdfModalLinkProps, wasCvOpened } from "@/lib/cv-opened";
import { CvPdfModal } from "./cv-pdf-modal";
import { CvDropzone } from "./cv-card";
import { CvSteps } from "./cv-steps";
import { CvAnswersPanel } from "./cv-answers-panel";
import { CvPartnerCopy } from "./cv-partner-copy";
import { createHandoff, generatorLaunchUrl } from "@/lib/cv-generator-handoff";
import type { GeneratorEnv } from "@/lib/cv-generator-handoff";
import { useCrumbTitle } from "./crumb-title";

/** What the admin is told about the email after a move. A failed email does not undo the move. */
export const CV_MAIL_NOTICE: Record<CvMailResult, string> = {
  sent: "Saved. The player was emailed.",
  not_configured: "Saved, but email is not set up here, so the player was not emailed.",
  refused: "Saved, but this environment only emails the Resend test address, so the player was not emailed.",
  failed: "Saved, but the email could not be sent. Tell the player another way.",
};

/** The history as `Timeline` rows, newest first: admins only, so names and notes are shown. */
export const cvHistoryItems = (history: CvReview["history"], now: number): TimelineItem[] => history.map(event => ({
  id: event.id, date: eventDate(event.at), dateTime: event.at, time: relativeTime(event.at, now), tone: event.firstUpload ? "neutral" : CV_STATUS_TONE[event.to],
  title: event.firstUpload ? "First upload" : `${CV_STATUS_LABEL[event.from]} to ${CV_STATUS_LABEL[event.to]}${event.actorName ? ` by ${event.actorName}` : ""}${event.note ? `: ${event.note}` : ""}`,
}));

/** Guidance and quick reasons for failing the check (plan 0087, decision 6). The chips fill the note, which stays editable. */
export const CV_FAIL_HELP = "Say what should change. The player reads this note in the portal; the email only says a note is waiting.";
export const CV_FAIL_REASONS = [
  { label: "Not a CV", text: "The file is not a CV. Upload your CV as a PDF." },
  { label: "Blurry or cut off", text: "Some pages are blurry or cut off. Upload a clearer copy." },
  { label: "Details missing", text: "Your contact details or current club are missing. Add them and upload again." },
] as const;

/** Why Approve is disabled during the quick check, or "" when it can be pressed (plan 0087, decision 1). Client state only: the server rule is unchanged. */
export const cvApproveBlock = (hasFile: boolean, opened: boolean) => !hasFile ? "There is no PDF to check yet, so it cannot be approved. Fail the check to ask the player to upload it." : !opened ? "Open the PDF first. Approve unlocks once you have looked at it." : "";

/** One player's CV (plan 0075), admins only: name, status, CV review link, PDF, upload, actions and history. The buttons follow the status; the server allows or refuses each move. */
/** The link the PDF modal copies: an approved CV's partner page (plan 0113; its version is how many times it was approved), else the admins' file route. */
export const cvCopyLink = (review: Pick<CvReview, "contactId" | "status" | "history">) => review.status === "approved"
  ? publicCvPage(Math.max(1, review.history.filter(event => event.to === "approved").length), review.contactId)
  : cvReviewFile(review.contactId);

export function CvReviewDetail({ review, now, generatorUrl = "", generatorEnv = "production", partner = null }: { review: CvReview; now: number; /** Issue #164: CV_GENERATOR_URL, "" when unset. */ generatorUrl?: string; generatorEnv?: GeneratorEnv; /** Plan 0113: the Partner copy section of an approved CV; null hides it. */ partner?: PartnerSection | null }) {
  const router = useRouter(), id = encodeURIComponent(review.contactId), { status } = review, portal = Boolean(review.portalFlow);
  useCrumbTitle(review.playerName);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  const [files, setFiles] = useState<File[]>([]), [reviewLink, setReviewLink] = useState("");
  const [dialog, setDialog] = useState<"approve" | "fail" | null>(null), [dialogError, setDialogError] = useState(""), [openedFor, setOpenedFor] = useState<string | null>(null);
  const openedKey = cvOpenedKey(review.contactId, review.updatedAt);
  // Read after mount, not in a lazy initializer: the server renders "not opened", so reading storage during the first render would not match it (hydration mismatch).
  useEffect(() => { if (wasCvOpened(openedKey)) setOpenedFor(openedKey); }, [openedKey]);
  const opened = cvOpenedFor(openedFor, openedKey), setOpened = () => { setOpenedFor(openedKey); markCvOpened(openedKey); };
  // Plan 0104: the PDF opens in a modal. Approve unlocks when the document has loaded in it, not on the click that opens the modal. The modal has no "Open in new tab" (change 1);
  // a modifier or middle click on the Open PDF link still opens the browser's viewer in a new tab and unlocks, as before.
  const [pdfOpen, setPdfOpen] = useState(false), pdfLink = pdfModalLinkProps(() => setPdfOpen(true), setOpened);
  const fileHref = `/api/cv-review/${id}/file`, approveBlock = cvApproveBlock(review.hasFile, opened);

  /** Calls a review route. Reloads the page's data on success; the notice stays, because this component does not remount. */
  async function send(path: string, init: RequestInit, fallback: string, setFailure: (message: string) => void = setError) {
    setBusy(true); setFailure(""); setNotice(null);
    try {
      const response = await fetch(path, { method: "POST", ...init });
      if (!response.ok) { setFailure(await failureMessage(response, fallback)); return false; }
      const answer = await response.json().catch(() => ({})) as { mail?: CvMailResult };
      setNotice(answer.mail ? { text: CV_MAIL_NOTICE[answer.mail], tone: answer.mail === "sent" ? "success" : "error" } : { text: "Saved.", tone: "success" });
      router.refresh();
      return true;
    } catch { setFailure("Unable to connect. Please try again."); return false; }
    finally { setBusy(false); }
  }
  const move = (body: unknown, setFailure?: (message: string) => void) => send(`/api/cv-review/${id}/status`, { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, "The CV could not be changed.", setFailure);
  async function toReview() {
    if (cvReviewUrl(reviewLink) === undefined) { setNotice(null); setError(CV_REVIEW_URL_MESSAGE); return; }
    if (await move({ to: "for_review", ...(reviewLink.trim() ? { reviewUrl: reviewLink.trim() } : {}) })) setReviewLink("");
  }
  async function upload() {
    const file = files[0];
    setNotice(null);
    if (!file) { setError(current => cvNoFileNotice(current, "Choose the prepared CV as a PDF file.")); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    const body = new FormData();
    body.append("file", file);
    // Issue #164: a portal CV's upload names the submission this page loaded; a newer one is a 409.
    const submission = portal && review.submissionId ? `?submission=${encodeURIComponent(review.submissionId)}` : "";
    if (await send(`/api/cv-review/${id}/file${submission}`, { body }, "The PDF could not be uploaded.")) setFiles([]);
  }
  /** The action's message sits under the buttons; bring it on screen when it appears (plan 0085, the Next step card is low on a short screen). */
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error || notice) message.current?.scrollIntoView({ block: "nearest" }); }, [error, notice]);
  const closeDialog = () => { setDialog(null); setDialogError(""); };
  useEffect(() => { if (approveBlock) setDialog(current => (current === "approve" ? null : current)); }, [approveBlock]);
  const canUpload = status === "for_review" || (status === "revision_requested" && !portal);
  const [opening, setOpening] = useState(false);
  /**
   * Open CV Generator (issue #164): the tab opens synchronously on the click (a pop-up blocker allows it), then the token is fetched. `createHandoff` sends it to the tab once both the
   * token and the tab's `cv-ready` are in, in either order. The listener goes after the handoff or after 2 minutes.
   */
  async function openGenerator() {
    setError(""); setNotice(null);
    const tab = window.open(generatorLaunchUrl(generatorUrl), "_blank");
    if (!tab) { setError("The generator tab was blocked. Allow pop-ups for the portal, then try again."); return; }
    const handoff = createHandoff(tab, generatorEnv);
    const listen = (event: MessageEvent) => { if (handoff.receive(event)) stop(); };
    const stop = () => { window.removeEventListener("message", listen); clearTimeout(timer); };
    window.addEventListener("message", listen);
    const timer = setTimeout(stop, 120_000);
    setOpening(true);
    try {
      const response = await fetch(`/api/cv-review/${id}/generator-token`, { method: "POST" });
      if (!response.ok) { stop(); tab.close(); setError(await failureMessage(response, "The generator could not be opened.")); return; }
      if (handoff.setToken((await response.json() as { token: string }).token)) stop();
    } catch { stop(); tab.close(); setError("Unable to connect. Please try again."); }
    finally { setOpening(false); }
  }

  return (
    <div className="cv-review cv-review--action-first">
      <h1 className="sr-only">{review.playerName || "Unnamed player"}</h1>
      <CvSteps progress={cvProgress(status, review.source, "admin")} />
      {status === "approved" && partner && <CvPartnerCopy contactId={review.contactId} section={partner} onChange={() => router.refresh()} />}
      <Card>
        <h2 className="section-title">Next step</h2>
        <div className="fxp-stack">
          {status === "own_check" && (
            <>
              <p className="cv-card__text">{review.hasFile ? "Open the PDF, check it is a real, readable CV, then approve it or fail the check." : "The player has no PDF on file yet."}</p>
              <div className="cv-card__actions">
                <ButtonGroup label="CV check" stack>
                  {review.hasFile && <ButtonGroupLink href={fileHref} {...pdfLink} icon="file-pdf">Open PDF</ButtonGroupLink>}
                  <ButtonGroupItem disabled={busy} aria-disabled={approveBlock ? true : undefined} aria-describedby={approveBlock ? "cv-approve-block" : undefined} onClick={() => { if (!approveBlock) setDialog("approve"); }} icon="check-circle">Approve</ButtonGroupItem>
                  <ButtonGroupItem disabled={busy} onClick={() => setDialog("fail")} icon="x-circle">Fail the check</ButtonGroupItem>
                </ButtonGroup>
              </div>
              {approveBlock && <p id="cv-approve-block" className="cv-review__hint"><Icon name="lock" size={14} /> {approveBlock}</p>}
            </>
          )}
          {status === "own_failed" && <p className="cv-card__text">Waiting on the player: they upload again or choose the CV form.</p>}
          {status === "form_sent" && portal && <p className="cv-card__text">The player is filling in the CV form in the portal. Nothing to do until they send it to the team.</p>}
          {status === "revision_requested" && portal && <p className="cv-card__text">Waiting on the player: they edit their answers and send them again. Their note is under Answers.</p>}
          {status === "for_review" && review.answers && (
            <div className="cv-card__actions">
              <ButtonGroup label="CV Generator" stack>
                {generatorUrl && <ButtonGroupItem disabled={opening} onClick={() => void openGenerator()} icon="external-link">Open CV Generator</ButtonGroupItem>}
                {review.answers.photoFileId && <ButtonGroupLink href={`/api/cv-review/${id}/photo`} download icon="download">Download photo</ButtonGroupLink>}
              </ButtonGroup>
            </div>
          )}
          {status === "for_review" && review.answers && !generatorUrl && <p className="cv-review__hint">The CV Generator address is not set here (CV_GENERATOR_URL).</p>}
          {status === "form_sent" && !portal && (
            <>
              <p className="cv-card__text">The player has the form in the portal. The portal cannot see whether it was sent, so move this on once GHL's form notification arrives.</p>
              <div className="cv-review__field"><FormField label="CV review link (optional)"><Input name="reviewUrl" type="url" autoComplete="off" disabled={busy} value={reviewLink} onChange={event => { setReviewLink(event.target.value); setError(""); }} /></FormField></div>
              <div className="cv-card__actions"><Button type="button" loading={busy} onClick={toReview}>Move to For Review</Button></div>
            </>
          )}
          {canUpload && (
            <>
              <p className="cv-card__text">{status === "for_review" ? "Upload the prepared PDF. The player is emailed." : "The player's note is in the history below. Upload the new PDF once it is changed. The player is emailed."}</p>
              <CvDropzone id="cv-review-file" label="Prepared CV (PDF)" files={files} onFiles={next => { setFiles(next); setError(""); }} onRefused={message => { setNotice(null); setFiles([]); setError(message); }} disabled={busy} />
              <div className="cv-card__actions"><Button type="button" loading={busy} onClick={upload} icon="upload">Upload PDF</Button></div>
            </>
          )}
          {status === "ready_for_player" && <p className="cv-card__text">Waiting on the player: they approve it or ask for a change.</p>}
          {status === "approved" && <p className="cv-card__text">Approved. Nothing more to do.</p>}
          {(error || notice) && (
            <div ref={message} className="fxp-stack">
              {error && <Alert tone="error">{error}</Alert>}
              {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
            </div>
          )}
        </div>
      </Card>
      <Card>
        <div className="cv-card__head"><h2 className="section-title">CV</h2><StatusBadge tone={CV_STATUS_TONE[status]}>{CV_STATUS_LABEL[status]}</StatusBadge></div>
        <dl className="player-info">
          <div><dt>Source</dt><dd>{review.source === "own" ? "Own CV, uploaded by the player" : "CV form"}</dd></div>
          <div><dt>CV review link</dt><dd>{review.reviewUrl ? <a className="player-link" href={review.reviewUrl} target="_blank" rel="noopener noreferrer">Open link <Icon name="external-link" size={16} /></a> : <span className="player-info__empty">Not recorded</span>}</dd></div>
          <div><dt>PDF</dt><dd>{review.hasFile ? <a className="player-link" href={fileHref} {...pdfLink}><Icon name="file-pdf" size={16} /> {review.fileName || "Open PDF"}</a> : <span className="player-info__empty">No PDF yet</span>}</dd></div>
          <div><dt>Player</dt><dd><Link className="player-link" href={`/players/${id}`}>Open Player Detail <Icon name="arrow-right" size={16} /></Link></dd></div>
        </dl>
      </Card>
      <CvAnswersPanel answers={review.answers} latestNote={review.latestNote} generated={review.source === "generated" && !portal} />
      <Card>
        <h2 className="section-title">History</h2>
        <Timeline items={cvHistoryItems(review.history, now)} label="CV history" />
      </Card>
      {pdfOpen && <CvPdfModal title={review.fileName || "CV PDF"} src={fileHref} copyLink={cvCopyLink(review)} downloadHref={`${fileHref}?download=1`} onClose={() => setPdfOpen(false)} onLoad={setOpened} />}
      {/* A new PDF (new key) while the dialog is open relocks Approve: the dialog closes and its confirm is guarded too (plan 0087, final QA). */}
      {dialog === "approve" && !approveBlock && <ConfirmModal open title="Approve this CV?" description="The player sees it as Approved and can open it. This cannot be reopened here." confirmLabel="Approve" busy={busy} error={dialogError}
        onClose={closeDialog} onConfirm={() => { if (approveBlock) { closeDialog(); return; } void move({ to: "approved" }, setDialogError).then(done => { if (done) closeDialog(); }); }} />}
      {dialog === "fail" && <ReasonModal open title="Fail the check" label="Note for the player" help={CV_FAIL_HELP} suggestions={CV_FAIL_REASONS} placeholder="Or write your own note." maxLength={CV_NOTE_MAX} confirmLabel="Send note" busy={busy} error={dialogError}
        onClose={closeDialog} onSubmit={note => { void move({ to: "own_failed", note }, setDialogError).then(done => { if (done) closeDialog(); }); }} />}
    </div>
  );
}
