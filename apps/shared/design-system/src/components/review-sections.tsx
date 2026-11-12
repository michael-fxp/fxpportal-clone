import { useId, type ReactNode } from "react";

/** `figure` sets a filled-in value in the monospace figure style. */
export type ReviewRow = { label: string; value?: ReactNode; figure?: boolean };
export type ReviewSection = { title: string; rows: ReviewRow[] };

/**
 * Stacked summary sections of label and value rows. Empty values (undefined, null or blank text) show `emptyText`.
 * `variant="flat"` (plan 0088) is for sections inside a `Card`: no box around each section, a dotted line between them. The default keeps the boxes.
 */
export function ReviewSections({ sections, emptyText = "Not given", variant = "boxed", children }: { sections: ReviewSection[]; emptyText?: string; variant?: "boxed" | "flat"; children?: ReactNode }) {
  return (
    <div className={variant === "flat" ? "review-sections review-sections--flat" : "review-sections"}>
      {sections.map(section => <ReviewSectionCard key={section.title} section={section} emptyText={emptyText} />)}
      {children}
    </div>
  );
}

function ReviewSectionCard({ section, emptyText }: { section: ReviewSection; emptyText: string }) {
  const titleId = useId();
  return (
    <section className="review-section" aria-labelledby={titleId}>
      <h3 id={titleId}>{section.title}</h3>
      <dl>
        {section.rows.map((row, index) => {
          const empty = row.value === undefined || row.value === null || (typeof row.value === "string" && row.value.trim() === "");
          return (
            <div className="review-row" key={index}>
              <dt>{row.label}</dt>
              <dd className={empty ? "is-empty" : row.figure ? "fxp-figure" : undefined}>{empty ? emptyText : row.value}</dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
