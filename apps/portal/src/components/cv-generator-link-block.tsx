"use client";
import { Alert, ButtonGroup, ButtonGroupItem, ButtonGroupLink, FormField, Icon, Input, useCopy } from "@fxp/design-system";
import { LINK_TOO_LONG_NOTE, NO_PHOTO_NOTE } from "@/lib/cv-generator-link";
import type { GeneratorLink } from "@/lib/cv-generator-link";

/**
 * Issue #675, changed by issue #695: the `?cv=` CV Generator link on CV Review, for admins (the server sends nothing to anyone else). It is the only way into the generator from the page: the link is shown read-only,
 * Copy puts it on the clipboard (the design system's copy feedback) and Open opens it in a new tab. It carries the player's answers in the URL and a public photo URL, so nothing here sends it anywhere by itself.
 */
export function CvGeneratorLinkBlock({ link }: { link: GeneratorLink }) {
  const { state, copy } = useCopy(link.url);
  return (
    <div className="cv-review__link fxp-stack">
      <div>
        <h3 className="cv-answers__title">CV Generator link</h3>
        <p className="cv-card__text">Opens the generator with the player&apos;s answers and photo filled in.</p>
      </div>
      <FormField label="CV Generator link (team only)" help="Holds the player's answers in the link, so share it with the team only.">
        <Input readOnly value={link.url} onFocus={event => event.currentTarget.select()} />
      </FormField>
      <div className="cv-card__actions">
        <ButtonGroup label="CV Generator link" stack>
          <ButtonGroupItem icon={state === "done" ? "check" : "copy"} onClick={copy}>{state === "done" ? "Copied" : state === "failed" ? "Could not copy" : "Copy"}</ButtonGroupItem>
          <ButtonGroupLink href={link.url} target="_blank" rel="noopener noreferrer" icon="external-link" aria-label="Open the CV Generator link">Open</ButtonGroupLink>
        </ButtonGroup>
      </div>
      <span className="sr-only" aria-live="polite">{state === "done" ? "Link copied" : state === "failed" ? "Could not copy the link" : ""}</span>
      {link.photo === "none" && <p className="cv-review__hint"><Icon name="info" size={14} /> {NO_PHOTO_NOTE}</p>}
      {link.tooLong && <Alert tone="warning">{LINK_TOO_LONG_NOTE}</Alert>}
    </div>
  );
}
