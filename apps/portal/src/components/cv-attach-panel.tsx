"use client";
import { useState } from "react";
import { NavLink } from "./nav-link";
import { useRouter } from "@/lib/router";
import { ActionStack, Alert, Button, Card, StatusBadge } from "@fxp/design-system";
import { CV_IMPORT_FAILURE_LABEL } from "@/lib/cv-ghl-import";
import type { CvImportFailure } from "@/lib/cv-ghl-import";
import { checkCvFile, cvNoFileNotice } from "@/lib/cv";
import { failureMessage } from "@/lib/http";
import { CvDropzone } from "./cv-card";
import { useCrumbTitle } from "./crumb-title";

export const PARTNER_COPY_HELP = "The same CV with the phone number, email and home address blacked out. One PDF file, up to 10 MB. Clubs see it after you review and confirm it.";
/** A picture CV attached alone is public as it is (owner decision, 18 Dec 2026). */
export const PICTURE_CV_WARNING = "Add a partner copy if it shows contact details. Without one, clubs see a picture CV exactly as you attach it.";

/** What CV Review shows for a player with no CV record (issue #488). `canAttach` is false for anyone but an admin, `blocked` says why an admin cannot attach yet. */
export type CvAttachTarget = { contactId: string; name: string; hasLink: boolean; failedReason: CvImportFailure | null; canAttach: boolean; blocked: string };

/**
 * Attach approved CV (issue #488): the fallback for an existing player whose GHL "Approved CV Link" could not be imported, or who has none. One PDF becomes the approved CV.
 * No email and no notice go to the player. Built from the design system; the notice sits under the button.
 * Issue #742: the admin can add the CV's blacked-out partner copy. Partners then see that copy, once an admin confirmed it in CV Review, and never the CV itself.
 */
export function CvAttachPanel({ target }: { target: CvAttachTarget }) {
  const router = useRouter();
  useCrumbTitle(target.name);
  const [files, setFiles] = useState<File[]>([]), [copies, setCopies] = useState<File[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState(false);
  async function attach() {
    const file = files[0], partner = copies[0];
    if (!file) { setError(current => cvNoFileNotice(current, "Choose the approved CV as a PDF file.")); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setError(checked.message); return; }
    const copy = partner ? await checkCvFile(partner) : checked;
    if (!copy.ok) { setError(`Partner copy: ${copy.message}`); return; }
    setBusy(true); setError("");
    try {
      const body = new FormData();
      body.append("file", file);
      if (partner) body.append("partner", partner);
      const response = await fetch(`/api/cv-review/${encodeURIComponent(target.contactId)}/attach`, { method: "POST", body });
      if (!response.ok) { setError(await failureMessage(response, "The CV could not be attached. Try again.")); return; }
      setDone(true); setFiles([]); setCopies([]);
      router.refresh();
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }
  const why = target.failedReason ? `The import from GHL failed: ${CV_IMPORT_FAILURE_LABEL[target.failedReason]}.` : target.hasLink ? "GHL has an approved CV link that has not been imported yet." : "GHL has no approved CV link for this player.";
  return (
    <div className="cv-review cv-review--action-first">
      <h1 className="sr-only">{target.name}</h1>
      <Card>
        <div className="cv-card__head">
          <h2 className="section-title">Attach approved CV</h2>
          <StatusBadge tone="neutral">No CV yet</StatusBadge>
        </div>
        <div className="fxp-stack">
          <p className="cv-card__text">{why} Upload the player's approved CV as one PDF. It becomes their approved CV straight away: Download CV and Share card open on their Me page. The player is not emailed or notified.</p>
          {target.canAttach && !target.blocked && !done && (
            <>
              <CvDropzone id="cv-attach" label="Approved CV" files={files} onFiles={next => { setError(""); setFiles(next); }} onRefused={setError} disabled={busy} />
              <CvDropzone id="cv-attach-partner" label="Partner copy (optional)" help={PARTNER_COPY_HELP} files={copies} onFiles={next => { setError(""); setCopies(next); }} onRefused={setError} disabled={busy} />
              <Alert tone="info" title="Is the CV a picture or a scan?">{PICTURE_CV_WARNING}</Alert>
              <ActionStack notice={error && <Alert tone="error">{error}</Alert>}>
                <Button type="button" icon="upload" loading={busy} disabled={busy} onClick={() => void attach()}>Attach approved CV</Button>
              </ActionStack>
            </>
          )}
          {target.canAttach && target.blocked && <Alert tone="info">{target.blocked}</Alert>}
          {!target.canAttach && <Alert tone="info">Only an admin can attach an approved CV.</Alert>}
          {done && <Alert tone="success">Attached. The CV is approved. No email was sent.</Alert>}
          <NavLink className="player-link" href={`/players/${encodeURIComponent(target.contactId)}`}>Open Player Detail</NavLink>
        </div>
      </Card>
    </div>
  );
}
