"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { PdfModalFrame } from "./pdf-modal-frame";
import type { PdfModalState } from "./pdf-modal-frame";

/*
 * pdf.js options (plan 0104): none. pdfjs-dist 6 has no `eval` font path any more (its `isEvalSupported` option is gone, so there is nothing to turn off),
 * and with no `cMapUrl`, `standardFontDataUrl`, `iccUrl` or `wasmUrl` it fetches nothing but the PDF itself: no CDN, no other host.
 */

/** Where the portal serves the pdf.js worker: `public/pdfjs/`, copied from the installed `pdfjs-dist` with its version in the file name. */
export const pdfWorkerSrc = (base = "/pdfjs") => `${base}/pdf.worker.${pdfjs.version}.min.mjs`;

/**
 * A PDF in a modal (plan 0104), drawn with react-pdf: every page in a scroll area at the modal's width, zoom in and out, and a counter for the page in view.
 * The footer has "Open in new tab" and "Download". `onLoad` runs once the document has loaded (not on the click that opened the modal); `onOpenInNewTab` runs on that link.
 * Browser only: import it with `next/dynamic` and `ssr: false`, from `@fxp/design-system/pdf`, so the viewer loads only when a modal opens.
 */
export function PdfModal({ open = true, title, src, downloadName, workerSrc, onClose, onLoad, onOpenInNewTab }: {
  open?: boolean; title: string; src: string; downloadName?: string;
  /** The worker URL. Defaults to the self-hosted, versioned worker under `/pdfjs`. */
  workerSrc?: string;
  onClose: () => void; onLoad?: () => void; onOpenInNewTab?: () => void;
}) {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc ?? pdfWorkerSrc();
  const [state, setState] = useState<PdfModalState>("loading"), [total, setTotal] = useState(0), [page, setPage] = useState(1), [zoom, setZoom] = useState(1);
  const [width, setWidth] = useState(0);
  const scroller = useRef<HTMLDivElement | null>(null), pages = useRef(new Map<number, HTMLDivElement>());

  // The page width follows the scroll area's width (fit width), times the zoom.
  const measure = useCallback((node: HTMLDivElement | null) => {
    scroller.current = node;
    if (!node) return;
    const read = () => setWidth(node.clientWidth);
    read();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // The page in view is the one that shows the most of itself in the scroll area.
  useEffect(() => {
    const root = scroller.current?.closest(".ds-pdf-modal__scroll") ?? null;
    if (!total || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<number, number>();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) seen.set(Number((entry.target as HTMLElement).dataset.page), entry.intersectionRatio);
      let best = 1, ratio = -1;
      for (const [number, value] of seen) if (value > ratio) { best = number; ratio = value; }
      setPage(best);
    }, { root, threshold: [0, 0.25, 0.5, 0.75, 1] });
    for (const node of pages.current.values()) observer.observe(node);
    return () => observer.disconnect();
  }, [total, width, zoom]);

  if (!open) return null;
  const pageWidth = width ? Math.max(120, Math.floor((width - 2) * zoom)) : undefined;
  return (
    <PdfModalFrame title={title} src={src} downloadName={downloadName} state={state} page={page} total={total} zoom={zoom} onZoom={setZoom} onClose={onClose} onOpenInNewTab={onOpenInNewTab}>
      <div ref={measure} className="ds-pdf-modal__pages">
        <Document file={src} suspense={false} loading={null} error={null}
          onLoadSuccess={document => { setTotal(document.numPages); setState("ready"); onLoad?.(); }}
          onLoadError={() => setState("error")} onSourceError={() => setState("error")}>
          {Array.from({ length: total }, (_, index) => (
            <div key={index + 1} className="ds-pdf-modal__page" data-page={index + 1} ref={node => { if (node) pages.current.set(index + 1, node); else pages.current.delete(index + 1); }}>
              <Page pageNumber={index + 1} suspense={false} width={pageWidth} renderTextLayer={false} renderAnnotationLayer={false} loading={null} />
            </div>
          ))}
        </Document>
      </div>
    </PdfModalFrame>
  );
}
