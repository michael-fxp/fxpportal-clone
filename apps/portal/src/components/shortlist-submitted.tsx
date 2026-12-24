import { AnswerCard, LinkRow, RankedPositions, StatusBadge, SummaryGrid } from "@fxp/design-system";
import type { IconName } from "@fxp/design-system";
import { POSITION_NAMES, passportName, positionChoices } from "@/lib/field-lists";
import { SHORTLIST_LABEL, dayText } from "@/lib/shortlist-form";
import type { ShortlistAnswers } from "@/lib/shortlist-form";

const LINKS = [["videoHighlight", "play-circle"], ["fullMatch", "film"], ["transfermarkt", "globe"]] as const satisfies readonly (readonly [keyof ShortlistAnswers, IconName])[];
const countries = (codes: readonly string[]) => codes.map(passportName).join(", ");

/** The player's saved answers as clubs read them: the club and dates, the positions and papers, then the links that were given. Staff see `ShortlistAnswersSummary`. */
export function ShortlistSubmitted({ answers }: { answers: ShortlistAnswers }) {
  const visa = answers.noVisa ? "None" : [answers.visasHeld, answers.visaExpiry && `expires ${dayText(answers.visaExpiry)}`].filter(Boolean).join(", ");
  const links = LINKS.filter(([field]) => answers[field]);
  return <>
    <AnswerCard title="Club & availability" badge={answers.freeAgent ? <StatusBadge>Free agent</StatusBadge> : <StatusBadge tone="gold">Active</StatusBadge>}>
      <SummaryGrid variant="facts" aria-label="Club and availability" items={[
        { key: "club", label: "Current club", value: answers.currentClub }, { key: "contract", label: "Contract expiry", value: answers.freeAgent ? "" : dayText(answers.contractExpiry), figure: true },
        { key: "available", label: "Available date", value: dayText(answers.availableDate), figure: true }, { key: "countries", label: "Preferences", value: countries(answers.countryPreferences) },
      ]} />
    </AnswerCard>
    <AnswerCard title="Positions & eligibility">
      <RankedPositions label="Positions" codes={answers.positions} places={positionChoices(answers.positions).places} names={POSITION_NAMES} />
      <SummaryGrid variant="flat" aria-label="Eligibility" items={[{ key: "passports", label: "Passports held", value: countries(answers.passports) }, { key: "visas", label: "Visas held", value: visa }]} />
    </AnswerCard>
    {links.length > 0 && <AnswerCard title="Scouting links" flush><div>{links.map(([field, icon]) => <LinkRow key={field} icon={icon} label={SHORTLIST_LABEL[field]} href={answers[field]} />)}</div></AnswerCard>}
  </>;
}
