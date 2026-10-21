"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";
import { cx } from "./internal";

export type UploadDropzoneProps = {
  label: string;
  id?: string; accept?: string; maxFiles?: number; maxBytes?: number; help?: string; prompt?: string;
  /** Controlled files. Omit to let the component keep the selection. */
  value?: File[]; onChange?: (files: File[]) => void;
  /** External error, for example from form validation. */
  error?: string; disabled?: boolean; className?: string;
};

const sizeText = (bytes: number) => (bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB");

/** Image upload field with drag and drop, previews, removal and validation. Files stay local; `onChange` receives the current File[]. */
export function UploadDropzone({ label, id: idProp, accept = "image/jpeg,image/png,image/webp", maxFiles = 1, maxBytes = 10 * 1024 * 1024, help = "", prompt = "", value, onChange, error: externalError = "", disabled = false, className }: UploadDropzoneProps) {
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
    const types = accept.split(",");
    if (candidate.length > maxFiles) return setMessage(maxFiles === 1 ? "Choose one image at a time." : `Choose up to ${maxFiles} photos.`);
    if (candidate.some(file => !types.includes(file.type) || !file.size || !/\.(jpe?g|png|webp)$/i.test(file.name))) return setMessage("Choose a valid JPG, PNG or WebP image.");
    if (candidate.some(file => file.size > maxBytes)) return setMessage(`Choose images up to ${Math.round(maxBytes / 1024 / 1024)} MB each.`);
    setMessage("");
    if (value === undefined) setInner(candidate);
    onChange?.(candidate);
  }
  const drop = (event: DragEvent) => { event.preventDefault(); depth.current = 0; setDragging(false); if (!disabled && event.dataTransfer.files.length) apply(event.dataTransfer.files, true); };
  const hint = <p id={id + "-help"} className="fine">{help || "JPG, PNG or WebP · Up to 10 MB"}</p>;

  return (
    <div className={cx("upload-component", className)}>
      <label className="upload-label" htmlFor={id}>{label}</label>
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
          <svg className="upload-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" /></svg>
          <p>{prompt || (maxFiles > 1 ? "Drag your photos here, or choose files" : "Drag your image here, or choose a file")}</p>
          {files.length === 0 && hint}
        </div>
        <div className="dropzone-files" aria-live="polite">
          {files.map((file, index) => (
            <div className="file-result" key={file.name + index}>
              <img src={previews[index]} alt={plainLabel + ": " + file.name} />
              <div className="file-details"><div className="file-name">{file.name}</div><div className="file-size">{sizeText(file.size)}</div></div>
              <button type="button" className="btn btn-icon" aria-label={"Remove " + file.name}
                onClick={() => { apply(files.filter((_, i) => i !== index), false); choose.current?.focus(); }}>×</button>
            </div>
          ))}
        </div>
        <button ref={choose} type="button" id={id + "-choose"} className="btn btn-outline btn-sm" disabled={disabled}
          aria-label={(maxFiles > 1 ? "Choose files for " : "Choose file for ") + plainLabel} aria-invalid={!!error} aria-describedby={id + "-help " + id + "-error"}
          onClick={() => input.current?.click()}>
          {files.length ? (maxFiles > 1 ? "Add photos" : "Replace file") : maxFiles > 1 ? "Choose files" : "Choose file"}
        </button>
      </div>
      <p id={id + "-error"} className="field-error" role="alert" hidden={!error}>{error}</p>
    </div>
  );
}
