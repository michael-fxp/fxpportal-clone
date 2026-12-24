"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Button, ButtonIcon, DeliverableList, DeliverableRow, FileButton, IconButton, Input, buttonClass, useConfirm } from "@fxp/design-system";
import { UPLOAD_FAILED, uploadInParts } from "@/lib/chunked-upload";
import { failureMessage } from "@/lib/http";
import type { EditorVideo, PlayerDeliverable } from "@/lib/video";
import { DELIVERABLE_ITEMS, DELIVERABLE_SPECS, REQUIRED_DELIVERABLES, deliverableLabel, deliverableProgress, limitHint } from "@/lib/video-deliverables";
import type { Deliverable, DeliverableItem } from "@/lib/video-deliverables";
import { editAccept, editRefusal, footageIdOf } from "@/lib/video-files";

/**
 * The editor's five deliverables in the Editor Task Modal (issues #699 and #700): one row per item, each saved on its own the moment it is added, replaced or removed, so the counter
 * and Send for final check follow the server's list. An upload goes up in 50 MB parts, then its link is saved with `PUT /api/videos/<id>/items/<item>`; a pasted link is saved the same way;
 * Remove is `DELETE` on it. While an upload runs, closing the modal asks first and leaving the page triggers the browser's own prompt.
 */

type RowState = { busy?: "upload" | "save" | "remove"; name: string; progress: number; problem: string; linkOpen: boolean; link: string };
const IDLE: RowState = { name: "", progress: 0, problem: "", linkOpen: false, link: "" };
const JSON_HEADERS = { "content-type": "application/json" };
/** "Remove the final video?": the item as a noun in a sentence. */
const noun = (item: DeliverableItem) => (item === "final" ? "final video" : deliverableLabel(item));

export const UPLOADING_TITLE = "Uploading in progress", UPLOADING_TEXT = "Do not close or refresh this window until your files finish.";
export const CLOSE_UPLOADS_TITLE = "Uploads still running. Close and cancel them?";

export function useDeliverables(video: Pick<EditorVideo, "id" | "deliverables">, onDone: () => Promise<unknown> | unknown) {
  const askConfirm = useConfirm();
  const [rows, setRows] = useState<Partial<Record<DeliverableItem, RowState>>>({});
  const controllers = useRef(new Map<DeliverableItem, AbortController>());
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    const running = controllers.current;
    // Closing the modal (or leaving the page) cancels what is still on its way; each cancelled upload aborts itself on the server.
    return () => { mounted.current = false; for (const controller of running.values()) controller.abort(); };
  }, []);

  const row = (item: DeliverableItem): RowState => rows[item] ?? IDLE;
  const patch = (item: DeliverableItem, next: Partial<RowState>) => { if (mounted.current) setRows(current => ({ ...current, [item]: { ...(current[item] ?? IDLE), ...next } })); };
  const reset = (item: DeliverableItem) => { if (mounted.current) setRows(current => { const next = { ...current }; delete next[item]; return next; }); };
  const base = `/api/videos/${encodeURIComponent(video.id)}/items`;

  /** Saves the item's link (an upload's portal link or a typed one); returns the refusal in words, or "" when it was saved. */
  async function saveUrl(item: DeliverableItem, url: string) {
    try {
      const response = await fetch(`${base}/${item}`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify({ url }) });
      return response.ok ? "" : await failureMessage(response, `The ${noun(item)} could not be saved. Try again.`);
    } catch { return `The ${noun(item)} could not be saved. Try again.`; }
  }
  /** After a save the board reloads first, so the row shows the server's list when its own state clears. */
  async function saved(item: DeliverableItem) { await onDone(); reset(item); }

  async function upload(item: DeliverableItem, file: File) {
    const controller = new AbortController();
    controllers.current.set(item, controller);
    patch(item, { busy: "upload", name: file.name, progress: 0, problem: "", linkOpen: false });
    try {
      const done = await uploadInParts(video.id, item, file, { signal: controller.signal, onProgress: progress => patch(item, { progress }) });
      const problem = await saveUrl(item, done.url);
      if (problem) patch(item, { busy: undefined, problem }); else await saved(item);
    } catch (error) {
      patch(item, { busy: undefined, problem: error instanceof Error ? error.message : UPLOAD_FAILED });
    } finally { controllers.current.delete(item); }
  }
  async function saveLink(item: DeliverableItem) {
    const url = row(item).link.trim();
    if (!url) { patch(item, { problem: `Paste the ${noun(item)} link first.` }); return; }
    patch(item, { busy: "save", problem: "" });
    const problem = await saveUrl(item, url);
    if (problem) patch(item, { busy: undefined, problem }); else await saved(item);
  }
  async function remove(item: DeliverableItem) {
    if (!(await askConfirm({ title: `Remove the ${noun(item)}?`, body: "You'll need to add it again before review.", confirmLabel: `Remove ${noun(item)}`, tone: "danger" }))) return;
    patch(item, { busy: "remove", problem: "" });
    try {
      const response = await fetch(`${base}/${item}`, { method: "DELETE" });
      if (response.ok) { await saved(item); return; }
      patch(item, { busy: undefined, problem: await failureMessage(response, `The ${noun(item)} could not be removed. Try again.`) });
    } catch { patch(item, { busy: undefined, problem: `The ${noun(item)} could not be removed. Try again.` }); }
  }

  const progress = deliverableProgress(video.deliverables);
  const uploading = DELIVERABLE_ITEMS.some(item => row(item).busy === "upload"), busy = DELIVERABLE_ITEMS.some(item => row(item).busy);

  // Leaving or refreshing the tab mid-upload: the browser's own prompt (its text is the browser's, not ours).
  useEffect(() => {
    if (!uploading) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [uploading]);

  /** X, Escape, the backdrop and Cancel all come here: with an upload running the editor is asked first; closing then cancels the uploads. */
  async function requestClose(close: () => void) {
    if (uploading && !(await askConfirm({ title: CLOSE_UPLOADS_TITLE, body: "A cancelled upload is not saved. You can choose the file again later.", confirmLabel: "Close and cancel", tone: "danger" }))) return;
    for (const controller of controllers.current.values()) controller.abort();
    close();
  }

  return {
    ...progress, uploading, busy, row, requestClose, upload, saveLink, remove,
    cancel: (item: DeliverableItem) => controllers.current.get(item)?.abort(),
    reject: (item: DeliverableItem, problem: string) => patch(item, { problem }),
    toggleLink: (item: DeliverableItem) => patch(item, { linkOpen: !row(item).linkOpen, problem: "" }),
    setLink: (item: DeliverableItem, link: string) => patch(item, { link }),
  };
}
export type Deliverables = ReturnType<typeof useDeliverables>;

/** The host of a share link, for the row's muted line. */
const hostOf = (url: string) => { try { return new URL(url).host; } catch { return ""; } };
/** What a row says about its item once attached: the stored file's name, or the link's host. */
const detailOf = (deliverable: Pick<Deliverable, "url" | "fileName">) => (footageIdOf(deliverable.url) ? deliverable.fileName : hostOf(deliverable.url));
const downloadHref = (url: string) => `${url}?download=1`;

/** Open and Download for a delivered item in a step where nothing can change (Final Check on). A link only opens; a CapCut ZIP has nothing to show, so it only downloads. */
function ViewActions({ deliverable }: { deliverable: Pick<Deliverable, "item" | "url"> }) {
  const label = deliverableLabel(deliverable.item), file = !!footageIdOf(deliverable.url), classes = buttonClass({ variant: "secondary", size: "small" });
  return (
    <>
      {(!file || deliverable.item !== "capcut") && <a className={classes} href={deliverable.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${label}`}><ButtonIcon name="external-link" size="small" />Open</a>}
      {file && <a className={classes} href={downloadHref(deliverable.url)} download aria-label={`Download ${label}`}><ButtonIcon name="download" size="small" />Download</a>}
    </>
  );
}

function EditActions({ item, attached, controls }: { item: DeliverableItem; attached: boolean; controls: Deliverables }) {
  const state = controls.row(item), label = deliverableLabel(item), spec = DELIVERABLE_SPECS[item], locked = !!state.busy;
  if (state.busy === "upload") return <Button type="button" size="small" variant="secondary" icon="close" aria-label={`Cancel the ${noun(item)} upload`} onClick={() => controls.cancel(item)}>Cancel</Button>;
  const choose = (
    <FileButton accept={editAccept(item)} disabled={locked} icon={attached ? "refresh" : "upload"} aria-label={`${attached ? "Replace" : "Choose file for"} ${label}`}
      validate={file => editRefusal(item, file)?.message ?? ""} onReject={problem => controls.reject(item, problem)} onFile={file => void controls.upload(item, file)}>{attached ? "Replace" : "Choose file"}</FileButton>
  );
  return (
    <>
      {spec.link && <Button type="button" size="small" variant="secondary" icon="link" disabled={locked} aria-expanded={state.linkOpen} aria-label={`Link for ${label}`} onClick={() => controls.toggleLink(item)}>Link</Button>}
      {choose}
      {attached && <IconButton aria-label={`Remove ${label}`} className="ds-deliverable__remove" disabled={locked} onClick={() => void controls.remove(item)}><ButtonIcon name="trash" size="small" /></IconButton>}
    </>
  );
}

function LinkField({ item, controls }: { item: DeliverableItem; controls: Deliverables }) {
  const state = controls.row(item), label = DELIVERABLE_SPECS[item].linkLabel ?? "Paste share link";
  return (
    <form className="ds-deliverable__link" noValidate onSubmit={event => { event.preventDefault(); void controls.saveLink(item); }}>
      <div className="wizard-field"><Input type="url" aria-label={label} placeholder={`${label}...`} value={state.link} disabled={!!state.busy} onChange={event => controls.setLink(item, event.target.value)} /></div>
      <Button type="submit" size="small" disabled={!!state.busy}>Save</Button>
    </form>
  );
}

/**
 * `edit`: Editing and Revision, every control. `view`: Final Check on, the delivered items with Open or Download and nothing to change. `wait`: To Start, five pending rows with no controls yet.
 * The title counts the items attached for this round: a final video from before a revision is Pending again, because the revision needs a new one.
 */
export type DeliverablesMode = "edit" | "view" | "wait";
export function DeliverablesSection({ video, mode, controls, intro }: { video: Pick<EditorVideo, "deliverables">; mode: DeliverablesMode; controls?: Deliverables; intro?: ReactNode }) {
  const { attached } = deliverableProgress(video.deliverables);
  const banner = controls?.uploading ? <Alert tone="warning" title={UPLOADING_TITLE}>{UPLOADING_TEXT}</Alert> : null;
  return (
    <DeliverableList title={`Deliverables (${attached.length}/${REQUIRED_DELIVERABLES} required)`} note={`All ${REQUIRED_DELIVERABLES} required for review`} intro={<>{intro}{banner}</>}>
      {DELIVERABLE_ITEMS.map(item => {
        const spec = DELIVERABLE_SPECS[item], found = video.deliverables.find(candidate => candidate.item === item), deliverable = found && !found.stale ? found : undefined;
        const state = controls?.row(item), uploading = state?.busy === "upload";
        const hint = mode === "wait" ? "Add it after you start editing" : found?.stale ? "A revised final video is needed" : undefined;
        return (
          <DeliverableRow key={item} icon={spec.icon} name={spec.label} formats={spec.formats} formatsHint={limitHint(item)}
            status={uploading ? "uploading" : deliverable ? "uploaded" : "pending"} progress={state?.progress} hint={hint}
            detail={uploading ? state?.name : deliverable ? detailOf(deliverable) : undefined} error={state?.problem || undefined}
            actions={mode === "edit" && controls ? <EditActions item={item} attached={!!deliverable} controls={controls} /> : mode === "view" && deliverable ? <ViewActions deliverable={deliverable} /> : undefined}>
            {mode === "edit" && controls && state?.linkOpen && <LinkField item={item} controls={controls} />}
          </DeliverableRow>
        );
      })}
    </DeliverableList>
  );
}

/** One row per delivered item, each with Open or Download (a stored file saves under its name, `<Player>_<Item>_Rev<n>.<ext>`). `label` names the list for assistive tech. */
export function DeliveredRows({ items, label, statusLabel }: { items: readonly PlayerDeliverable[]; label: string; /** Replaces "Uploaded" on every row (the YouTube step's files are "Ready": the player has not uploaded anything yet). */ statusLabel?: string }) {
  return (
    <ul className="ds-deliverables" aria-label={label}>
      {items.map(deliverable => {
        const spec = DELIVERABLE_SPECS[deliverable.item];
        return <DeliverableRow key={deliverable.item} icon={spec.icon} name={spec.label} status="uploaded" statusLabel={statusLabel} detail={detailOf(deliverable)} actions={<ViewActions deliverable={deliverable} />} />;
      })}
    </ul>
  );
}

/** The player's card, from Player Review on (issue #699): every file the editor delivered for the player (no CapCut, issue #760), each with Open or Download. */
export function DeliveredFiles({ items }: { items: readonly PlayerDeliverable[] }) {
  if (!items.length) return null;
  return (
    <section className="video-section" aria-label="Your files">
      <h3 className="video-section__title">Your files</h3>
      <DeliveredRows items={items} label="Your files" />
    </section>
  );
}
