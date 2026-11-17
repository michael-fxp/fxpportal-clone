"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { PdfModalFrame } from "./pdf-modal-frame";
import type { PdfModalState, PdfZoom } from "./pdf-modal-frame";

/*
 * pdf.js options (plan 0104): none. pdfjs-dist 6 has no `eval` font path any more (its `isEvalSupported` option is gone, so there is nothing to turn off),
 * and with no `cMapUrl`, `standardFontDataUrl`, `iccUrl` or `wasmUrl` it fetches nothing but the PDF itself: no CDN, no other host.
 */

/** Where the portal serves the pdf.js worker: `public/pdfjs/`, copied from the installed `pdfjs-dist` with its version in the file name. */
export const pdfWorkerSrc = (base = "/pdfjs") => `${base}/pdf.worker.${pdfjs.version}.min.mjs`;

/**
 * A PDF in a modal (plan 0104), drawn with react-pdf: every page in a scroll area, a zoom dropdown ("Fit to width", the default, or 50% to 200% of the page's own size)
 * with zoom out and zoom in in the middle of the toolbar, and a counter for the page in view. No footer: no "Open in new tab" or "Download" (plan 0104, change 1).
 * `onLoad` runs once the document has loaded (not on the click that opened the modal). A load error shows a message and "Try again", which loads the document again.
 * Browser only: import it with `next/dynamic` and `ssr: false`, from `@fxp/design-system/pdf`, so the viewer loads only when a modal opens.
 */
export function PdfModal({ open = true, title, src, copyLink, workerSrc, onClose, onLoad }: {
  open?: boolean; title: string; src: string;
  /** A link to copy from the toolbar (see `PdfModalFrame`). */
  copyLink?: string;
  /** The worker URL. Defaults to the self-hosted, versioned worker under `/pdfjs`. */
  workerSrc?: string;
  onClose: () => void; onLoad?: () => void;
}) {
  pdfjs.GlobalWorkerOptions.workerSrc = workerSrc ?? pdfWorkerSrc();
  const [state, setState] = useState<PdfModalState>("loading"), [total, setTotal] = useState(0), [page, setPage] = useState(1), [zoom, setZoom] = useState<PdfZoom>("fit");
  const [width, setWidth] = useState(0), [natural, setNatural] = useState(0), [attempt, setAttempt] = useState(0);
  const scroller = useRef<HTMLDivElement | null>(null), pages = useRef(new Map<number, HTMLDivElement>());

  // "Fit to width" follows the scroll area's width.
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
  const fitWidth = width ? Math.max(120, Math.floor(width - 2)) : undefined;
  const fitScale = fitWidth && natural ? fitWidth / natural : undefined;
  // A preset draws at that share of the page's own size; "fit" draws at the scroll area's width.
  const sizing = zoom === "fit" ? { width: fitWidth } : { scale: zoom };
  const retry = () => { setState("loading"); setTotal(0); setPage(1); setAttempt(value => value + 1); };
  return (
    <PdfModalFrame title={title} copyLink={copyLink} state={state} page={page} total={total} zoom={zoom} fitScale={fitScale} onZoom={setZoom} onRetry={retry} onClose={onClose}>
      <div ref={measure} className="ds-pdf-modal__pages">
        <Document key={attempt} file={src} suspense={false} loading={null} error={null}
          onLoadSuccess={document => { setTotal(document.numPages); setState("ready"); onLoad?.(); }}
          onLoadError={() => setState("error")} onSourceError={() => setState("error")}>
          {Array.from({ length: total }, (_, index) => (
            <div key={index + 1} className="ds-pdf-modal__page" data-page={index + 1} ref={node => { if (node) pages.current.set(index + 1, node); else pages.current.delete(index + 1); }}>
              <Page pageNumber={index + 1} suspense={false} {...sizing} renderTextLayer={false} renderAnnotationLayer={false} loading={null}
                onLoadSuccess={index === 0 ? loaded => setNatural(loaded.originalWidth) : undefined} />
            </div>
          ))}
        </Document>
      </div>
    </PdfModalFrame>
  );
}
