"use client";
import { useEffect, useRef, useState } from "react";
import { Alert, Button, Modal } from "@fxp/design-system";
import { PDF_ZOOM_STEPS_WIDE, PdfToolbar, renderPdfPages } from "@fxp/design-system/pdf";
import type { PdfZoom } from "@fxp/design-system";
import { turnPage, type ReviewView } from "@/lib/cv-review-page";
import { failureMessage } from "@/lib/http";

/**
 * The partner copy review (plan 0113): the stored partner copy, every page rendered, one page at a time, each scaled to fit the modal on every page change; zoom up to 400%, scroll to pan, Next and Back.
 * In review mode, once the last page was shown and every page rendered it sends `reviewed`; "Confirm it is clean" is enabled when that answers 200. A render error shows no Confirm.
 * Browser only (pdf.js): loaded with `next/dynamic` and `ssr: false` by `cv-partner-copy.tsx`.
 */
export type PartnerReviewProps = {
  contactId: string; copyKey: string; sha256: string;
  /** Review mode: the candidate stem of this admin's prepared copy. Absent: view only (the published copy). */
  stem?: string;
  expectedConfirmationId?: string | null;
  onClose: () => void; onConfirmed?: () => void; onRejected?: () => void;
  /** View only: Not clean on the published copy. */
  rejectBody?: Record<string, unknown>;
};

export function CvPartnerReview({ contactId, copyKey, sha256, stem, expectedConfirmationId = null, onClose, onConfirmed, onRejected, rejectBody }: PartnerReviewProps) {
  const id = encodeURIComponent(contactId), base = `/api/cv-review/${id}`;
  const [pages, setPages] = useState<{ url: string; width: number; height: number }[] | null>(null), [failed, setFailed] = useState(false);
  const [view, setView] = useState<ReviewView>({ page: 1, zoom: "fit" }), [seenLast, setSeenLast] = useState(false);
  const { page, zoom } = view, setZoom = (next: PdfZoom) => setView(current => ({ ...current, zoom: next }));
  const [reviewed, setReviewed] = useState<"no" | "sending" | "yes" | "failed">("no"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const frame = useRef<HTMLDivElement>(null), [box, setBox] = useState({ width: 800, height: 600 });

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const query = new URLSearchParams({ key: copyKey, ...(stem ? { stem } : {}) });
        const response = await fetch(`${base}/partner-copy?${query}`);
        if (!response.ok) throw new Error("load");
        const { canvases, sizes } = await renderPdfPages(await response.arrayBuffer(), 2);
        if (!canvases.length) throw new Error("empty");
        if (live) setPages(canvases.map((canvas, index) => ({ url: canvas.toDataURL("image/png"), width: sizes[index][0], height: sizes[index][1] })));
      } catch { if (live) setFailed(true); }
    })();
    return () => { live = false; };
  }, [base, copyKey, stem]);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const measure = () => setBox({ width: Math.max(200, element.clientWidth - 32), height: Math.max(200, element.clientHeight - 32) });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [pages]);

  const total = pages?.length ?? 0, current = pages?.[page - 1];
  useEffect(() => { if (total && page === total) setSeenLast(true); }, [page, total]);

  async function sendReviewed() {
    setReviewed("sending");
    try {
      const response = await fetch(`${base}/redaction/reviewed`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: copyKey, sha256, stem }) });
      setReviewed(response.ok ? "yes" : "failed");
    } catch { setReviewed("failed"); }
  }
  useEffect(() => { if (stem && seenLast && pages && !failed && reviewed === "no") void sendReviewed(); });

  async function post(path: string, body: unknown, done?: () => void) {
    setBusy(true); setError("");
    try {
      const response = await fetch(`${base}/redaction/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!response.ok) { setError(await failureMessage(response, "This did not work. Reload the page and try again.")); return; }
      done?.();
    } catch { setError("Unable to connect. Please try again."); } finally { setBusy(false); }
  }

  const fit = current ? Math.min(box.width / current.width, box.height / current.height) : 1, scale = zoom === "fit" ? fit : zoom;
  const confirm = () => post("confirm", { key: copyKey, sha256, expectedConfirmationId }, onConfirmed);
  const reject = () => post("reject", rejectBody ?? { target: "candidate", stem }, onRejected);
  const footer = (
    <>
      <Button type="button" variant="secondary" disabled={busy || page <= 1} onClick={() => setView(current => turnPage(current, -1, total))} icon="arrow-left">Back</Button>
      <Button type="button" variant="secondary" disabled={busy || page >= total} onClick={() => setView(current => turnPage(current, 1, total))}>Next</Button>
      {(stem || rejectBody) && <Button type="button" variant="secondary" disabled={busy} onClick={reject}>Not clean</Button>}
      {stem && !failed && <Button type="button" loading={busy} disabled={reviewed !== "yes"} onClick={confirm}>Confirm it is clean</Button>}
    </>
  );
  return (
    <Modal open size="full" onClose={() => { if (!busy) onClose(); }} title={stem ? "Review partner copy" : "Published partner copy"} className="cv-partner-review" footer={footer}
      headerTools={<PdfToolbar ready={Boolean(current)} zoom={zoom} fitScale={fit} steps={PDF_ZOOM_STEPS_WIDE} onZoom={setZoom} />}>
      <div className="fxp-stack">
        <p className="cv-review__hint">{stem ? "This is exactly what partners will see. Look at every page; Confirm unlocks after the last one." : "This is what partners see now."}</p>
        {failed && <Alert tone="error" title="This copy cannot be shown">Close this and reload the page. Do not confirm a copy you could not see.</Alert>}
        {!failed && !pages && <p className="cv-card__text" role="status">Loading the partner copy…</p>}
        {current && (
          <div ref={frame} className="cv-partner-review__frame" style={{ height: "65vh", overflow: "auto" }}>
            {/* A data URL of the page pixels. */}
            <img src={current.url} alt={`Page ${page} of ${total}`} width={Math.round(current.width * scale)} height={Math.round(current.height * scale)} style={{ display: "block", margin: "0 auto", maxWidth: "none", background: "#fff" }} />
          </div>
        )}
        {total > 0 && <p className="cv-review__hint" aria-live="polite">Page {page} of {total}</p>}
        {stem && reviewed === "failed" && <Alert tone="error">This could not be saved. <Button type="button" variant="secondary" onClick={() => void sendReviewed()}>Try again</Button></Alert>}
        {error && <Alert tone="error">{error}</Alert>}
      </div>
    </Modal>
  );
}
