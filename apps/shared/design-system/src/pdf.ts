// The PDF viewer (plan 0104) on its own entry, so the main entry never pulls in react-pdf and pdf.js. Load it in the browser only (`next/dynamic`, `ssr: false`).
export { PdfModal, pdfWorkerSrc } from "./components/pdf-modal";
export { PdfThumbnail } from "./components/pdf-thumbnail";
