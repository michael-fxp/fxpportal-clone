"use client";
import { Button, IconButton } from "./button";
import { Icon } from "./icons";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { cx } from "./internal";
import { Label } from "./ui/label";

export type UploadDropzoneProps = {
  label: string;
  /** Comma-separated MIME types (`image/png`, `image/*`) and extensions (`.pdf`), as in the HTML `accept` attribute. */
  id?: string; accept?: string; maxFiles?: number; maxBytes?: number; help?: string; prompt?: string;
  /** Plain-words name of the accepted files for messages, for example "PDF or Word file". Defaults to a JPG, PNG or WebP image. */
  typeLabel?: string;
  /** Controlled files. Omit to let the component keep the selection. */
  value?: File[]; onChange?: (files: File[]) => void;
  /** External error, for example from form validation. */
  error?: string; disabled?: boolean; className?: string;
  /** Takes over a refused selection: called with the reason, and the field shows no message of its own. For a form that keeps its notices under its own button. */
  onReject?: (message: string) => void;
  /** For a box that takes one kind of document: the details show a non-image file's name once, with nothing where an image's preview goes. Off by default, so other boxes do not change. */
  singleFileName?: boolean;
};

const DEFAULT_ACCEPT = "image/jpeg,image/png,image/webp";
const IMAGE_EXTENSIONS: Record<string, string> = { "image/jpeg": ".jpg,.jpeg", "image/png": ".png", "image/webp": ".webp" };

/** True when the file's MIME type or extension satisfies one `accept` token. Both checks apply to MIME tokens that list known extensions. */
function matches(file: Pick<File, "name" | "type">, token: string) {
  const rule = token.trim().toLowerCase(), name = file.name.toLowerCase(), type = file.type.toLowerCase();
  if (!rule) return false;
  if (rule === "*/*") return true;
  if (rule.startsWith(".")) return name.endsWith(rule);
  if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
  const extensions = IMAGE_EXTENSIONS[rule];
  return type === rule && (!extensions || extensions.split(",").some(extension => name.endsWith(extension)));
}

/** First problem with a candidate selection, or "" when it is acceptable. Pure, so it can be tested without a browser. */
export function checkFiles(candidate: readonly Pick<File, "name" | "type" | "size">[], { accept = DEFAULT_ACCEPT, maxFiles = 1, maxBytes = 10 * 1024 * 1024, typeLabel = "JPG, PNG or WebP image" }: { accept?: string; maxFiles?: number; maxBytes?: number; typeLabel?: string } = {}) {
  const tokens = accept.split(",");
  const plural = typeLabel.endsWith("image") ? typeLabel + "s" : typeLabel.replace(/ file$/, " files");
  if (candidate.length > maxFiles) return maxFiles === 1 ? `Choose one ${typeLabel} at a time.` : `Choose up to ${maxFiles} ${plural}.`;
  if (candidate.some(file => !file.size)) return `Choose a ${typeLabel} that is not empty.`;
  if (candidate.some(file => !tokens.some(token => matches(file, token)))) return `Choose a valid ${typeLabel}.`;
  if (candidate.some(file => file.size > maxBytes)) return `Choose ${maxFiles === 1 ? "a file" : "files"} up to ${Math.round(maxBytes / 1024 / 1024)} MB${maxFiles === 1 ? "" : " each"}.`;
  return "";
}

/** "240 KB" or "2.3 MB". */
export const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB");

/** Image upload field with drag and drop, previews, removal and validation. Files stay local; `onChange` receives the current File[]. */
export function UploadDropzone({ label, id: idProp, accept = DEFAULT_ACCEPT, typeLabel = "JPG, PNG or WebP image", maxFiles = 1, maxBytes = 10 * 1024 * 1024, help = "", prompt = "", value, onChange, error: externalError = "", disabled = false, className, onReject, singleFileName = false }: UploadDropzoneProps) {
  const generated = useId(), id = idProp || "upload-" + generated.replaceAll(":", "");
  const [inner, setInner] = useState<File[]>([]);
  const files = value ?? inner;
  const [message, setMessage] = useState(""), [dragging, setDragging] = useState(false);
  const input = useRef<HTMLInputElement>(null), choose = useRef<HTMLButtonElement>(null), depth = useRef(0);
  const plainLabel = label.replace(/\s*\*$/, ""), error = message || externalError;
  const previews = useMemo(() => files.map(file => URL.createObjectURL(file)), [files]);
  useEffect(() => () => previews.forEach(url => URL.revokeObjectURL(url)), [previews]);

  function apply(incoming: File[] | FileList, append: boolean) {
    const next = Array.from(incoming), candidate = append && maxFiles > 1 ? [...files, ...next] : next;
    const problem = checkFiles(candidate, { accept, maxFiles, maxBytes, typeLabel });
    if (problem && onReject) { setMessage(""); return onReject(problem); }
    if (problem) return setMessage(problem);
    setMessage("");
    if (value === undefined) setInner(candidate);
    onChange?.(candidate);
  }
  const drop = (event: DragEvent) => { event.preventDefault(); depth.current = 0; setDragging(false); if (!disabled && event.dataTransfer.files.length) apply(event.dataTransfer.files, true); };
  const hint = <p id={id + "-help"} className="fine">{help || "JPG, PNG or WebP · Up to 10 MB"}</p>;

  return (
    <div className={cx("upload-component", className)}>
      <Label className="upload-label" htmlFor={id}>{label}</Label>
      <input ref={input} type="file" id={id} name={id} accept={accept} multiple={maxFiles > 1} disabled={disabled} className="sr-only" tabIndex={-1}
        aria-describedby={id + "-help " + id + "-error"} aria-invalid={!!error}
        onChange={event => { event.stopPropagation(); if (event.target.files?.length) apply(event.target.files, true); event.target.value = ""; }} />
      <div className={cx("upload-zone", "fxp-dropzone", dragging && "is-dragover", !!error && "is-error")}
        onDragEnter={event => { event.preventDefault(); depth.current++; setDragging(true); }}
        onDragOver={event => { event.preventDefault(); event.dataTransfer.dropEffect = "copy"; }}
        onDragLeave={event => { event.preventDefault(); if (--depth.current <= 0) { depth.current = 0; setDragging(false); } }}
        onDrop={drop}>
        {files.length > 0 && hint}
        <div hidden={files.length > 0}>
          <Icon name="upload" className="upload-icon" size={28} />
          <p>{prompt || (maxFiles > 1 ? "Drag your photos here, or choose files" : "Drag your image here, or choose a file")}</p>
          {files.length === 0 && hint}
        </div>
        <div className="dropzone-files" aria-live="polite">
          {files.map((file, index) => (
            <div className="file-result" key={file.name + index}>
              {file.type.startsWith("image/") ? <img src={previews[index]} alt={plainLabel + ": " + file.name} /> : singleFileName ? null : <span className="upload-file-name">{file.name}</span>}
              <div className="file-details"><div className="file-name">{file.name}</div><div className="file-size">{sizeText(file.size)}</div></div>
              <IconButton aria-label={"Remove " + file.name}
                onClick={() => { apply(files.filter((_, i) => i !== index), false); choose.current?.focus(); }}><Icon name="close" size={16} /></IconButton>
            </div>
          ))}
        </div>
        <Button ref={choose} type="button" id={id + "-choose"} variant="secondary" size="small" disabled={disabled}
          aria-label={(maxFiles > 1 ? "Choose files for " : "Choose file for ") + plainLabel} aria-invalid={!!error} aria-describedby={id + "-help " + id + "-error"}
          onClick={() => input.current?.click()}>
          {files.length ? (maxFiles > 1 ? "Add photos" : "Replace file") : maxFiles > 1 ? "Choose files" : "Choose file"}
        </Button>
      </div>
      <p id={id + "-error"} className="field-error" role="alert" hidden={!error}>{error}</p>
    </div>
  );
}
