"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { Modal, ModalSection } from "./modal";
import { Icon } from "./icons";
import type { IconName } from "./icons";

/** One image of a manual step. `width` and `height` are the pixel size of the file, so the space is kept before it loads. */
export type ManualImage = { src: string; alt: string; caption?: string; width: number; height: number };
/** One step of a manual: a title, the lines in order, optional facts (label and value pairs, for example the subject of an email) and an optional image. */
export type ManualStepItem = { title: string; lines: readonly string[]; facts?: readonly { label: string; value: ReactNode }[]; image?: ManualImage };

/**
 * One image at full size in a `Modal` (plan 0103), with the alt text as its caption. Escape, the close button and the backdrop call `onClose`;
 * the dialog keeps the focus inside and gives it back to the button that opened it.
 */
export function ImageModal({ image, title, onClose }: { image: ManualImage; title: string; onClose: () => void }) {
  return (
    <Modal open size="2xl" title={title} onClose={onClose}>
      <figure className="ds-image-modal">
        <img src={image.src} alt={image.alt} width={image.width} height={image.height} decoding="async" />
        <figcaption>{image.alt}</figcaption>
      </figure>
    </Modal>
  );
}

/**
 * The steps of a manual (plans 0101 and 0103): each step is a `ModalSection` with its number in the title, the lines as a numbered list, the facts and then the image.
 * Images load lazily. A click on an image (or Enter or Space on it) opens it at full size in an `ImageModal`.
 */
export function ManualSteps({ steps, icon = "book" }: { steps: readonly ManualStepItem[]; icon?: IconName }) {
  const [zoomed, setZoomed] = useState<{ image: ManualImage; title: string } | null>(null);
  return (
    <div className="ds-manual-steps">
      {steps.map((step, index) => (
        <ModalSection key={step.title} icon={icon} title={`${index + 1}. ${step.title}`} className="ds-manual-step">
          <ol className="ds-manual-step__lines">{step.lines.map(line => <li key={line}>{line}</li>)}</ol>
          {step.facts && step.facts.length > 0 && <dl className="ds-manual-step__facts">{step.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
          {step.image && (
            <figure className="ds-manual-step__figure">
              <button type="button" className="ds-manual-step__zoom" aria-label={`Open the image at full size: ${step.image.alt}`} onClick={() => setZoomed({ image: step.image!, title: `${index + 1}. ${step.title}` })}>
                <img src={step.image.src} alt={step.image.alt} width={step.image.width} height={step.image.height} loading="lazy" decoding="async" />
                <span className="ds-manual-step__zoom-icon" aria-hidden="true"><Icon name="zoom-in" size={18} /></span>
              </button>
              {step.image.caption && <figcaption>{step.image.caption}</figcaption>}
            </figure>
          )}
        </ModalSection>
      ))}
      {zoomed && <ImageModal image={zoomed.image} title={zoomed.title} onClose={() => setZoomed(null)} />}
    </div>
  );
}
