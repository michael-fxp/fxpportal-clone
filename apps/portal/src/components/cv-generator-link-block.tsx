"use client";
import { Alert, ButtonGroup, ButtonGroupItem, ButtonGroupLink, FormField, Icon, Input, useCopy } from "@fxp/design-system";
import { LINK_TOO_LONG_NOTE, NO_GHL_PHOTO_NOTE } from "@/lib/cv-generator-link";
import type { GeneratorLink } from "@/lib/cv-generator-link";

/**
 * Issue #675: the `?cv=` CV Generator link under Open CV Generator, for admins (the server sends nothing to anyone else). The link is shown read-only; Copy link puts it on the clipboard (the design
 * system's copy feedback) and Open opens it in a new tab. It carries the player's answers in the URL, so nothing here sends it anywhere by itself.
 */
export function CvGeneratorLinkBlock({ link }: { link: GeneratorLink }) {
  const { state, copy } = useCopy(link.url);
  return (
    <div className="cv-review__link fxp-stack">
      <div className="cv-review__field">
        <FormField label="CV Generator link" help="Holds the player's answers in the link, so share it with the team only.">
          <Input readOnly value={link.url} onFocus={event => event.currentTarget.select()} />
        </FormField>
      </div>
      <div className="cv-card__actions">
        <ButtonGroup label="CV Generator link" stack>
          <ButtonGroupItem icon={state === "done" ? "check" : "copy"} onClick={copy}>{state === "done" ? "Link copied" : state === "failed" ? "Could not copy" : "Copy link"}</ButtonGroupItem>
          <ButtonGroupLink href={link.url} target="_blank" rel="noopener noreferrer" icon="external-link" aria-label="Open the CV Generator link">Open</ButtonGroupLink>
        </ButtonGroup>
      </div>
      <span className="sr-only" aria-live="polite">{state === "done" ? "Link copied" : state === "failed" ? "Could not copy the link" : ""}</span>
      {link.photoMissing && <p className="cv-review__hint"><Icon name="info" size={14} /> {NO_GHL_PHOTO_NOTE}</p>}
      {link.tooLong && <Alert tone="warning">{LINK_TOO_LONG_NOTE}</Alert>}
    </div>
  );
}
