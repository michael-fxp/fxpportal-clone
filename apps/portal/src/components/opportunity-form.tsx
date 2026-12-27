"use client";
import type { ReactNode } from "react";
import { Alert, Button, CheckboxGroup, DatePicker, Dropdown, FormField, Input, Modal, Textarea } from "@fxp/design-system";
import { levelOptions } from "@/lib/levels";
import {
  MINIMUM_LEVEL_HELP, MINIMUM_LEVEL_LABEL,
  OPPORTUNITY_KINDS, OPPORTUNITY_PERKS_MAX, OPPORTUNITY_POSITIONS_MAX, OPPORTUNITY_REQUIREMENTS_MAX, OPPORTUNITY_SALARY_MAX, OPPORTUNITY_TEXT_MAX, PASSPORT_REQUIREMENTS, SALARY_HELP,
  looksLikeClub,
} from "@/lib/opportunities";
import type { OpportunityDraft, OpportunityStatus } from "@/lib/opportunities";
import { COUNTRIES } from "@/lib/payment-plan";
import { POSITION_OPTIONS } from "@/lib/player-detail";

/**
 * The Opportunities log's form in its modal (issue #179), shared by the log's Add and Edit, a partner's Publish (#268) and, issue #482, a bank row's "Publish to players".
 * It never imports the bank: callers pass the draft and the words. Each refusal sits under the Save button (#489). `status`: the Open or Closed choice of a publish
 * (decision 13, default Open); the log's Add and Edit leave it out (rows open and close from the table).
 */
export const OPPORTUNITY_STATUS_OPTIONS = [{ value: "open", label: "Open (players see it now)" }, { value: "closed", label: "Closed (not shown yet)" }] as const;

/** Issue #489: the Salary field's help; with requests on the row it says the salary is locked, and over the limit it says so (the API refuses 41). */
export const salaryHelp = (salary: string, requests: number) =>
  salary.trim().length > OPPORTUNITY_SALARY_MAX ? `Keep the salary to ${OPPORTUNITY_SALARY_MAX} characters.`
    : requests > 0 ? `Locked: ${requests === 1 ? "a player has" : `${requests} players have`} requested this role, so the salary cannot be changed. For example "€1,500-2,000 / month".`
      : `${SALARY_HELP} For example "€1,500-2,000 / month". Up to ${OPPORTUNITY_SALARY_MAX} characters.`;
/** Issue #482: the Timing help; a prefilled text over the limit says so before Save (the API refuses it with the same words). */
export const timingHelp = (timing: string) =>
  timing.trim().length > OPPORTUNITY_TEXT_MAX ? `Keep the timing to ${OPPORTUNITY_TEXT_MAX} characters. It has ${timing.trim().length}: shorten it before you save.`
    : `For example "Arrive early Jan". Up to ${OPPORTUNITY_TEXT_MAX} characters.`;
/** Issue #482: the help of a long optional text, with the over-the-limit line. */
const lengthHelp = (what: string, text: string, max: number, normal: string) =>
  text.trim().length > max ? `Keep the ${what} to ${max} characters.` : `${normal}Up to ${max} characters.`;

export function OpportunityFormModal({ title, draft, onChange, onCancel, onSave, busy, error, saveLabel = "Save", intro, requests = 0, status, onStatusChange }: {
  title: string; draft: OpportunityDraft; onChange: (patch: Partial<OpportunityDraft>) => void; onCancel: () => void; onSave: () => void; busy: boolean; error: string;
  saveLabel?: string; intro?: ReactNode; /** The row's request count (the salary lock's help). */ requests?: number;
  status?: OpportunityStatus; onStatusChange?: (status: OpportunityStatus) => void;
}) {
  return (
    <Modal open onClose={onCancel} title={title} footerAlign="end" footer={<>
      <div className="fxp-row"><Button variant="secondary" onClick={onCancel}>Cancel</Button><Button disabled={busy} onClick={onSave}>{busy ? "Saving…" : saveLabel}</Button></div>
      {error && <Alert tone="error">{error}</Alert>}
    </>}>
      <div className="fxp-stack">
        {intro}
        <FormField label="Country" required><Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={draft.country} onChange={country => onChange({ country })} /></FormField>
        <FormField label={MINIMUM_LEVEL_LABEL} help={MINIMUM_LEVEL_HELP} required><Dropdown name="levelTier" options={levelOptions(draft.levelTier)} placeholder="Choose a level" value={draft.levelTier} onChange={levelTier => onChange({ levelTier })} /></FormField>
        <CheckboxGroup label={`Positions (up to ${OPPORTUNITY_POSITIONS_MAX})`} name="positions" required options={POSITION_OPTIONS} value={draft.positions}
          disabledValues={draft.positions.length >= OPPORTUNITY_POSITIONS_MAX ? POSITION_OPTIONS.map(option => option.value).filter(value => !draft.positions.includes(value)) : []}
          onChange={(value, checked) => onChange({ positions: checked ? [...draft.positions, value] : draft.positions.filter(item => item !== value) })} />
        <FormField label="League or division" markOptional help={looksLikeClub(draft.division) ? "This looks like a club name. Enter the league or division only." : `For example "Division 2" or "III Liga". Never a club name. Up to ${OPPORTUNITY_TEXT_MAX} characters.`}>
          <Input name="division" maxLength={OPPORTUNITY_TEXT_MAX} value={draft.division} onChange={event => onChange({ division: event.target.value })} />
        </FormField>
        <FormField label="Trial or signing" required><Dropdown name="kind" options={OPPORTUNITY_KINDS} placeholder="Choose trial or signing" value={draft.kind} onChange={kind => onChange({ kind })} /></FormField>
        <FormField label="Opportunity date" required><DatePicker name="opportunityOn" value={draft.opportunityOn} onChange={opportunityOn => onChange({ opportunityOn })} /></FormField>
        <FormField label="Passport requirement" required><Dropdown name="passport" options={PASSPORT_REQUIREMENTS} value={draft.passport} onChange={passport => onChange({ passport })} /></FormField>
        <FormField label="Minimum age" markOptional><Input name="ageMin" type="number" inputMode="numeric" min={10} max={60} value={draft.ageMin} onChange={event => onChange({ ageMin: event.target.value })} /></FormField>
        <FormField label="Maximum age" markOptional><Input name="ageMax" type="number" inputMode="numeric" min={10} max={60} value={draft.ageMax} onChange={event => onChange({ ageMax: event.target.value })} /></FormField>
        <FormField label="Timing" markOptional help={timingHelp(draft.timing)}>
          <Input name="timing" value={draft.timing} onChange={event => onChange({ timing: event.target.value })} />
        </FormField>
        <FormField label="Salary" markOptional help={salaryHelp(draft.salary, requests)}>
          <Input name="salary" maxLength={OPPORTUNITY_SALARY_MAX} value={draft.salary} onChange={event => onChange({ salary: event.target.value })} />
        </FormField>
        <FormField label="Perks" markOptional help={lengthHelp("perks", draft.perks, OPPORTUNITY_PERKS_MAX, "Shown to live players on the card. ")}>
          <Input name="perks" maxLength={OPPORTUNITY_PERKS_MAX} value={draft.perks} onChange={event => onChange({ perks: event.target.value })} />
        </FormField>
        <FormField label="Requirements" markOptional help={lengthHelp("requirements", draft.requirements, OPPORTUNITY_REQUIREMENTS_MAX, "Shown to live players on the card. ")}>
          <Textarea name="requirements" rows={3} maxLength={OPPORTUNITY_REQUIREMENTS_MAX} value={draft.requirements} onChange={event => onChange({ requirements: event.target.value })} />
        </FormField>
        {status && onStatusChange && (
          <FormField label="Status" required help="Open shows it to live players now and alerts the players it fits.">
            <Dropdown name="status" options={OPPORTUNITY_STATUS_OPTIONS} value={status} onChange={value => onStatusChange(value === "closed" ? "closed" : "open")} />
          </FormField>
        )}
      </div>
    </Modal>
  );
}
