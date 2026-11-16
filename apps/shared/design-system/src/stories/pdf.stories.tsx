import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, PdfModalFrame } from "@fxp/design-system";
import { PdfModal } from "@fxp/design-system/pdf";

// A two-page sample PDF, built here so the story needs no file. pdf.js rebuilds the cross-reference table, so no offsets are needed.
const page = (text: string, id: number) => `${id} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 9 0 R>>>>/Contents ${id + 1} 0 R>>endobj\n${id + 1} 0 obj<</Length ${text.length + 40}>>stream\nBT /F1 28 Tf 72 760 Td (${text}) Tj ET\nendstream endobj\n`;
const sample = `data:application/pdf;base64,${btoa(`%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R 5 0 R]/Count 2>>endobj\n${page("Sample CV, page 1", 3)}${page("Sample CV, page 2", 5)}9 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF`)}`;
// Storybook has no /pdfjs folder, so the story lets Vite serve the worker from pdfjs-dist.
const workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();

const meta = { title: "Overlays/PdfModal", tags: ["autodocs"], parameters: { layout: "padded" } } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function Demo() {
  const [open, setOpen] = useState(false), [loaded, setLoaded] = useState(false);
  return (
    <>
      <Button type="button" icon="file-pdf" onClick={() => setOpen(true)}>Open PDF</Button>
      <p>{loaded ? "Loaded: Approve would unlock." : "Not loaded yet."}</p>
      {open && <PdfModal title="sample-cv.pdf" src={sample} downloadName="sample-cv.pdf" workerSrc={workerSrc} onClose={() => setOpen(false)} onLoad={() => setLoaded(true)} />}
    </>
  );
}

export const Viewer: Story = { render: () => <Demo /> };
export const LoadError: Story = { render: () => <PdfModalFrame title="missing.pdf" src="#" state="error" page={1} total={0} zoom={1} onZoom={() => {}} onClose={() => {}} /> };
