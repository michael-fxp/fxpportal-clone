"use client";
import { useState } from "react";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, ButtonGroup, ButtonGroupLink, Card, Item, Modal, ReasonModal, StatusBadge } from "@fxp/design-system";
import { CV_UPDATE_HELP, CV_UPDATE_LABEL, CV_UPDATE_NOTE_MAX, CV_UPDATE_SENT, CV_UPDATE_TITLE, NEW_FOOTAGE_SENT, NEW_FOOTAGE_TITLE } from "@/lib/live-self-service";
import type { SelfService } from "@/lib/live-self-service";
import { PLAYER_VIDEO_LABEL } from "@/lib/video";
import { eventDate } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { SubmissionForm } from "./player-video-board";
import { ReadOnlyNotice } from "./read-only-notice";

const REQUEST_PATH = "/api/player/cv/update-request", FOOTAGE_PATH = "/api/player/video/new-footage";

/**
 * Issue #490 (epic #474 W3): Me's two actions for a live player. Request a CV update opens a note ("What should change?") and Send; Send new footage opens the footage form
 * (the filming guide gate included). While a request or new footage is with the team the row says so instead. The page renders this only for a live player.
 * Each notice sits under its button (`ActionStack`). Built from the design system.
 */
export function LiveSelfService({ actions, files }: { actions: SelfService; /** Issue #793: what a completed player has on file; each opens its view-only page. */ files?: { cv: boolean; video: boolean } }) {
  const router = useRouter();
  const [dialog, setDialog] = useState<"cv" | "footage" | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [sent, setSent] = useState<{ cv?: string; footage?: string }>({}), [cvError, setCvError] = useState("");
  // Issue #502 decision 4: a Paused or Completed membership shows why the actions are closed, and the way to the team (Messages stays open).
  if (actions.readOnly) return <ReadOnlyNotice className="live-self-service" title="Keep your profile up to date" line={actions.readOnly}>
    {files && (files.cv || files.video) && <ButtonGroup label="Your files">
      {files.cv && <ButtonGroupLink href="/player/home?step=cv">Your CV</ButtonGroupLink>}
      {files.video && <ButtonGroupLink href="/player/home?step=video">Your video</ButtonGroupLink>}
    </ButtonGroup>}
  </ReadOnlyNotice>;
  if (!actions.cvUpdate && !actions.newFootage) return null;
  const close = () => { setDialog(null); setError(""); };
  async function request(note: string) {
    setBusy(true); setError(""); setCvError("");
    try {
      const response = await fetch(REQUEST_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ note }) });
      if (!response.ok) {
        const message = await failureMessage(response, "Your request could not be sent. Try again.");
        // A request already open (409): the reason goes under the button, as the page would show it after a reload.
        if (response.status === 409) { close(); setCvError(message); router.refresh(); } else setError(message);
        return;
      }
      close(); setSent(current => ({ ...current, cv: CV_UPDATE_SENT })); router.refresh();
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  const cv = actions.cvUpdate, footage = actions.newFootage;
  return (
    <Card className="live-self-service">
      <h2 className="section-title">Keep your profile up to date</h2>
      <div className="fxp-stack">
        {cv && (
          <ActionStack notice={(sent.cv && <Alert tone="success">{sent.cv}</Alert>) || (cvError && <Alert tone="error">{cvError}</Alert>)}>
            <Item variant="outline" icon="file-text" title={CV_UPDATE_TITLE}
              description={cv.state === "open" ? `You asked on ${eventDate(cv.requestedAt)}. Your current CV stays live until the team replaces it.` : "Ask the team to change something on your approved CV. Your current CV stays live meanwhile."}
              actions={cv.state === "open" ? <StatusBadge tone="info">Requested</StatusBadge> : <Button type="button" size="small" onClick={() => { setCvError(""); setDialog("cv"); }}>Request update</Button>} />
          </ActionStack>
        )}
        {footage && (
          <ActionStack notice={sent.footage && <Alert tone="success">{sent.footage}</Alert>}>
            <Item variant="outline" icon="video-camera" title={NEW_FOOTAGE_TITLE}
              description={footage.state === "open" ? "Your new footage is with the team. Your current highlight video stays live until the new one is done." : "Send new photos and clips for an updated highlight video. Your current video stays live meanwhile."}
              actions={footage.state === "open" ? <StatusBadge tone="info">{PLAYER_VIDEO_LABEL[footage.status]}</StatusBadge> : <Button type="button" size="small" icon="upload" onClick={() => setDialog("footage")}>Send footage</Button>} />
          </ActionStack>
        )}
      </div>
      {dialog === "cv" && <ReasonModal open title={CV_UPDATE_TITLE} label={CV_UPDATE_LABEL} help={CV_UPDATE_HELP} maxLength={CV_UPDATE_NOTE_MAX} confirmLabel="Send" busy={busy} error={error}
        onClose={close} onSubmit={note => void request(note)} />}
      {dialog === "footage" && footage?.state === "available" && (
        <Modal open size="lg" title={NEW_FOOTAGE_TITLE} onClose={close}>
          <SubmissionForm path={FOOTAGE_PATH} label={footage.label} guide={footage.guide} onDone={() => { close(); setSent(current => ({ ...current, footage: NEW_FOOTAGE_SENT })); router.refresh(); }} />
        </Modal>
      )}
    </Card>
  );
}
