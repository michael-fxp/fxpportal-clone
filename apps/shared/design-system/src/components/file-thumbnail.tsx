"use client";
import { useState } from "react";
import { Icon } from "./icons";

/** Clickable private-file preview. PDFs and failed images retain an accessible open action. */
export function FileThumbnail({ src, type, label, onOpen }: { src: string; type: string; label: string; onOpen: () => void }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const image = type.startsWith("image/") && failedSrc !== src;
  return (
    <button type="button" className="ds-file-thumbnail" onClick={onOpen} aria-label={`Open ${label}`}>
      {image
        ? <img src={src} alt={label} loading="lazy" onError={() => setFailedSrc(src)} />
        : <span className="ds-file-thumbnail__fallback"><Icon name={type === "application/pdf" ? "file-pdf" : "file-image"} size={36} /><span>{type === "application/pdf" ? "PDF receipt" : "Preview unavailable"}</span></span>}
      <span className="ds-file-thumbnail__action"><Icon name="external-link" size={16} /> Open receipt</span>
    </button>
  );
}
