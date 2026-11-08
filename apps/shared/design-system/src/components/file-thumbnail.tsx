"use client";
import { useState } from "react";
import { buttonClass } from "./button";
import { Icon } from "./icons";
import { Modal } from "./modal";

export type FileThumbnailProps = {
  src: string;
  type: string;
  /** Accessible description of the document, including its owner when relevant. */
  label: string;
  title?: string;
  description?: string;
  actionLabel?: string;
  onOpen: () => void;
};

/** One attachment, one open action. Uses the authenticated source directly, including in the image preview. */
export function FileThumbnail({ src, type, label, title = label, description, actionLabel = "Open file", onOpen }: FileThumbnailProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const image = type.startsWith("image/") && failedSrc !== src;
  return (
    <button type="button" className="ds-file-thumbnail" onClick={onOpen} aria-label={`${actionLabel}: ${label}`}>
      <span className="ds-file-thumbnail__preview">
        {image
          ? <img src={src} alt="" loading="lazy" onError={() => setFailedSrc(src)} />
          : <span className="ds-file-thumbnail__fallback"><Icon name={type === "application/pdf" ? "file-pdf" : "file-image"} size={32} />{type !== "application/pdf" && <span>No preview</span>}</span>}
      </span>
      <span className="ds-file-thumbnail__details">
        <strong className="ds-file-thumbnail__title">{title}</strong>
        {description && <span className="ds-file-thumbnail__meta">{description}</span>}
        {!image && type.startsWith("image/") && <span className="ds-file-thumbnail__meta">Preview unavailable. Open the file to view it.</span>}
        <span className="ds-file-thumbnail__action">{actionLabel}<Icon name="external-link" size={16} /></span>
      </span>
    </button>
  );
}

/**
 * A file in a large modal: a PDF in a frame, anything else as an image, and a link to open it in a new tab. The source is used directly, so a private,
 * authenticated route works. Mount it only while it should be open; `label` names the document for assistive technology.
 */
export function FileViewerModal({ src, type, label, title = "File", description, openLabel = "Open in new tab", onClose }: {
  src: string; type: string; label: string; title?: string; description?: string; openLabel?: string; onClose: () => void;
}) {
  return (
    <Modal open size="xl" title={title} description={description} onClose={onClose}
      footer={<a className={buttonClass({ variant: "secondary" })} href={src} target="_blank" rel="noopener noreferrer">{openLabel}</a>}>
      {type === "application/pdf" ? <iframe className="ds-file-viewer" src={src} title={label} /> : <img className="ds-file-viewer" src={src} alt={label} />}
    </Modal>
  );
}
