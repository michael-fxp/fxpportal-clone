"use client";
import { useState } from "react";
import { Icon } from "./icons";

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
