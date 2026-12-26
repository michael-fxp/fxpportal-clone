import { ButtonGroup, ButtonGroupLink, Icon } from "@fxp/design-system";
import { CV_OWN_FILE } from "@/lib/cv";
import type { PlayerCv } from "@/lib/cv";

/**
 * Issue #793: a completed player's own CV, view and download only, at whatever status it had when they were completed (`GET /api/player/cv/file` serves the same file). An older
 * link stands in until a CV was approved, as on the CV card.
 */
export function CompletedCv({ cv, oldLink }: { cv: Pick<PlayerCv, "status" | "hasFile"> | null; oldLink: string }) {
  const old = oldLink && cv?.status !== "approved" ? oldLink : "";
  if (!cv?.hasFile && !old) return <p>There is no CV on your profile.</p>;
  return (
    <ButtonGroup label="Your CV">
      {cv?.hasFile && <ButtonGroupLink href={CV_OWN_FILE} target="_blank" rel="noopener noreferrer"><Icon name="file-pdf" size={16} /> Open CV</ButtonGroupLink>}
      {cv?.hasFile && <ButtonGroupLink href={`${CV_OWN_FILE}?download=1`}>Download CV</ButtonGroupLink>}
      {old && <ButtonGroupLink href={old} target="_blank" rel="noopener noreferrer">{cv?.hasFile ? "Open earlier CV" : "Open CV"} <Icon name="external-link" size={16} /></ButtonGroupLink>}
    </ButtonGroup>
  );
}
