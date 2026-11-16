"use client";
import dynamic from "next/dynamic";

/**
 * The CV PDF modal (plan 0104): the design system's `PdfModal` (react-pdf), loaded in the browser only and only when a modal first opens,
 * so pages without a CV never get pdf.js. The worker is the self-hosted `/pdfjs/pdf.worker.<version>.min.mjs` (scripts/copy-pdf-worker.mjs).
 */
export const CvPdfModal = dynamic(() => import("@fxp/design-system/pdf").then(module => module.PdfModal), { ssr: false });
