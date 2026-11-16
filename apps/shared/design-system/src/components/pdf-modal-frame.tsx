"use client";
import type { ReactNode } from "react";
import { Modal } from "./modal";
import { Alert } from "./feedback";
import { Icon } from "./icons";
import { Button } from "./button";
import { Dropdown } from "./dropdown";

/** A zoom of `PdfModal`: "fit" (page width fits the modal, the default) or a share of the PDF's own page size (1 is 100%). */
export type PdfZoom = "fit" | number;
/** The preset zoom levels of `PdfModal` besides "Fit to width" (plan 0104, change 1). */
export const PDF_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
/** The zoom dropdown's options: "Fit to width" first, then the presets. */
export const PDF_ZOOM_OPTIONS = [{ value: "fit", label: "Fit to width" }, ...PDF_ZOOM_STEPS.map(step => ({ value: String(step), label: `${Math.round(step * 100)}%` }))] as const;
/** The scale `zoom` draws at: a preset as is, "fit" as `fitScale` (page fit width over the PDF's own width), or 1 before that is known. */
export const pdfZoomScale = (zoom: PdfZoom, fitScale?: number) => zoom === "fit" ? fitScale ?? 1 : zoom;
/** The next preset in or out from what is drawn now (from "fit", the preset past the fit scale), or null at the end of the presets. */
export function nextPdfZoom(zoom: PdfZoom, direction: 1 | -1, fitScale?: number): number | null {
  const scale = pdfZoomScale(zoom, fitScale), steps: readonly number[] = PDF_ZOOM_STEPS;
  const next = direction === 1 ? steps.find(step => step > scale + 0.001) : [...steps].reverse().find(step => step < scale - 0.001);
  return next ?? null;
}
/** The page counter text: "Page 2 of 3", or "" before the document has loaded. */
export const pdfPageLabel = (page: number, total: number) => total > 0 ? `Page ${Math.min(Math.max(page, 1), total)} of ${total}` : "";

export type PdfModalState = "loading" | "ready" | "error";

/**
 * The frame of `PdfModal` without pdf.js (plan 0104): a `2xl` `Modal` whose header is the one toolbar row (plan 0104, change 2): the file name at the left (one line, ellipsis, full name on hover),
 * the zoom (zoom out, the zoom dropdown, zoom in) centred, the close button at the right; under 641px the zoom goes to a second row. The pages scroll below,
 * with the page counter ("Page 2 of 3") floating at the bottom centre of the pages.
 * No footer: the PDF is read in the modal only. The error state shows a message and "Try again" (`onRetry`).
 */
export function PdfModalFrame({ title, state, page, total, zoom, fitScale, onZoom, onRetry, onClose, children }: {
  title: string; state: PdfModalState; page: number; total: number; zoom: PdfZoom;
  /** The scale "Fit to width" draws at now, so zoom in and out step from what is on screen. */
  fitScale?: number;
  onZoom: (zoom: PdfZoom) => void; onRetry?: () => void; onClose: () => void; children?: ReactNode;
}) {
  const ready = state === "ready", zoomIn = nextPdfZoom(zoom, 1, fitScale), zoomOut = nextPdfZoom(zoom, -1, fitScale);
  return (
    <Modal open size="2xl" className="ds-pdf-modal" title={title} truncateTitle onClose={onClose} headerTools={
      <div className="ds-pdf-modal__zoom" role="group" aria-label="Zoom">
        <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom out" disabled={!ready || zoomOut === null} onClick={() => { if (zoomOut !== null) onZoom(zoomOut); }}><Icon name="zoom-out" size={18} /></button>
        <Dropdown className="ds-pdf-modal__zoom-select" menuClassName="ds-pdf-modal__zoom-menu" aria-label="Zoom level" options={PDF_ZOOM_OPTIONS} value={String(zoom)} disabled={!ready}
          onChange={value => onZoom(value === "fit" ? "fit" : Number(value))} />
        <button type="button" className="ds-pdf-modal__tool" aria-label="Zoom in" disabled={!ready || zoomIn === null} onClick={() => { if (zoomIn !== null) onZoom(zoomIn); }}><Icon name="zoom-in" size={18} /></button>
      </div>
    }>
      {state === "error" && (
        <div className="ds-pdf-modal__error">
          <Alert tone="error" title="The PDF could not be shown">Check your connection and try again. If it still fails, the file may be damaged.</Alert>
          {onRetry && <Button type="button" variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>}
        </div>
      )}
      <div className="ds-pdf-modal__viewport" hidden={state === "error"}>
        <div className="ds-pdf-modal__scroll">
          {state === "loading" && <div className="fxp-empty" role="status">Loading the PDF…</div>}
          {children}
        </div>
        <span className="ds-pdf-modal__counter" aria-live="polite" hidden={!total}>{pdfPageLabel(page, total)}</span>
      </div>
    </Modal>
  );
}
