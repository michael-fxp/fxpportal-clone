"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Document, Page, pdfjs } from "react-pdf";
import { PdfModalFrame, PdfViewerFrame } from "./pdf-modal-frame";
import type { PdfModalState, PdfZoom } from "./pdf-modal-frame";

/*
 * pdf.js options (plan 0104): none. pdfjs-dist 6 has no `eval` font path any more (its `isEvalSupported` option is gone, so there is nothing to turn off),
 * and with no `cMapUrl`, `standardFontDataUrl`, `iccUrl` or `wasmUrl` it fetches nothing but the PDF itself: no CDN, no other host.
 */

/** Where the portal serves the pdf.js worker: `public/pdfjs/`, copied from the installed `pdfjs-dist` with its version in the file name. */
export const pdfWorkerSrc = (base = "/pdfjs") => `${base}/pdf.worker.${pdfjs.version}.min.mjs`;

/** The header `PdfViewer` sends with its fetch of the PDF (plan 0113): the partner file route serves bytes only to the viewer. */
export const PDF_VIEWER_HEADERS = { "X-FXP-Viewer": "1" } as const;

/** State of one PDF viewer (plan 0113, split from `PdfModal`): load state, page count, the page in view, zoom and the fit-to-width measure. Feed it to `PdfPages` and a frame. */
export function usePdfViewer(workerSrc?: string) {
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

  const fitWidth = width ? Math.max(120, Math.floor(width - 2)) : undefined;
  const fitScale = fitWidth && natural ? fitWidth / natural : undefined;
  const retry = () => { setState("loading"); setTotal(0); setPage(1); setAttempt(value => value + 1); };
  return { state, setState, total, setTotal, page, zoom, setZoom, fitWidth, fitScale, setNatural, attempt, measure, pages, retry };
}
export type PdfViewerState = ReturnType<typeof usePdfViewer>;

/** Every page of `src`, drawn with react-pdf at the viewer's zoom ("fit" = the scroll area's width). `headers` go with the fetch of `src`. */
export function PdfPages({ viewer, src, headers, onLoad }: { viewer: PdfViewerState; src: string; headers?: Record<string, string>; onLoad?: () => void }) {
  const { zoom, fitWidth, total, attempt, measure, pages, setTotal, setState, setNatural } = viewer;
  const file = useMemo(() => headers ? { url: src, httpHeaders: headers } : src, [src, headers]);
  // A preset draws at that share of the page's own size; "fit" draws at the scroll area's width.
  const sizing = zoom === "fit" ? { width: fitWidth } : { scale: zoom };
  return (
    <div ref={measure} className="ds-pdf-modal__pages">
      <Document key={attempt} file={file} suspense={false} loading={null} error={null}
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
  );
}

/**
 * A PDF in a modal (plan 0104), drawn with react-pdf: every page in a scroll area, a zoom dropdown ("Fit to width", the default, or 50% to 200% of the page's own size)
 * with zoom out and zoom in in the middle of the toolbar, and a counter for the page in view. No footer. A Download button only with `downloadHref` (plan 0113).
 * `onLoad` runs once the document has loaded (not on the click that opened the modal). A load error shows a message and "Try again", which loads the document again.
 * Browser only: import it with `next/dynamic` and `ssr: false`, from `@fxp/design-system/pdf`, so the viewer loads only when a modal opens.
 */
export function PdfModal({ open = true, title, src, copyLink, downloadHref, zoomMenuClassName, workerSrc, onClose, onLoad }: {
  open?: boolean; title: string; src: string;
  /** A link to copy from the toolbar (see `PdfModalFrame`). */
  copyLink?: string;
  /** Where Download saves the PDF from; absent = no Download button (plan 0113). */
  downloadHref?: string;
  /** Added to the portaled zoom list (see `PdfModalFrame`). */
  zoomMenuClassName?: string;
  /** The worker URL. Defaults to the self-hosted, versioned worker under `/pdfjs`. */
  workerSrc?: string;
  onClose: () => void; onLoad?: () => void;
}) {
  const viewer = usePdfViewer(workerSrc);
  if (!open) return null;
  return (
    <PdfModalFrame title={title} copyLink={copyLink} downloadHref={downloadHref} zoomMenuClassName={zoomMenuClassName} state={viewer.state} page={viewer.page} total={viewer.total} zoom={viewer.zoom} fitScale={viewer.fitScale} onZoom={viewer.setZoom} onRetry={viewer.retry} onClose={onClose}>
      <PdfPages viewer={viewer} src={src} onLoad={onLoad} />
    </PdfModalFrame>
  );
}

/**
 * A PDF on a page (plan 0113), not in a modal: the `PdfToolbar` row above the pages. It fetches `src` with the header `X-FXP-Viewer: 1`.
 * `copyLink` and `downloadHref` add those buttons (both absent on the partner page). `errorTitle`/`errorText` replace the load error message; `retry` false hides "Try again".
 * Browser only: import with `next/dynamic` and `ssr: false`.
 */
export function PdfViewer({ src, title, workerSrc, errorTitle, errorText, retry = true, downloadHref, copyLink }: {
  src: string; title?: string; workerSrc?: string; errorTitle?: string; errorText?: string; retry?: boolean; downloadHref?: string; copyLink?: string;
}) {
  const viewer = usePdfViewer(workerSrc);
  return (
    <PdfViewerFrame title={title} state={viewer.state} page={viewer.page} total={viewer.total} zoom={viewer.zoom} fitScale={viewer.fitScale} copyLink={copyLink} downloadHref={downloadHref}
      errorTitle={errorTitle} errorText={errorText} onZoom={viewer.setZoom} onRetry={retry ? viewer.retry : undefined}>
      <PdfPages viewer={viewer} src={src} headers={PDF_VIEWER_HEADERS} />
    </PdfViewerFrame>
  );
}

/** How `renderPdfPages` scales a page: a fixed factor, or a function of the page's size in PDF points (rotation applied). */
export type PdfRenderScale = number | ((page: { width: number; height: number }) => number);

/**
 * Draws every page of a PDF to its own canvas with pdf.js on a white background (plan 0113; the partner copy is made from these pixels).
 * `src` is a URL (fetched with `opts.headers`) or the bytes. Returns the canvases in page order and each page's size in PDF points, rotation applied.
 * Browser only. Throws when the PDF cannot be loaded or a page cannot be drawn.
 */
export async function renderPdfPages(src: string | Uint8Array | ArrayBuffer, scale: PdfRenderScale, opts: { workerSrc?: string; headers?: Record<string, string> } = {}): Promise<{ canvases: HTMLCanvasElement[]; sizes: [number, number][] }> {
  pdfjs.GlobalWorkerOptions.workerSrc = opts.workerSrc ?? pdfWorkerSrc();
  const source = typeof src === "string" ? { url: src, httpHeaders: opts.headers } : { data: src instanceof Uint8Array ? src.slice() : new Uint8Array(src.slice(0)) };
  const task = pdfjs.getDocument(source), document = await task.promise;
  try {
    const canvases: HTMLCanvasElement[] = [], sizes: [number, number][] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const base = page.getViewport({ scale: 1 });
      sizes.push([base.width, base.height]);
      const factor = typeof scale === "function" ? scale({ width: base.width, height: base.height }) : scale;
      const viewport = page.getViewport({ scale: factor });
      const canvas = window.document.createElement("canvas");
      canvas.width = Math.max(1, Math.floor(viewport.width)); canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas context.");
      context.fillStyle = "#ffffff"; context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport, background: "#ffffff" }).promise;
      canvases.push(canvas);
    }
    return { canvases, sizes };
  } finally { void task.destroy(); }
}
