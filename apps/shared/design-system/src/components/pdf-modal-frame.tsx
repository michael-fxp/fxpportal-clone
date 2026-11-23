"use client";
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Modal } from "./modal";
import { Alert } from "./feedback";
import { Icon } from "./icons";
import { Button } from "./button";
import { Dropdown } from "./dropdown";
import { cx } from "./utils";

/** A zoom of `PdfModal`: "fit" (page width fits the modal, the default) or a share of the PDF's own page size (1 is 100%). */
export type PdfZoom = "fit" | number;
/** The preset zoom levels of `PdfModal` besides "Fit to width" (plan 0104, change 1). */
export const PDF_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** The zoom dropdown's options: "Fit to width" first, then the presets. */
export const PDF_ZOOM_OPTIONS = [{ value: "fit", label: "Fit to width" }, ...PDF_ZOOM_STEPS.map(step => ({ value: String(step), label: `${Math.round(step * 100)}%` }))] as const;
/** Presets up to 400%, for a reviewer who must read small print (plan 0113, partner copy review). */
export const PDF_ZOOM_STEPS_WIDE = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4] as const;
/** Dropdown options for `steps`, "Fit to width" first. */
export const pdfZoomOptions = (steps: readonly number[] = PDF_ZOOM_STEPS) => [{ value: "fit", label: "Fit to width" }, ...steps.map(step => ({ value: String(step), label: `${Math.round(step * 100)}%` }))];
/** The scale `zoom` draws at: a preset as is, "fit" as `fitScale` (page fit width over the PDF's own width), or 1 before that is known. */
export const pdfZoomScale = (zoom: PdfZoom, fitScale?: number) => zoom === "fit" ? fitScale ?? 1 : zoom;
/** The next preset in or out from what is drawn now (from "fit", the preset past the fit scale), or null at the end of the presets. */
export function nextPdfZoom(zoom: PdfZoom, direction: 1 | -1, fitScale?: number, steps: readonly number[] = PDF_ZOOM_STEPS): number | null {
  const scale = pdfZoomScale(zoom, fitScale);
  const next = direction === 1 ? steps.find(step => step > scale + 0.001) : [...steps].reverse().find(step => step < scale - 0.001);
  return next ?? null;
}
/** The page counter text: "Page 2 of 3", or "" before the document has loaded. */
export const pdfPageLabel = (page: number, total: number) => total > 0 ? `Page ${Math.min(Math.max(page, 1), total)} of ${total}` : "";

export type PdfModalState = "loading" | "ready" | "error";

/** `link` as a full address on this site (a path such as "/cv/0001/c1/file" gets the page's origin), for the clipboard. */
export const absoluteLink = (link: string, origin: string) => new URL(link, origin).toString();

/** The toolbar's copy-link button: copies `link` as a full address and shows a check for 2 seconds; if the browser refuses, it says so on the button. */
function CopyLinkButton({ link }: { link: string }) {
  const [copied, setCopied] = useState<"" | "done" | "failed">("");
  useEffect(() => { if (!copied) return; const timer = setTimeout(() => setCopied(""), 2000); return () => clearTimeout(timer); }, [copied]);
  const label = copied === "done" ? "Link copied" : copied === "failed" ? "Could not copy the link" : "Copy link";
  return (
    <button type="button" className="ds-pdf-modal__tool" aria-label={label} title={label} data-copied={copied || undefined}
      onClick={() => { void navigator.clipboard.writeText(absoluteLink(link, window.location.origin)).then(() => setCopied("done"), () => setCopied("failed")); }}>
      <Icon name={copied === "done" ? "check" : "link"} size={18} />
    </button>
  );
}

/**
 * The PDF toolbar (plan 0113, split from `PdfModalFrame`): zoom out, the zoom dropdown, zoom in, then the copy-link button (`copyLink`) and the Download link (`downloadHref`), each only when given.
 * pdf.js free. `steps` sets the zoom presets (default 50% to 200%; `PDF_ZOOM_STEPS_WIDE` goes to 400%).
 */
export function PdfToolbar({ ready, zoom, fitScale, copyLink, downloadHref, steps = PDF_ZOOM_STEPS, zoomMenuClassName, onZoom }: {
  ready: boolean; zoom: PdfZoom;
  /** The scale "Fit to width" draws at now, so zoom in and out step from what is on screen. */
  fitScale?: number;
  /** A link to the PDF to copy (a path or a full address). */
  copyLink?: string;
  /** Where Download saves the PDF from (the server answers it as an attachment). Absent: no Download button. */
  downloadHref?: string;
  steps?: readonly number[];
  /** Added to the portaled zoom list, for a frame with its own palette (the player's CV viewer passes `ds-player-menu`). */
  zoomMenuClassName?: string;
  onZoom: (zoom: PdfZoom) => void;
}) {
  const zoomIn = nextPdfZoom(zoom, 1, fitScale, steps), zoomOut = nextPdfZoom(zoom, -1, fitScale, steps);
  return (
    <div className="ds-pdf-modal__zoom" role="group" aria-label="Zoom">
      <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom out" disabled={!ready || zoomOut === null} onClick={() => { if (zoomOut !== null) onZoom(zoomOut); }}><Icon name="zoom-out" size={18} /></button>
      <Dropdown className="ds-pdf-modal__zoom-select" menuClassName={cx("ds-pdf-modal__zoom-menu", zoomMenuClassName)} aria-label="Zoom level" options={steps === PDF_ZOOM_STEPS ? PDF_ZOOM_OPTIONS : pdfZoomOptions(steps)} value={String(zoom)} disabled={!ready}
        onChange={value => onZoom(value === "fit" ? "fit" : Number(value))} />
      <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom in" disabled={!ready || zoomIn === null} onClick={() => { if (zoomIn !== null) onZoom(zoomIn); }}><Icon name="zoom-in" size={18} /></button>
      {copyLink && <CopyLinkButton link={copyLink} />}
      {downloadHref && <a className="ds-pdf-modal__tool" href={downloadHref} download aria-label="Download PDF" title="Download PDF"><Icon name="download" size={18} /></a>}
    </div>
  );
}

/** The error message of the viewer: `errorTitle`/`errorText` (defaults: the plan 0104 wording) and "Try again" when `onRetry` is given. */
export function PdfError({ errorTitle = "The PDF could not be shown", errorText = "Check your connection and try again. If it still fails, the file may be damaged.", onRetry }: { errorTitle?: string; errorText?: string; onRetry?: () => void }) {
  return (
    <div className="ds-pdf-modal__error">
      <Alert tone="error" title={errorTitle}>{errorText}</Alert>
      {onRetry && <Button type="button" variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

/** The pages area: a scroll area with the page counter ("Page 2 of 3") floating at its bottom centre; hidden on error. */
export function PdfViewport({ state, page, total, children }: { state: PdfModalState; page: number; total: number; children?: ReactNode }) {
  return (
    <div className="ds-pdf-modal__viewport" hidden={state === "error"}>
      <div className="ds-pdf-modal__scroll">
        {state === "loading" && <div className="fxp-empty" role="status">Loading the PDF…</div>}
        {children}
      </div>
      <span className="ds-pdf-modal__counter" aria-live="polite" hidden={!total}>{pdfPageLabel(page, total)}</span>
    </div>
  );
}

/**
 * The frame of `PdfModal` without pdf.js (plan 0104): a `2xl` `Modal` whose header is the one toolbar row (plan 0104, change 2): the file name at the left (one line, ellipsis, full name on hover),
 * the `PdfToolbar` centred, the close button at the right; under 641px the zoom goes to a second row. The pages scroll below,
 * with the page counter ("Page 2 of 3") floating at the bottom centre of the pages.
 * No footer. The error state shows a message and "Try again" (`onRetry`).
 */
export function PdfModalFrame({ title, state, page, total, zoom, fitScale, copyLink, downloadHref, zoomMenuClassName, onZoom, onRetry, onClose, children }: {
  title: string; state: PdfModalState; page: number; total: number; zoom: PdfZoom;
  fitScale?: number;
  /** A link to the PDF to copy. Given, a copy-link button sits after zoom in. */
  copyLink?: string;
  /** Given, a Download button sits after copy link (plan 0113). */
  downloadHref?: string;
  /** Added to the zoom list (see `PdfToolbar`). */
  zoomMenuClassName?: string;
  onZoom: (zoom: PdfZoom) => void; onRetry?: () => void; onClose: () => void; children?: ReactNode;
}) {
  return (
    <Modal open size="2xl" className="ds-pdf-modal" title={title} truncateTitle onClose={onClose} headerTools={
      <PdfToolbar ready={state === "ready"} zoom={zoom} fitScale={fitScale} copyLink={copyLink} downloadHref={downloadHref} zoomMenuClassName={zoomMenuClassName} onZoom={onZoom} />
    }>
      {state === "error" && <PdfError onRetry={onRetry} />}
      <PdfViewport state={state} page={page} total={total}>{children}</PdfViewport>
    </Modal>
  );
}

/**
 * The frame of `PdfViewer` without pdf.js (plan 0113): the toolbar row above the pages, on the page itself (no modal). `retry` false hides "Try again".
 */
export function PdfViewerFrame({ title, state, page, total, zoom, fitScale, copyLink, downloadHref, errorTitle, errorText, onZoom, onRetry, children }: {
  title?: string; state: PdfModalState; page: number; total: number; zoom: PdfZoom; fitScale?: number; copyLink?: string; downloadHref?: string;
  errorTitle?: string; errorText?: string; onZoom: (zoom: PdfZoom) => void; onRetry?: () => void; children?: ReactNode;
}) {
  return (
    <section className="ds-pdf-viewer" aria-label={title}>
      {state !== "error" && <div className="ds-pdf-viewer__toolbar"><PdfToolbar ready={state === "ready"} zoom={zoom} fitScale={fitScale} copyLink={copyLink} downloadHref={downloadHref} onZoom={onZoom} /></div>}
      {state === "error" && <PdfError errorTitle={errorTitle} errorText={errorText} onRetry={onRetry} />}
      <PdfViewport state={state} page={page} total={total}>{children}</PdfViewport>
    </section>
  );
}
