import type { ReactNode } from "react";
import { SegmentedControl } from "../src/components";

/** Section of the brochure: heading, one-line summary, the component names it covers, then examples. */
export function BrochureSection({ id, title, summary, components, children }: {
  id: string; title: string; summary: string; components: readonly string[]; children: ReactNode;
}) {
  return (
    <section className="ds-section brochure-section" id={id} tabIndex={-1} aria-labelledby={`${id}-title`}>
      <header className="brochure-section__head">
        <h2 id={`${id}-title`} className="section-title" tabIndex={-1}>{title}</h2>
        <p className="brochure-section__summary">{summary}</p>
        <ul className="brochure-names" aria-label="Components in this section">
          {components.map(name => <li key={name}><code>{name}</code></li>)}
        </ul>
      </header>
      {children}
    </section>
  );
}

/** One example inside a section: a short title, an optional note on states or variants, and the live component. */
export function Example({ title, note, children, wide = false }: { title: string; note?: string; children: ReactNode; wide?: boolean }) {
  return (
    <figure className={wide ? "brochure-example brochure-example--wide" : "brochure-example"}>
      <figcaption><strong>{title}</strong>{note && <span>{note}</span>}</figcaption>
      <div className="brochure-example__body">{children}</div>
    </figure>
  );
}

/** Grid for several examples. It wraps to one column on phones. */
export function ExampleGrid({ children }: { children: ReactNode }) {
  return <div className="brochure-grid">{children}</div>;
}

export type DataState = "ready" | "loading" | "empty" | "error";

/** Chooses a data state for the examples below it. Lets the reader see loading, empty and error states on the same components. */
export function StateChooser({ value, onChange, label = "Data state" }: { value: DataState; onChange: (value: DataState) => void; label?: string }) {
  return (
    <div className="brochure-state-chooser">
      <span className="brochure-state-chooser__label">Show state</span>
      <SegmentedControl label={label} value={value} clearable={false} onChange={next => next && onChange(next as DataState)}
        options={[{ value: "ready", label: "Ready" }, { value: "loading", label: "Loading" }, { value: "empty", label: "Empty" }, { value: "error", label: "Error" }]} />
    </div>
  );
}

/** Converts a data state into the `state` prop of a chart. `retry` returns the examples to the ready state. */
export function chartStateFor(value: DataState, retry: () => void) {
  if (value === "ready") return undefined;
  if (value === "loading") return { kind: "loading" as const };
  if (value === "empty") return { kind: "empty" as const, message: "Nothing to plot for this range." };
  return { kind: "error" as const, message: "The report service did not respond.", onRetry: retry };
}
