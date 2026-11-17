"use client";
import { useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { Icon } from "./icons";
import { pdfWorkerSrc } from "./pdf-modal";

/**
 * A PDF's first page as a small preview (player CV card): a button that opens the file, usually in `PdfModal`. Drawn with react-pdf, no text or annotation layer.
 * While the page loads, and if it cannot load, a PDF icon shows in its place. `label` is the text under the page and names the button.
 * Browser only: import it with `next/dynamic` and `ssr: false`, from `@fxp/design-system/pdf`.
 */
export function PdfThumbnail({ src, label, width = 160, workerSrc, onOpen }: { src: string; label: string; width?: number; workerSrc?: string; onOpen: () => void }) {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc ?? pdfWorkerSrc();
  const [failed, setFailed] = useState(false);
  const placeholder = <span className="ds-pdf-thumbnail__placeholder" style={{ width, height: Math.round(width * 1.414) }}><Icon name="file-pdf" size={32} /></span>;
  return (
    <button type="button" className="ds-pdf-thumbnail" onClick={onOpen} aria-label={`Open ${label}`}>
      <span className="ds-pdf-thumbnail__page">
        {failed ? placeholder : <Document file={src} suspense={false} loading={placeholder} error={placeholder} onLoadError={() => setFailed(true)} onSourceError={() => setFailed(true)}>
          <Page pageNumber={1} suspense={false} width={width} renderTextLayer={false} renderAnnotationLayer={false} loading={placeholder} />
        </Document>}
      </span>
      <span className="ds-pdf-thumbnail__label"><Icon name="file-pdf" size={16} /> {label}</span>
    </button>
  );
}
