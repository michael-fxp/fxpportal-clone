import type { PdfZoom } from "@fxp/design-system";

/** Plan 0113: the review state is one page shown at one zoom. */
export type ReviewView = { page: number; zoom: PdfZoom };

/** Next (+1) or Back (-1), kept inside 1..total. Any page change fits the whole new page again, so a zoom on one page never hides part of the next. */
export function turnPage(view: ReviewView, step: 1 | -1, total: number): ReviewView {
  const page = Math.min(Math.max(view.page + step, 1), Math.max(total, 1));
  return page === view.page ? view : { page, zoom: "fit" };
}
