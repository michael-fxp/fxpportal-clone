"use client";
import { useEffect, useRef, useState } from "react";
import { NavLink } from "./nav-link";
import { useRouter } from "@/lib/router";
import { ActionMenu, ActionSteps, Alert, Button, ButtonGroup, ButtonGroupItem, ButtonGroupLink, buttonClass, Card, Checkbox, ConfirmModal, FormField, Icon, Input, ReasonModal, StatusBadge, Timeline } from "@fxp/design-system";
import type { ActionMenuEntry, TimelineItem } from "@fxp/design-system";
import { CV_NOTE_MAX, CV_REVIEW_URL_MESSAGE, CV_STATUS_LABEL, CV_STATUS_TONE, checkCvFile, cvNoFileNotice, cvReviewFile, cvReviewUrl, hostedCvPage, publicCvPage } from "@/lib/cv";
import type { PartnerSection } from "@/lib/cv-redact";
import type { CvMailResult, CvReview, CvVersionTrigger } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { WAITING_FOR_FUNDS } from "@/lib/invoice";
import { eventDate, relativeTime } from "@/lib/player-detail";
import { cvProgress } from "@/lib/cv-progress";
import { cvReviewActions } from "@/lib/cv-review-actions";
import { cvOpenedFor, cvOpenedKey, markCvOpened, pdfModalLinkProps, wasCvOpened } from "@/lib/cv-opened";
import { CvPdfModal } from "./cv-pdf-modal";
import { CvDropzone } from "./cv-card";
import { CvSteps } from "./cv-steps";
import { CvAnswersPanel } from "./cv-answers-panel";
import { CvGeneratorLinkBlock } from "./cv-generator-link-block";
import { CvPartnerCopy } from "./cv-partner-copy";
import { createHandoff, generatorLaunchUrl } from "@/lib/cv-generator-handoff";
import type { GeneratorLink } from "@/lib/cv-generator-link";
import type { GeneratorEnv } from "@/lib/cv-generator-handoff";
import { useCrumbTitle } from "./crumb-title";
import { HEIGHT_CHECK_LABEL, HEIGHT_CHECK_REQUIRED_UPLOAD } from "@/lib/height-flag";
import { CV_ATTACHED_NOTE, CV_IMPORTED_NOTE } from "@/lib/cv-ghl-import";
import { CV_UPDATE_NOTE_MAX, CV_UPDATE_REQUESTED } from "@/lib/live-self-service";

/** What the admin is told about the email after a move. A failed email does not undo the move. */
export const CV_MAIL_NOTICE: Record<CvMailResult, string> = {
  sent: "Saved. The player was emailed.",
  not_configured: "Saved, but email is not set up here, so the player was not emailed.",
  refused: "Saved, but this environment only emails the Resend test address, so the player was not emailed.",
  failed: "Saved, but the email could not be sent. Tell the player another way.",
};

/** The history as `Timeline` rows, newest first: admins only, so names and notes are shown. */
export const cvHistoryItems = (history: CvReview["history"], now: number, prefillUploads: CvReview["prefillUploads"] = []): TimelineItem[] => [...history.map(event => ({
  id: event.id, date: eventDate(event.at), dateTime: event.at, time: relativeTime(event.at, now), tone: event.firstUpload ? "neutral" : CV_STATUS_TONE[event.to],
  title: event.firstUpload ? "First upload" : `${CV_STATUS_LABEL[event.from]} to ${CV_STATUS_LABEL[event.to]}${event.actorName ? ` by ${event.actorName}` : ""}${event.note ? `: ${event.note}` : ""}${event.heightCheck ? ` · Height flag checked (${event.heightCheck})` : ""}`,
})), ...prefillUploads.map(upload => ({
  // Issue #619: the player's or their guardian's PDF that prefills the form; it moves no status.
  id: `prefill-${upload.id}`, date: eventDate(upload.at), dateTime: upload.at, time: relativeTime(upload.at, now), tone: "neutral" as const,
  title: `CV uploaded to prefill the form${upload.actorName ? ` by ${upload.actorName}` : ""}`,
}))].sort((a, b) => (b.dateTime ?? "").localeCompare(a.dateTime ?? ""));

/** The Source row: issue #488 names an approved CV imported from GHL or attached by staff, which are stored as own CVs. */
export const cvSourceLabel = (review: Pick<CvReview, "source" | "history">) => {
  if (review.source !== "own") return "CV form";
  const first = [...review.history].reverse().find(event => event.from === "not_started");
  return first?.note === CV_IMPORTED_NOTE ? "Approved CV imported from GHL" : first?.note === CV_ATTACHED_NOTE ? "Approved CV attached by staff" : "Own CV, uploaded by the player";
};

/** Issue #490: the update request panel's words. */
export const CV_REGENERATE_HELP = "This builds a new PDF from the player's answers and replaces the PDF you uploaded. The uploaded PDF stays under CV versions.";
export const CV_REPLACE_HELP = "Upload the updated CV as one PDF. It replaces the approved CV straight away and stays approved, so the player's Download CV and Share card keep working. The current file is kept under CV versions. The player gets a notice and an email.";
export const CV_REPLACED_NOTICE = "CV replaced. It is still approved, and the player was told in the portal and by email.";
export const CV_DECLINED_NOTICE = "Request declined. The player gets your note in the portal. The CV did not change.";

/** Guidance and quick reasons for failing the check (plan 0087, decision 6). The chips fill the note, which stays editable. */
export const CV_FAIL_HELP = "Say what should change. The player reads this note in the portal; the email only says a note is waiting.";
export const CV_FAIL_REASONS = [
  { label: "Not a CV", text: "The file is not a CV. Upload your CV as a PDF." },
  { label: "Blurry or cut off", text: "Some pages are blurry or cut off. Upload a clearer copy." },
  { label: "Details missing", text: "Your contact details or current club are missing. Add them and upload again." },
] as const;

/** Issue #366: why Approve reads "Waiting for funds". */
export const CV_APPROVE_WAITING_HINT = "Approve opens once the player's payment is confirmed. The other actions stay open.";

/** Why Approve is disabled during the quick check, or "" when it can be pressed (plan 0087, decision 1). Client state only: the server rule is unchanged. */
export const cvApproveBlock = (hasFile: boolean, opened: boolean) => !hasFile ? "There is no PDF to check yet, so it cannot be approved. Fail the check to ask the player to upload it." : !opened ? "Open the PDF first. Approve unlocks once you have looked at it." : "";

/** One player's CV (plan 0075), admins only: name, status, CV review link, PDF, upload, actions and history. The buttons follow the status; the server allows or refuses each move. */
/** The link the PDF modal copies: an approved portal CV's stable hosted link (`/cv/<id>`, issue #182), a legacy approved CV's partner page (plan 0113), else the admins' file route. */
export const cvCopyLink = (review: Pick<CvReview, "contactId" | "status" | "history" | "portalFlow">) => review.status === "approved"
  ? (review.portalFlow ? hostedCvPage(review.contactId) : publicCvPage(Math.max(1, review.history.filter(event => event.to === "approved").length), review.contactId))
  : cvReviewFile(review.contactId);

const VERSION_TRIGGER_LABEL: Record<CvVersionTrigger, string> = {
  form_submit: "Generated from CV form",
  video_approved: "Regenerated with highlight video",
  admin_regenerate: "Regenerated by admin",
  admin_upload: "Uploaded by admin",
};

export function CvReviewDetail({ review, now, generatorUrl = "", generatorLink = null, generatorEnv = "production", partner = null, uploadedCv = null }: { review: CvReview; now: number; /** Issue #235: the newest CV the player uploaded to prefill the form (staff only); null hides it. */ uploadedCv?: { fileName: string; uploadedAt: string; /** Issue #334: "intake" for the copy of the pre-call form's CV. */ source?: "intake" } | null; /** Issue #164: CV_GENERATOR_URL, "" when unset. */ generatorUrl?: string; /** Issue #675: the ?cv= link, only for an admin on a CV the generator opens for; null shows nothing. */ generatorLink?: GeneratorLink | null; generatorEnv?: GeneratorEnv; /** Plan 0113: the Partner copy section of an approved CV; null hides it. */ partner?: PartnerSection | null }) {
  const router = useRouter(), id = encodeURIComponent(review.contactId), { status } = review, portal = Boolean(review.portalFlow);
  useCrumbTitle(review.playerName);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  const [files, setFiles] = useState<File[]>([]), [reviewLink, setReviewLink] = useState("");
  const [dialog, setDialog] = useState<"approve" | "fail" | "revise" | "decline" | "regenerate" | null>(null), [dialogError, setDialogError] = useState(""), [openedFor, setOpenedFor] = useState<string | null>(null);
  // Issue #360: a flagged height needs the tick on the approval; it never blocks it.
  const flag = review.heightFlag ?? null, [heightChecked, setHeightChecked] = useState(false), [uploadTick, setUploadTick] = useState(false);
  const openedKey = cvOpenedKey(review.contactId, review.updatedAt);
  // Read after mount, not in a lazy initializer: the server renders "not opened", so reading storage during the first render would not match it (hydration mismatch).
  useEffect(() => { if (wasCvOpened(openedKey)) setOpenedFor(openedKey); }, [openedKey]);
  const opened = cvOpenedFor(openedFor, openedKey), setOpened = () => { setOpenedFor(openedKey); markCvOpened(openedKey); };
  // Plan 0104: the PDF opens in a modal. Approve unlocks when the document has loaded in it, not on the click that opens the modal. The modal has no "Open in new tab" (change 1);
  // a modifier or middle click on the Open PDF link still opens the browser's viewer in a new tab and unlocks, as before.
  const [pdfOpen, setPdfOpen] = useState(false), pdfLink = pdfModalLinkProps(() => setPdfOpen(true), setOpened);
  const fileHref = `/api/cv-review/${id}/file`, approveBlock = cvApproveBlock(review.hasFile, opened);
  // Issue #366: the CV is reviewed from Proof uploaded, but Approve waits for the funds (the server refuses it too). Request changes stays open.
  const waiting = Boolean(review.waitingForFunds);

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
  const regenerate = () => send(`/api/cv-review/${id}/regenerate`, { headers: { "content-type": "application/json" }, body: "{}" }, "The CV could not be regenerated.");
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
    // Issue #360, moved to the upload by #653: a flagged height needs the tick before the PDF goes to the player.
    if (flag && portal && !uploadTick) { setError(HEIGHT_CHECK_REQUIRED_UPLOAD); return; }
    const body = new FormData();
    body.append("file", file);
    // Issue #164: a portal CV's upload names the submission this page loaded; a newer one is a 409.
    const query = new URLSearchParams();
    if (portal && review.submissionId) query.set("submission", review.submissionId);
    if (flag && portal) query.set("heightChecked", "1");
    if (await send(`/api/cv-review/${id}/file${query.size ? `?${query}` : ""}`, { body }, "The PDF could not be uploaded.")) { setFiles([]); setUploadTick(false); }
  }
  /** Issue #490: Replace approved CV on the live player's open update request. The CV stays approved; the player gets a notice and an email. */
  async function replace() {
    const file = files[0];
    setNotice(null);
    if (!file) { setError(current => cvNoFileNotice(current, "Choose the updated CV as a PDF file.")); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    const body = new FormData();
    body.append("file", file);
    if (await send(`/api/cv-review/${id}/update-request/replace`, { body }, "The CV could not be replaced.")) { setFiles([]); setNotice({ text: CV_REPLACED_NOTICE, tone: "success" }); }
  }
  const decline = (note: string) => send(`/api/cv-review/${id}/update-request/decline`, { headers: { "content-type": "application/json" }, body: JSON.stringify({ note }) }, "The request could not be closed.", setDialogError)
    .then(done => { if (done) { closeDialog(); setNotice({ text: CV_DECLINED_NOTICE, tone: "success" }); } });
  /** The action's message sits under the buttons; bring it on screen when it appears (plan 0085, the Next step card is low on a short screen). */
  const message = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error || notice) message.current?.scrollIntoView({ block: "nearest" }); }, [error, notice]);
  const closeDialog = () => { setDialog(null); setDialogError(""); setHeightChecked(false); };
  useEffect(() => { if (approveBlock) setDialog(current => (current === "approve" ? null : current)); }, [approveBlock]);
  const [opening, setOpening] = useState(false);
  // Issue #653: what this page offers comes from the CV lifecycle table (`cvReviewActions`), not from status checks here.
  const actions = cvReviewActions({ status, portal, hasFile: review.hasFile, hasAnswers: Boolean(review.answers), ...(review.revisionBy ? { revisionBy: review.revisionBy } : {}) });
  // Issue #654: in For Revision the note comes first, then the steps. The server says who asked: the admin from For Review, the player from Sent to Player.
  const checkLabel = actions.steps ? "Other actions" : actions.failCheck ? "CV check" : "CV accuracy check";
  // Regenerate builds a new PDF from the answers over the current one; when the current one is a PDF an admin uploaded, the admin confirms first (it stays under CV versions).
  const uploadedPdf = review.versions?.[0]?.trigger === "admin_upload";
  const menuItems: ActionMenuEntry[] = actions.regenerate ? [{ label: review.hasFile ? "Regenerate CV" : "Generate FXP CV", icon: "refresh" as const, disabled: busy, onSelect: () => { if (uploadedPdf) setDialog("regenerate"); else void regenerate(); } }] : [];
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

  const generatorControls = (
    <>
      {(generatorUrl || review.answers?.photoFileId) && (
        <div className="cv-card__actions">
          <ButtonGroup label="CV Generator" stack>
            {generatorUrl && <ButtonGroupItem disabled={opening} onClick={() => void openGenerator()} icon="external-link">Open CV Generator</ButtonGroupItem>}
            {review.answers?.photoFileId && <ButtonGroupLink href={`/api/cv-review/${id}/photo`} download icon="download">Download photo</ButtonGroupLink>}
          </ButtonGroup>
        </div>
      )}
      {!generatorUrl && <p className="cv-review__hint">The CV Generator address is not set here (CV_GENERATOR_URL).</p>}
      {generatorUrl && generatorLink && <CvGeneratorLinkBlock link={generatorLink} />}
    </>
  );
  const uploadControls = (
    <>
      <CvDropzone id="cv-review-file" label="Prepared CV (PDF)" files={files} onFiles={next => { setFiles(next); setError(""); }} onRefused={message => { setNotice(null); setFiles([]); setError(message); }} disabled={busy} />
      {flag && portal && <Checkbox name="uploadHeightChecked" label={HEIGHT_CHECK_LABEL} description="Logged in the CV history with your name and the time." checked={uploadTick} disabled={busy} onChange={event => { setUploadTick(event.target.checked); setError(""); }} />}
      <div className="cv-card__actions"><Button type="button" loading={busy} onClick={upload} icon="upload">Upload PDF</Button></div>
    </>
  );

  return (
    <div className="cv-review cv-review--action-first">
      <h1 className="sr-only">{review.playerName || "Unnamed player"}</h1>
      <CvSteps progress={cvProgress(status, review.source, "admin")} />
      {flag && <Alert tone="warning" title={flag.title}>{flag.text} Staff only: the player never sees this flag.</Alert>}
      {status === "approved" && partner && <CvPartnerCopy contactId={review.contactId} section={partner} onChange={() => router.refresh()} />}
      <Card>
        <div className="cv-card__head">
          <h2 className="section-title">Next step</h2>
          {menuItems.length > 0 && <ActionMenu label="More CV actions" items={menuItems} />}
        </div>
        <div className="fxp-stack">
          {status === "revision_requested" && review.revisionBy && review.latestNote && <Alert tone="info" title={review.revisionBy === "player" ? "The player asked for a change" : "You asked the player for changes"}>{review.latestNote}</Alert>}
          {actions.text && <p className="cv-card__text">{actions.text}</p>}
          {actions.steps && (
            <ActionSteps label="CV Generator steps" steps={[
              { id: "generator", title: "Open CV Generator", description: "It opens with the player's answers and photo filled in.", children: generatorControls },
              { id: "upload", title: "Upload the generated PDF", description: "Download the CV from the generator, then upload it here. The player is told in the portal and by email.", children: uploadControls },
            ]} />
          )}
          {(actions.openPdf || actions.approve || actions.failCheck || actions.requestChanges) && (
            <>
              <div className="cv-card__actions">
                <ButtonGroup label={checkLabel} stack>
                  {actions.openPdf && <ButtonGroupLink href={fileHref} {...pdfLink} icon="file-pdf">Open PDF</ButtonGroupLink>}
                  {actions.approve && (waiting ? <ButtonGroupItem disabled aria-describedby="cv-approve-funds" icon="clock">{WAITING_FOR_FUNDS}</ButtonGroupItem>
                    : <ButtonGroupItem disabled={busy} aria-disabled={approveBlock ? true : undefined} aria-describedby={approveBlock ? "cv-approve-block" : undefined} onClick={() => { if (!approveBlock) setDialog("approve"); }} icon="check-circle">Approve</ButtonGroupItem>)}
                  {actions.failCheck && <ButtonGroupItem disabled={busy} onClick={() => setDialog("fail")} icon="x-circle">Fail the check</ButtonGroupItem>}
                  {actions.requestChanges && <ButtonGroupItem disabled={busy} onClick={() => setDialog("revise")} icon="edit">Request changes</ButtonGroupItem>}
                </ButtonGroup>
              </div>
              {actions.approve && (waiting ? <p id="cv-approve-funds" className="cv-review__hint"><Icon name="clock" size={14} /> {CV_APPROVE_WAITING_HINT}</p>
                : approveBlock && <p id="cv-approve-block" className="cv-review__hint"><Icon name="lock" size={14} /> {approveBlock}</p>)}
            </>
          )}
          {actions.markForReview && (
            <>
              <div className="cv-review__field"><FormField label="CV review link (optional)"><Input name="reviewUrl" type="url" autoComplete="off" disabled={busy} value={reviewLink} onChange={event => { setReviewLink(event.target.value); setError(""); }} /></FormField></div>
              <div className="cv-card__actions"><Button type="button" loading={busy} onClick={toReview}>Move to For Review</Button></div>
            </>
          )}
          {actions.upload && !actions.steps && (
            <>
              <p className="cv-card__text">{actions.uploadText}</p>
              {uploadControls}
            </>
          )}
          {actions.generator && !actions.steps && generatorControls}
          {status === "approved" && review.updateRequest && (
            <>
              <Alert tone="warning" title={`${CV_UPDATE_REQUESTED} on ${eventDate(review.updateRequest.createdAt)}`}>{review.updateRequest.note}</Alert>
              <p className="cv-card__text">{CV_REPLACE_HELP}</p>
              <CvDropzone id="cv-replace-file" label="Updated CV (PDF)" files={files} onFiles={next => { setFiles(next); setError(""); }} onRefused={message => { setNotice(null); setFiles([]); setError(message); }} disabled={busy} />
              <div className="cv-card__actions">
                <ButtonGroup label="CV update request" stack>
                  <ButtonGroupItem disabled={busy} onClick={() => void replace()} icon="upload">Replace approved CV</ButtonGroupItem>
                  <ButtonGroupItem disabled={busy} onClick={() => setDialog("decline")} icon="x-circle">Decline</ButtonGroupItem>
                </ButtonGroup>
              </div>
            </>
          )}
          {status === "approved" && (
            <>
              <p className="cv-card__text">Approved. Clubs and partners see the latest version at the hosted link below.</p>
              <div className="cv-card__actions">
                <ButtonGroup label="Approved CV" stack>
                  <ButtonGroupLink href={cvCopyLink(review)} target="_blank" rel="noopener noreferrer" icon="external-link">Open hosted link</ButtonGroupLink>
                </ButtonGroup>
              </div>
            </>
          )}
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
          <div><dt>Source</dt><dd>{cvSourceLabel(review)}</dd></div>
          <div><dt>CV review link</dt><dd>{review.reviewUrl ? <a className="player-link" href={review.reviewUrl} target="_blank" rel="noopener noreferrer">Open link <Icon name="external-link" size={16} /></a> : <span className="player-info__empty">Not recorded</span>}</dd></div>
          <div><dt>PDF</dt><dd>{review.hasFile ? <a className="player-link" href={fileHref} {...pdfLink}><Icon name="file-pdf" size={16} /> {review.fileName || "Open PDF"}</a> : <span className="player-info__empty">No PDF yet</span>}</dd></div>
          <div><dt>Player</dt><dd><NavLink className="player-link" href={`/players/${id}`}>Open Player Detail <Icon name="arrow-right" size={16} /></NavLink></dd></div>
        </dl>
      </Card>
      <CvAnswersPanel answers={review.answers} latestNote={review.latestNote} revisionBy={review.revisionBy} generated={review.source === "generated" && !portal} />
      {uploadedCv && (
        <Card>
          <h2 className="section-title">CV the player uploaded</h2>
          <p className="cv-card__text">Staff only. {uploadedCv.source === "intake"
            ? <>The player uploaded {uploadedCv.fileName} on the pre-call form. The portal kept a copy on {eventDate(uploadedCv.uploadedAt)} when it filled in the CV form.</>
            : <>The player uploaded {uploadedCv.fileName} on {eventDate(uploadedCv.uploadedAt)} to fill in the CV form.</>} It is never shared with partners: their CV is the one made on the FUTXPERFORM template.</p>
          <div className="cv-card__actions"><a className={buttonClass({ variant: "secondary" })} href={`/api/cv-review/${id}/upload`} target="_blank" rel="noopener noreferrer"><Icon name="file-pdf" size={16} /> Open uploaded CV</a></div>
        </Card>
      )}
      {review.versions && review.versions.length > 0 && (
        <Card>
          <h2 className="section-title">CV versions</h2>
          <p className="cv-card__text">Earlier generated versions stay available here. Clubs and partners always see the latest approved version.</p>
          <dl className="player-info">
            {review.versions.map((version, index) => (
              <div key={version.id}>
                <dt>v{version.versionNumber}{index === 0 ? " (Latest)" : ""}</dt>
                <dd>
                  {VERSION_TRIGGER_LABEL[version.trigger]} · {eventDate(version.createdAt)}
                  {version.highlightVideoUrl ? " · Highlight video included" : ""}
                  {" "}
                  <a className="player-link" href={`${fileHref}?version=${encodeURIComponent(version.id)}`} target="_blank" rel="noopener noreferrer"><Icon name="file-pdf" size={14} /> Open</a>
                  {" · "}
                  <a className="player-link" href={`${fileHref}?version=${encodeURIComponent(version.id)}&download=1`} download><Icon name="download" size={14} /> Download</a>
                </dd>
              </div>
            ))}
          </dl>
        </Card>
      )}
      <Card>
        <h2 className="section-title">History</h2>
        <Timeline items={cvHistoryItems(review.history, now, review.prefillUploads)} label="CV history" />
      </Card>
      {pdfOpen && <CvPdfModal title={review.fileName || "CV PDF"} src={fileHref} copyLink={cvCopyLink(review)} downloadHref={`${fileHref}?download=1`} onClose={() => setPdfOpen(false)} onLoad={setOpened} />}
      {/* A new PDF (new key) while the dialog is open relocks Approve: the dialog closes and its confirm is guarded too (plan 0087, final QA). */}
      {dialog === "approve" && !approveBlock && <ConfirmModal open title="Approve this CV?" description="The player sees it as Approved and clubs can view the latest version via the hosted link." confirmLabel="Approve" busy={busy} error={dialogError}
        confirmDisabled={Boolean(flag) && !heightChecked}
        onClose={closeDialog} onConfirm={() => { if (approveBlock) { closeDialog(); return; } if (flag && !heightChecked) return; void move({ to: "approved", ...(flag ? { heightChecked: true } : {}) }, setDialogError).then(done => { if (done) closeDialog(); }); }}>
        {flag ? <>
          <Alert tone="warning" title={flag.title}>{flag.text}</Alert>
          <Checkbox name="heightChecked" label={HEIGHT_CHECK_LABEL} description="Logged in the CV history with your name and the time." checked={heightChecked} disabled={busy} onChange={event => setHeightChecked(event.target.checked)} />
        </> : null}
      </ConfirmModal>}
      {dialog === "regenerate" && <ConfirmModal open title="Regenerate the CV?" description={CV_REGENERATE_HELP} confirmLabel="Regenerate" busy={busy} error={dialogError}
        onClose={closeDialog} onConfirm={() => { void send(`/api/cv-review/${id}/regenerate`, { headers: { "content-type": "application/json" }, body: "{}" }, "The CV could not be regenerated.", setDialogError).then(done => { if (done) closeDialog(); }); }} />}
      {dialog === "fail" && <ReasonModal open title="Fail the check" label="Note for the player" help={CV_FAIL_HELP} suggestions={CV_FAIL_REASONS} placeholder="Or write your own note." maxLength={CV_NOTE_MAX} confirmLabel="Send note" busy={busy} error={dialogError}
        onClose={closeDialog} onSubmit={note => { void move({ to: "own_failed", note }, setDialogError).then(done => { if (done) closeDialog(); }); }} />}
      {dialog === "decline" && <ReasonModal open title="Decline the CV update" label="Note for the player" help="Say why the CV stays as it is. The player reads this note in the portal." placeholder="For example: your CV already shows this club." maxLength={CV_UPDATE_NOTE_MAX} confirmLabel="Decline" busy={busy} error={dialogError}
        onClose={closeDialog} onSubmit={note => void decline(note)} />}
      {dialog === "revise" && <ReasonModal open title="Request changes" label="Note for the player" help="Say what you need from the player. They reply in Messages, then you make the change in the CV Generator and upload the new PDF." placeholder="Describe what needs to be updated." maxLength={CV_NOTE_MAX} confirmLabel="Send note" busy={busy} error={dialogError}
        onClose={closeDialog} onSubmit={note => { void move({ to: "revision_requested", note }, setDialogError).then(done => { if (done) closeDialog(); }); }} />}
    </div>
  );
}
