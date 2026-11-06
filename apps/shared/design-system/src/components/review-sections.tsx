import { useId, type ReactNode } from "react";

/** `figure` sets a filled-in value in the monospace figure style. */
export type ReviewRow = { label: string; value?: ReactNode; figure?: boolean };
export type ReviewSection = { title: string; rows: ReviewRow[] };

/** Stacked summary sections of label and value rows. Empty values (undefined, null or blank text) show `emptyText`. */
export function ReviewSections({ sections, emptyText = "Not given" }: { sections: ReviewSection[]; emptyText?: string }) {
  return (
    <div className="review-sections">
      {sections.map(section => <ReviewSectionCard key={section.title} section={section} emptyText={emptyText} />)}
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
