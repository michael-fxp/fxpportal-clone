"use client";
import type { ReactNode } from "react";
import { Modal } from "./modal";
import { Alert } from "./feedback";
import { Icon } from "./icons";
import { buttonClass } from "./button";

/** Zoom steps of `PdfModal`, as a share of the fit-to-width page size (plan 0104). 1 is fit width. */
export const PDF_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** The next zoom step in or out from `zoom`, kept in the steps. */
export function nextPdfZoom(zoom: number, direction: 1 | -1) {
  const steps: readonly number[] = PDF_ZOOM_STEPS;
  const index = steps.indexOf(zoom);
  const from = index === -1 ? steps.indexOf(1) : index;
  return steps[Math.min(steps.length - 1, Math.max(0, from + direction))]!;
}
/** The page counter text: "Page 2 of 3", or "" before the document has loaded. */
export const pdfPageLabel = (page: number, total: number) => total > 0 ? `Page ${Math.min(Math.max(page, 1), total)} of ${total}` : "";

export type PdfModalState = "loading" | "ready" | "error";

/**
 * The frame of `PdfModal` without pdf.js (plan 0104): a `2xl` `Modal` with the zoom tools and page counter on top, the pages in a scroll area and "Open in new tab" and "Download" in the footer.
 * The error state keeps "Open in new tab", so the PDF can still be read in the browser's own viewer.
 */
export function PdfModalFrame({ title, src, downloadName, state, page, total, zoom, onZoom, onClose, onOpenInNewTab, children }: {
  title: string; src: string; downloadName?: string; state: PdfModalState; page: number; total: number; zoom: number;
  onZoom: (zoom: number) => void; onClose: () => void; onOpenInNewTab?: () => void; children?: ReactNode;
}) {
  const ready = state === "ready";
  const footer = (
    <>
      <a className={buttonClass({ variant: "secondary" })} href={src} target="_blank" rel="noopener noreferrer" onClick={onOpenInNewTab}
        onAuxClick={event => { if (event.button === 1) onOpenInNewTab?.(); }}>Open in new tab <Icon name="external-link" size={16} /></a>
      <a className={buttonClass({ variant: "primary" })} href={src} download={downloadName || true}><Icon name="download" size={16} /> Download</a>
    </>
  );
  return (
    <Modal open size="2xl" className="ds-pdf-modal" title={title} onClose={onClose} footer={footer}>
      <div className="ds-pdf-modal__tools">
        <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom out" disabled={!ready || zoom <= PDF_ZOOM_STEPS[0]} onClick={() => onZoom(nextPdfZoom(zoom, -1))}><Icon name="zoom-out" size={18} /></button>
        <span className="ds-pdf-modal__zoom" aria-live="polite">{Math.round(zoom * 100)}%</span>
        <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom in" disabled={!ready || zoom >= PDF_ZOOM_STEPS[PDF_ZOOM_STEPS.length - 1]} onClick={() => onZoom(nextPdfZoom(zoom, 1))}><Icon name="zoom-in" size={18} /></button>
        <span className="ds-pdf-modal__counter" aria-live="polite">{pdfPageLabel(page, total)}</span>
      </div>
      {state === "error" && <Alert tone="error" title="The PDF could not be shown">Open it in a new tab to read it in the browser.</Alert>}
      <div className="ds-pdf-modal__scroll" hidden={state === "error"}>
        {state === "loading" && <div className="fxp-empty" role="status">Loading the PDF…</div>}
        {children}
      </div>
    </Modal>
  );
}
