"use client";
import dynamic from "next/dynamic";

/**
 * The CV PDF modal (plan 0104): the design system's `PdfModal` (react-pdf), loaded in the browser only and only when a modal first opens,
 * so pages without a CV never get pdf.js. The worker is the self-hosted `/pdfjs/pdf.worker.<version>.min.mjs` (scripts/copy-pdf-worker.mjs).
 */
export const CvPdfModal = dynamic(() => import("@fxp/design-system/pdf").then(module => module.PdfModal), { ssr: false });

/** The CV's first page as a button that opens the modal (player CV card). Browser only, like the modal. */
export const CvPdfThumbnail = dynamic(() => import("@fxp/design-system/pdf").then(module => module.PdfThumbnail), { ssr: false });

/** Plan 0113: the partner page's viewer (DS `PdfViewer`), browser only. It fetches `/file?viewer=1` with the header `X-FXP-Viewer: 1`; no copy link, no Download. */
export const CvPdfViewer = dynamic(() => import("@fxp/design-system/pdf").then(module => module.PdfViewer), { ssr: false });
