"use client";
import type { DragEvent, ReactNode } from "react";
import { useEffect, useId, useRef, useState } from "react";
import { Button, IconButton } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { MediaPreview, mediaDuration, mediaProvider, youtubeThumbnail } from "./media-thumbnail";
import { checkFiles, sizeText } from "./upload-dropzone";
import { cx } from "./utils";

/** What a FileSlot holds: nothing yet, a file on its way up, a file that is in, or a file that failed. A typed link is the slot's link mode, not a state. */
export type FileSlotState =
  | { kind: "empty" }
  | { kind: "uploading"; name: string; size?: number; progress: number; preview?: ReactNode }
  | { kind: "done"; name: string; size?: number; preview?: ReactNode; detail?: ReactNode }
  | { kind: "error"; name: string; problem: string };

const fileSizeText = (bytes?: number) => bytes === undefined ? "" : sizeText(bytes);

export type FileSlotProps = {
  /** The item it fills, such as "Photo 1". Names the box, the picker, the link field and the remove button. */
  label: string;
  state: FileSlotState;
  accept: string; typeLabel: string; maxBytes: number;
  /** The one-line rule under the prompt, such as "JPG, PNG or WebP, up to 10 MB". */
  hint: string;
  onFile: (file: File) => void;
  /** The empty box takes several files at once (issue #820): called for two or more, with the files that pass the rules and the ones that do not. */
  onFiles?: (files: File[], refused: File[]) => void;
  /** A refused file (wrong type, too large, empty), in words. */
  onReject: (message: string) => void;
  onRemove: () => void;
  /** Link mode: a URL field takes the box's place. */
  link?: { active: boolean; value: string; onToggle: (active: boolean) => void; onChange: (value: string) => void; preview?: ReactNode };
  /** The slot's own problem, shown under it (for example "Add photo 2"), read when focus reaches the slot. */
  error?: string;
  /** The slot blocks sending: its main control carries `data-problem`, so a form can move focus to it. A refusal message alone does not. */
  flagged?: boolean;
  /** A file just refused (wrong type, too large, more than one): shown with `error` and announced, since focus stays on Choose file. Other errors are read when focus reaches them. */
  refusal?: string;
  disabled?: boolean;
};

/**
 * One file for one item: an empty box to click or drop on with "Choose file" and "or paste a link", then a 16:9 frame with the file's preview (the upload's
 * progress runs along its bottom edge), its name, a done tick and a remove button. A failed upload says why and offers to choose again. A typed link shows
 * `link.preview` in the same frame above the field. The upload itself is the caller's: this only reports the file.
 */
export function FileSlot({ label, state, accept, typeLabel, maxBytes, hint, onFile, onFiles, onReject, onRemove, link, error: problem = "", refusal = "", flagged = false, disabled = false }: FileSlotProps) {
  const id = "slot-" + useId().replaceAll(":", ""), input = useRef<HTMLInputElement>(null), [dragging, setDragging] = useState(false);
  const error = refusal || problem, errorId = error ? id + "-error" : undefined, item = label.toLowerCase();
  const chooseButton = useRef<HTMLButtonElement>(null), removeButton = useRef<HTMLButtonElement>(null), urlInput = useRef<HTMLInputElement>(null);
  const choose = () => input.current?.click();
  const rules = { accept, maxBytes, maxFiles: 1, typeLabel }, several = Boolean(onFiles) && state.kind === "empty";
  function take(files: File[]) {
    if (!files.length) return;
    if (several && files.length > 1) {
      const passes = (file: File) => !checkFiles([file], rules);
      onFiles?.(files.filter(passes), files.filter(file => !passes(file)));
      return;
    }
    // One file per box: a second file is refused in words, never dropped quietly.
    const problem = checkFiles(files, rules);
    if (problem) onReject(problem); else onFile(files[0]);
  }
  // Every change of state swaps the buttons, so the one with focus can go (Choose file when an upload starts, the × when the file is removed, the link switch).
  // When focus falls to the page, it goes to this box's main control instead: the link field, Choose file, or the × of the file in it.
  // Only the changes the player made here move focus (picking a file, the link switch, a remove); an upload finishing on its own never pulls focus back.
  const view = link?.active && state.kind === "empty" ? "link" : state.kind, before = useRef(view);
  useEffect(() => {
    const was = before.current;
    if (was === view) return;
    before.current = view;
    const byPlayer = was === "empty" || was === "link" || view === "empty" || (was === "error" && view === "uploading");
    if (!byPlayer || (document.activeElement && document.activeElement !== document.body)) return;
    (view === "link" ? urlInput.current : view === "empty" ? chooseButton.current : removeButton.current)?.focus();
  }, [view]);
  const announcement = refusal || (state.kind === "uploading" ? `Uploading ${item}.` : state.kind === "done" ? `${label} uploaded.` : "");
  // One live region, mounted in every state, so the change of text is what a screen reader announces.
  const live = <span className="sr-only" role="status">{announcement}</span>;
  const message = error && <p id={errorId} className="field-error">{error}</p>;
  // A file dropped anywhere on the box (empty or filled) is taken here, never opened by the browser in place of the form.
  const dropProps = {
    onDragOver: (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); if (!disabled && view !== "link" && state.kind !== "uploading") setDragging(true); },
    onDragLeave: (event: DragEvent<HTMLDivElement>) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); },
    onDrop: (event: DragEvent<HTMLDivElement>) => { event.preventDefault(); setDragging(false); if (!disabled && view !== "link" && state.kind !== "uploading") take([...event.dataTransfer.files]); },
  };
  const picker = <input ref={input} type="file" accept={accept} multiple={several} className="sr-only" tabIndex={-1} aria-hidden="true" disabled={disabled}
    onChange={event => { take([...(event.target.files ?? [])]); event.target.value = ""; }} />;

  if (view === "link" && link) return (
    <div className={cx("ds-file-slot ds-file-slot--link", error && "is-error")} {...dropProps}>
      {link.preview && <div className="ds-file-slot__frame">{link.preview}</div>}
      <label className="ds-file-slot__label" htmlFor={id + "-link"}>{label} link</label>
      <input ref={urlInput} id={id + "-link"} data-problem={flagged || undefined} className="ds-file-slot__url" type="url" inputMode="url" autoComplete="off" placeholder="https://" value={link.value} disabled={disabled}
        aria-invalid={error ? true : undefined} aria-describedby={errorId} onChange={event => link.onChange(event.target.value)} />
      <button type="button" className="ds-file-slot__switch" disabled={disabled} onClick={() => { link.onChange(""); link.onToggle(false); }}>Upload a file instead</button>
      {message}
      {live}
    </div>
  );

  if (state.kind === "empty") return (
    <div className={cx("ds-file-slot", dragging && "is-dragging", error && "is-error")} {...dropProps}>
      {picker}
      <div className="ds-file-slot__drop" onClick={() => !disabled && choose()}>
        <Icon name="upload" size={20} className="ds-file-slot__icon" />
        <p className="ds-file-slot__prompt">{several ? "Click or drag files" : "Click or drag a file"}</p>
        <p className="ds-file-slot__hint">{hint}</p>
      </div>
      <div className="ds-file-slot__actions">
        <Button ref={chooseButton} type="button" size="small" variant="secondary" disabled={disabled} aria-describedby={errorId} data-problem={flagged || undefined} aria-label={`Choose ${several ? "files" : "file"} for ${item}`} onClick={choose}>{several ? "Choose files" : "Choose file"}</Button>
        {link && <button type="button" className="ds-file-slot__switch" disabled={disabled} onClick={() => link.onToggle(true)}>or paste a link</button>}
      </div>
      {message}
      {live}
    </div>
  );

  return (
    <div className={cx("ds-file-slot ds-file-slot--filled", dragging && "is-dragging", (state.kind === "error" || error) && "is-error")} {...dropProps}>
      {picker}
      <div className="ds-file-slot__frame">
        {state.kind !== "error" && state.preview ? state.preview
          : <span className="ds-file-slot__blank" aria-hidden="true"><Icon name={state.kind === "error" ? "warning-circle" : "file-image"} size={24} /></span>}
        {state.kind === "uploading" && (
          <div className="ds-file-slot__bar" role="progressbar" aria-label={`Uploading ${item}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.progress}>
            <span style={{ width: Math.min(100, Math.max(0, state.progress)) + "%" }} />
          </div>
        )}
      </div>
      <div className="ds-file-slot__file">
        <div className="ds-file-slot__meta">
          <p className="ds-file-slot__name" title={state.name}>{state.name}</p>
          {state.kind === "uploading" && <p className="ds-file-slot__size"><span>{fileSizeText(state.size)}</span><span>{Math.round(state.progress)}%</span></p>}
          {state.kind === "done" && <p className="ds-file-slot__size">{[fileSizeText(state.size), state.detail].filter(Boolean).map((part, at) => <span key={at}>{part}</span>)}</p>}
          {state.kind === "error" && <p className="ds-file-slot__problem" role="alert">{state.problem}</p>}
        </div>
        {state.kind === "done" && <Icon name="check-circle" size={20} weight="fill" className="ds-file-slot__done" />}
        <IconButton ref={removeButton} aria-label={state.kind === "uploading" ? `Cancel upload of ${item}` : `Remove ${item}`} aria-describedby={errorId} className="ds-file-slot__remove" disabled={disabled} onClick={onRemove}><Icon name="close" size={16} /></IconButton>
      </div>
      {state.kind === "error" && <Button type="button" size="small" variant="secondary" disabled={disabled} data-problem={flagged || undefined} aria-label={`Choose another file for ${item}`} onClick={choose}>Choose another file</Button>}
      {message}
      {live}
    </div>
  );
}

/** A list of numbered rows ("Photos", "Clips"): its heading with how many are in, an optional one-line intro, the rows, then the add button while there is room. */
export function FootageSection({ title, count, intro, addLabel, onAdd, disabled = false, children }: {
  title: string; count?: ReactNode; intro?: ReactNode;
  /** Omit, or leave `onAdd` out, when the list is full. */
  addLabel?: string; onAdd?: () => void;
  /** Keeps the add button in place but inactive (while the form sends). */
  disabled?: boolean;
  children?: ReactNode;
}) {
  const id = "section-" + useId().replaceAll(":", "");
  return (
    // A file dropped between the boxes is not opened by the browser in place of the form.
    <section className="ds-footage-section" aria-labelledby={id} onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <div className="ds-footage-section__head">
        <h3 id={id} className="ds-footage-section__title" tabIndex={-1}>{title}</h3>
        {count !== undefined && <span className="ds-footage-section__count">{count}</span>}
      </div>
      {intro && <p className="ds-footage-section__intro">{intro}</p>}
      <div className="ds-footage-section__rows">{children}</div>
      {onAdd && addLabel && <Button type="button" size="small" variant="secondary" icon="plus" className="ds-footage-section__add" disabled={disabled} onClick={onAdd}>{addLabel}</Button>}
    </section>
  );
}

/** One numbered item of a form ("Photo 1", "Clip 2"): its heading, the file on the left and its fields on the right, a divider under it. Stacks on a phone. */
export function FootageRow({ title, optional = false, onRemove, removeLabel, disabled = false, slot, children }: {
  title: string; optional?: boolean; disabled?: boolean;
  /** Removes the whole row (an extra one past the minimum). */
  onRemove?: () => void; removeLabel?: string;
  slot: ReactNode; children?: ReactNode;
}) {
  const id = "row-" + useId().replaceAll(":", "");
  return (
    <div className="ds-footage-row" role="group" aria-labelledby={id}>
      <div className="ds-footage-row__head">
        <h4 id={id} className="ds-footage-row__title" tabIndex={-1}>{title}{optional && <span className="ds-footage-row__tag">Optional</span>}</h4>
        {onRemove && <button type="button" className="ds-footage-row__remove" disabled={disabled} onClick={onRemove}><Icon name="close" size={14} />{removeLabel ?? `Remove ${title.toLowerCase()}`}</button>}
      </div>
      <div className={cx("ds-footage-row__body", !children && "ds-footage-row__body--slot-only")}>
        <div className="ds-footage-row__slot">{slot}</div>
        {children && <div className="ds-footage-row__fields">{children}</div>}
      </div>
    </div>
  );
}

/**
 * The length of a linked video under its row's heading (issue #877): being read, read ("Length 1:20"), or why it could not be read with a button to try again.
 * The button is the row's problem for `focusFirstProblem`. Pressing it moves focus to this line, since the button goes while the length is read again.
 */
export function FootageLength({ label, state, children, onRetry, disabled = false }: {
  /** The item it belongs to, such as "Clip 1". Names the button. */
  label: string; state: "reading" | "read" | "failed"; children: ReactNode; onRetry?: () => void; disabled?: boolean;
}) {
  const line = useRef<HTMLDivElement>(null);
  return (
    <div ref={line} tabIndex={-1} className={`ds-footage-length is-${state}`}>
      <p className="ds-footage-length__text" role="status"><Icon name={state === "read" ? "check-circle" : state === "failed" ? "warning-circle" : "clock"} size={16} /><span>{children}</span></p>
      {state === "failed" && onRetry && <Button type="button" size="small" variant="secondary" icon="refresh" disabled={disabled} data-problem aria-label={`Try again to read the length of ${label.toLowerCase()}`} onClick={() => { line.current?.focus(); onRetry(); }}>Try again</Button>}
    </div>
  );
}

/**
 * An item of a long list on one line (issue #820): its number, what is in it and how it stands, with Edit to open the whole row. 80 clips then stay a list a phone can scroll.
 * `state` picks the mark in front; `note` says it in words.
 */
export function FootageSummaryRow({ title, name, note, state, onEdit, onRemove, disabled = false }: {
  title: string; name: string; note: string; state: "done" | "uploading" | "reading" | "needed"; onEdit: () => void; onRemove?: () => void; disabled?: boolean;
}) {
  const id = "row-" + useId().replaceAll(":", ""), item = title.toLowerCase();
  return (
    <div className="ds-footage-row ds-footage-row--summary" role="group" aria-labelledby={id}>
      <Icon name={state === "done" ? "check-circle" : state === "needed" ? "warning-circle" : state === "reading" ? "clock" : "upload"} size={18} className={`ds-footage-row__mark is-${state}`} />
      <div className="ds-footage-row__summary">
        <h4 id={id} className="ds-footage-row__title" tabIndex={-1}>{title}</h4>
        <p className="ds-footage-row__name" title={name}>{name}</p>
        <p className={cx("ds-footage-row__note", state === "needed" && "is-needed")}>{note}</p>
      </div>
      <Button type="button" size="small" variant="secondary" disabled={disabled} aria-label={`Edit ${item}`} onClick={onEdit}>Edit</Button>
      {onRemove && <IconButton aria-label={`Remove ${item}`} disabled={disabled} onClick={onRemove}><Icon name="close" size={16} /></IconButton>}
    </div>
  );
}

/** After a row is added or removed: focus the heading of row `index` in `container` (the new row, the row above, or the new first row), else its section's add button. */
export function focusFootageRow(container: HTMLElement | null, index: number) {
  const headings = container?.querySelectorAll<HTMLElement>(".ds-footage-row__title");
  (headings?.[Math.max(0, Math.min(index, (headings?.length ?? 1) - 1))] ?? container?.querySelector<HTMLElement>(".ds-footage-section__add"))?.focus();
}

/** Moves focus to the first field or file slot that blocks sending, in page order: a field marked invalid or a FileSlot marked `flagged`. */
export function focusFirstProblem(container: HTMLElement | null) {
  container?.querySelector<HTMLElement>('[aria-invalid="true"]:not([type=hidden]), [data-problem]')?.focus();
}

export type ReadinessItem = { id: string; label: string; done: boolean };

/**
 * What a form still needs, next to its send button: each requirement with an open circle or a tick, and one line that says how many are left or that it is ready.
 * Only the summary line is live, so a screen reader hears "2 things left" rather than the whole list on every key press.
 */
export function ReadinessList({ items, title = "Before you send", readyText = "Ready to send" }: { items: readonly ReadinessItem[]; title?: string; readyText?: string }) {
  const left = items.filter(item => !item.done).length;
  return (
    <div className={cx("ds-readiness", !left && "is-ready")}>
      <p className="ds-readiness__title">{title}</p>
      <ul className="ds-readiness__list" role="list">
        {items.map(item => (
          <li key={item.id} className={cx("ds-readiness__item", item.done && "is-done")}>
            <Icon name={item.done ? "check-circle" : "circle-dashed"} size={16} className="ds-readiness__mark" />
            <span>{item.label}<span className="sr-only">{item.done ? ", done" : ", still needed"}</span></span>
          </li>
        ))}
      </ul>
      <p className="ds-readiness__summary" role="status">{left ? `${left} ${left === 1 ? "thing" : "things"} left` : readyText}</p>
    </div>
  );
}

/** An object URL for `file` while it is shown, freed when the file changes or the component goes. "" without a file. */
function useObjectUrl(file?: File | null) {
  const [made, setMade] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setMade({ file, url });
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return file && made?.file === file ? made.url : "";
}

type Poster = { src: string; poster: string; seconds: number | null; failed: boolean };
/**
 * The first frame of a video as a still: a detached video element with `preload="metadata"` seeks to half a second (or half a short clip) and the frame is
 * drawn on a canvas. Its length comes with it. `failed` when the browser cannot read the video or draw its frame (an error, an empty frame, a canvas it
 * refuses, or no frame within 6 seconds for a file on the device or 15 for a portal file, as Safari may stop at the metadata), so the caller can show its fallback instead of waiting for good.
 * Same-origin sources only (an object URL or a portal file).
 */
function useVideoPoster(src: string): Poster {
  const [result, setResult] = useState<Poster>({ src: "", poster: "", seconds: null, failed: false });
  useEffect(() => {
    if (!src) return;
    let gone = false;
    const video = document.createElement("video");
    const seconds = () => (Number.isFinite(video.duration) ? Math.floor(video.duration) : null);
    const fail = () => { if (!gone) setResult({ src, poster: "", seconds: seconds(), failed: true }); };
    // A file on the device decodes at once; a portal file may need the network first.
    const timer = window.setTimeout(fail, src.startsWith("blob:") ? 6000 : 15000);
    video.muted = true; video.playsInline = true; video.preload = "metadata";
    video.onloadedmetadata = () => { const length = video.duration; video.currentTime = Number.isFinite(length) && length > 0 ? Math.min(0.5, length / 2) : 0; };
    video.onseeked = () => {
      if (gone) return;
      window.clearTimeout(timer);
      const width = video.videoWidth, height = video.videoHeight, context = width && height ? document.createElement("canvas").getContext("2d") : null;
      if (!context) { fail(); return; }
      try {
        const scale = Math.min(1, 640 / width), canvas = context.canvas;
        canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        setResult({ src, poster: canvas.toDataURL("image/jpeg", 0.82), seconds: seconds(), failed: false });
      } catch { fail(); }
    };
    video.onerror = () => { window.clearTimeout(timer); fail(); };
    video.src = src;
    video.load();
    return () => { gone = true; window.clearTimeout(timer); video.onloadedmetadata = null; video.onseeked = null; video.onerror = null; video.removeAttribute("src"); video.load(); };
  }, [src]);
  return result.src === src ? result : { src, poster: "", seconds: null, failed: false };
}

const LINK_ICON: Record<ReturnType<typeof mediaProvider>["provider"], IconName> = { youtube: "youtube-logo", drive: "google-drive-logo", other: "link" };

/**
 * The 16:9 still in a FileSlot's frame, the same size for every kind: a photo cover-cropped; a clip's first frame with its length; a link's YouTube still,
 * or the provider's icon and host for any other link. A file still on the device (`file`) shows at once, before its upload ends. Anything that cannot load
 * falls back to an icon and a short reason, never a broken image. With `label` the still is a button that opens the full photo, the clip with its controls,
 * or the link (`MediaPreview`), as the tiles before it did.
 */
export function FootageThumbnail({ kind, src = "", file, durationSeconds = null, label }: {
  kind: "photo" | "clip" | "link";
  /** The file's portal URL, or the typed link. */
  src?: string;
  /** The picked file, shown from the device while it uploads. */
  file?: File | null;
  /** A clip's length when the caller knows it; otherwise it is read with the frame. */
  durationSeconds?: number | null;
  /** Names the item ("Clip 2") and makes the still open it in a preview. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const local = useObjectUrl(kind === "link" ? null : file), url = local || src.trim();
  const poster = useVideoPoster(kind === "clip" ? url : "");
  const still = kind === "photo" ? url : kind === "clip" ? poster.poster : youtubeThumbnail(url);
  const [broken, setBroken] = useState("");
  const failed = (kind === "clip" && poster.failed) || (Boolean(still) && broken === still);
  const length = kind === "clip" ? durationSeconds ?? poster.seconds : null;
  let face: ReactNode;
  if (kind === "link" && (!still || failed)) {
    const { provider, host } = mediaProvider(url);
    face = <span className="ds-thumb ds-thumb--link" data-kind="link"><Icon name={LINK_ICON[provider]} size={26} />{host && <span className="ds-thumb__note">{host}</span>}</span>;
  } else if (kind === "photo" && !url && file) {
    // A picked photo whose object URL is made on the next render: a quiet frame, not "No preview".
    face = <span className="ds-thumb" data-kind="photo"><span className="ds-thumb__wait" aria-hidden="true"><Icon name="file-image" size={26} /></span></span>;
  } else if (failed || (kind === "photo" && !url)) {
    face = (
      <span className="ds-thumb ds-thumb--fallback" data-kind={kind} data-thumb-fallback="">
        <Icon name={kind === "photo" ? "file-image" : "film"} size={26} /><span className="ds-thumb__note">No preview</span>
        {length !== null && <span className="ds-thumb__length">{mediaDuration(length)}</span>}
      </span>
    );
  } else {
    face = (
      <span className="ds-thumb" data-kind={kind}>
        {still ? <img className="ds-thumb__image" src={still} alt="" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(still)} />
          : <span className="ds-thumb__wait" aria-hidden="true"><Icon name="film" size={26} /></span>}
        {kind !== "photo" && still && <span className="ds-thumb__play" aria-hidden="true"><Icon name="play" size={16} weight="fill" /></span>}
        {length !== null && <span className="ds-thumb__length">{mediaDuration(length)}</span>}
      </span>
    );
  }
  if (!label || !url) return face;
  return (
    <>
      <button type="button" className="ds-thumb-button" aria-label={`Open ${label.toLowerCase()}`} onClick={() => setOpen(true)}>{face}</button>
      {open && <MediaPreview kind={kind} url={url} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

export type PrepItem = { id: string; icon: IconName; title: string; text: ReactNode };

const prepStored = (key: string) => { try { return window.localStorage.getItem(key) === "closed"; } catch { return false; } };

/**
 * "Before you start": what to have ready before a form, as a short list with an icon each. The player can hide it; the choice is kept on this device under
 * `storageKey`, so a player who has read it once is not shown it again. The heading and the Hide or Show button stay, so it can be opened later.
 * It renders open and reads the choice after mount, so the server's markup and the first client render agree.
 * `pinned` keeps it open with no Hide button, whatever was stored, until the caller knows it was read. A panel that starts pinned stays open when it is let go,
 * so nothing above the player's place collapses.
 */
export function PrepPanel({ title = "Before you start", intro, items, storageKey, pinned = false }: { title?: string; intro?: ReactNode; items: readonly PrepItem[]; storageKey: string; pinned?: boolean }) {
  const id = "prep-" + useId().replaceAll(":", ""), [hidden, setHidden] = useState(false), closed = hidden && !pinned;
  useEffect(() => { if (!pinned && prepStored(storageKey)) setHidden(true); }, [storageKey]);
  function toggle() {
    const next = !closed;
    setHidden(next);
    try { window.localStorage.setItem(storageKey, next ? "closed" : "open"); } catch { /* private mode: it only stays for this visit */ }
  }
  return (
    <section className={cx("ds-prep", closed && "is-closed")} aria-labelledby={id + "-title"}>
      <div className="ds-prep__head">
        <span className="ds-prep__mark" aria-hidden="true"><Icon name="lightbulb" size={18} /></span>
        <h3 id={id + "-title"} className="ds-prep__title">{title}</h3>
        {!pinned && <button type="button" className="ds-prep__toggle" aria-expanded={!closed} aria-controls={id + "-body"} onClick={toggle}>
          {closed ? "Show" : "Hide"}<span className="sr-only"> {title.toLowerCase()}</span><Icon name={closed ? "chevron" : "chevron-up"} size={14} />
        </button>}
      </div>
      <div id={id + "-body"} className="ds-prep__body" hidden={closed}>
        {intro && <p className="ds-prep__intro">{intro}</p>}
        <ul className="ds-prep__items" role="list">
          {items.map(item => (
            <li key={item.id} className="ds-prep__item">
              <span className="ds-prep__icon" aria-hidden="true"><Icon name={item.icon} size={18} /></span>
              <span className="ds-prep__text"><strong>{item.title}</strong><span>{item.text}</span></span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
