import type { ReactNode } from "react";
import { ModalSection } from "./modal";
import type { IconName } from "./icons";

/** One image of a manual step. `width` and `height` are the pixel size of the file, so the space is kept before it loads. */
export type ManualImage = { src: string; alt: string; caption?: string; width: number; height: number };
/** One step of a manual: a title, the lines in order, optional facts (label and value pairs, for example the subject of an email) and an optional image. */
export type ManualStepItem = { title: string; lines: readonly string[]; facts?: readonly { label: string; value: ReactNode }[]; image?: ManualImage };

/**
 * The steps of a manual in a modal (plan 0101): each step is a `ModalSection` with its number in the title, the lines as a numbered list, the facts and then the image.
 * Images load lazily (only when the modal shows them) and a click opens the image at full size in a new tab.
 */
export function ManualSteps({ steps, icon = "book" }: { steps: readonly ManualStepItem[]; icon?: IconName }) {
  return (
    <div className="ds-manual-steps">
      {steps.map((step, index) => (
        <ModalSection key={step.title} icon={icon} title={`${index + 1}. ${step.title}`} className="ds-manual-step">
          <ol className="ds-manual-step__lines">{step.lines.map(line => <li key={line}>{line}</li>)}</ol>
          {step.facts && step.facts.length > 0 && <dl className="ds-manual-step__facts">{step.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
          {step.image && (
            <figure className="ds-manual-step__figure">
              <a href={step.image.src} target="_blank" rel="noopener" aria-label={`Open the image at full size: ${step.image.alt}`}>
                <img src={step.image.src} alt={step.image.alt} width={step.image.width} height={step.image.height} loading="lazy" decoding="async" />
              </a>
              {step.image.caption && <figcaption>{step.image.caption}</figcaption>}
            </figure>
          )}
        </ModalSection>
      ))}
    </div>
  );
}
