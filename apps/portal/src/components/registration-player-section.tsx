"use client";
import { useEffect, useState } from "react";
import { Alert, Button, ChipToggleGroup, CountryPicker, DatePicker, Dropdown, EmailLookupField, FormField, FormSection, Input, PhoneField, SourceTag, SummaryGrid, Tabs, ToneChip } from "@fxp/design-system";
import type { EmailMatch, SummaryItem } from "@fxp/design-system";
import { phoneCountries } from "@fxp/design-system/phone";
import { EditModal, NO_MODAL } from "./edit-modal";
import type { ModalControl } from "./edit-modal";
import { LeadApplicationPanel } from "./lead-application-panel";
import type { LeadContext } from "./lead-application-panel";
import { shortDate } from "@/lib/dates";
import { sectionErrorCount } from "@/lib/onboarding-sections";
import { COUNTRIES } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { contactName, scheduleLookup } from "@/lib/email-lookup";
import type { LookupContact } from "@/lib/email-lookup";
import { suggestQuery, suggestUrl } from "@/lib/contact-suggest";
import { leadSearchUrl, phoneQuery } from "@/lib/registration";
import type { LeadPrefill } from "@/lib/registration";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITIONS, POSITION_HELP, POSITION_NAMES, fitPositions, normalizePassports, normalizePositions, passportRegionOf, positionChoices } from "@/lib/field-lists";
import type { PositionCode } from "@/lib/field-lists";

/** Issue #277: list values as the form keeps them ("ST, RW"; "IT, US"). */
const joined = (codes: readonly string[]) => codes.join(", ");
const codesOf = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);

export const PLAYER_SECTION = { title: "Player", description: "Lead lookup, contact details, eligibility and playing positions." } as const;

/** Issue #705: "EU" after the EU countries in the passport list (an EU passport opens Europe routes). */
const EU_TAGS: Readonly<Record<string, string>> = Object.fromEntries(PASSPORT_OPTIONS.filter(option => passportRegionOf([option.value]) === "EU").map(option => [option.value, "EU"]));
const POSITION_OPTIONS = POSITIONS.map(code => ({ value: code, label: code, title: POSITION_NAMES[code] }));
/** "US +1 202 555 0147": the phone country and the number as the closer typed it. */
const phoneText = (country: string, national: string) => (national.trim() ? `${country.toUpperCase()} ${phoneCountries.find(item => item.iso === country.toLowerCase())?.code ?? ""} ${national.trim()}`.replace(/\s+/g, " ") : "");
/** Issue #792: the sub-tabs of the Player section, shown while a lead is picked. */
export type PlayerTab = "confirm" | "application";
const PLAYER_TABS: { value: PlayerTab; label: string }[] = [{ value: "confirm", label: "Confirm details" }, { value: "application", label: "From their application" }];
const TABS_ID = "player-lead";

/**
 * Issue #173 (Brief 5.1): the player part of the new registration. The first field searches GHL contacts by name or email (the search engine) or by WhatsApp number (GHL); picking
 * a match loads that lead's details and fills the names, email, WhatsApp, country, date of birth, passports, positions, level and goal. The picked contact's ID is kept
 * on the setup (`leadContactId`) and stays when the email is edited afterwards; "Not this lead" clears it.
 * Issue #792: while a lead is picked the section has two sub-tabs, "Confirm details" (the fields) and "From their application" (the lead's own answers, read only). Without a lead
 * there are no tabs.
 */
export function RegistrationPlayerSection({ answers, setup, errors, onAnswers, onSetup, onDerived, today, filled, countrySource, onPickLead, onClearLead, modal = NO_MODAL, leadContext = null, tab = "confirm", onTab }: {
  answers: OnboardingAnswers; setup: SetupAnswers; errors: Record<string, string>; today: string;
  onAnswers: (patch: Partial<OnboardingAnswers>) => void; onSetup: (patch: Partial<SetupAnswers>) => void;
  /** Issue #334: a value the form works out itself (a cleaned list); it never overwrites what the closer changed while a lead loads. Defaults to `onSetup`. */
  onDerived?: (patch: Partial<SetupAnswers>) => void;
  /** Issue #334 (R2 §2.1): the fields filled from the lead, each tagged "from application" until the closer changes it. */
  filled?: ReadonlySet<string>;
  /** Issue #907: what the lead's country was read from; a country from the phone is tagged "from phone". */
  countrySource?: LeadPrefill["countrySource"];
  /**
   * Issue #334: the form's lead pick (it clears the form, loads the lead and fills it) and "Not this lead". The pick answers null when a later pick or a clear replaced it, and
   * `filled: false` when the lead could not be loaded. Without them (tests, older callers) the section only keeps the lead's ID.
   */
  onPickLead?: (contact: LookupContact) => Promise<{ filled: boolean; unmapped: { positions: string[]; passports: string[] } } | null>;
  onClearLead?: () => void;
  /** Issue #705: the Edit player details modal (the form opens it, also for an error in one of its fields). */
  modal?: ModalControl;
  /** Issue #792: the picked lead's own answers (null without a lead) and the open sub-tab, which the form owns: a save with an error in this section opens "Confirm details". */
  leadContext?: LeadContext | null; tab?: PlayerTab; onTab?: (tab: PlayerTab) => void;
}) {
  const err = (name: string) => errors[name] ?? "";
  const source = (key: string) => (!filled?.has(key) ? undefined : key === "country" && countrySource === "phone" ? "from phone" : "from application");
  const derive = onDerived ?? onSetup;
  const [query, setQuery] = useState(""), [typed, setTyped] = useState(false);
  const [matches, setMatches] = useState<LookupContact[]>([]), [searching, setSearching] = useState(false);
  const [lead, setLead] = useState<{ name: string; state: "loading" | "filled" | "failed" } | null>(null);
  // Issue #277: the lead's GHL answers that are not on the lists, shown under the pickers for the closer to fix with the player.
  const [unmapped, setUnmapped] = useState<{ positions: string[]; passports: string[] }>({ positions: [], passports: [] });

  // Issue #277: an older value in the form (a saved draft typed as free text) is read through the lists: what maps becomes the picked codes, the rest a warning.
  useEffect(() => {
    const positions = normalizePositions(setup.positions), passports = normalizePassports(setup.passports);
    const cleanPositions = joined(fitPositions(positions.codes)), cleanPassports = joined(passports.codes.slice(0, MAX_PASSPORTS));
    if (cleanPositions === setup.positions && cleanPassports === setup.passports) return;
    setUnmapped(current => ({ positions: [...new Set([...current.positions, ...positions.unknown])], passports: [...new Set([...current.passports, ...passports.unknown])] }));
    derive({ positions: cleanPositions, passports: cleanPassports });
  }, [setup.positions, setup.passports, derive]);

  // One search at a time, a second after the last keystroke (scheduleLookup); a pick is not typing, so it does not search again.
  useEffect(() => {
    const text = typed ? phoneQuery(query) ?? suggestQuery(query) : undefined;
    if (!text) { setMatches([]); return; }
    const cancel = scheduleLookup(text, () => setSearching(true), found => { setMatches(found); setSearching(false); }, undefined, undefined, value => leadSearchUrl(value, suggestUrl));
    return () => { cancel(); setSearching(false); };
  }, [query, typed]);

  async function pick(match: EmailMatch) {
    const contact = matches.find(item => item.id === match.id);
    if (!contact) return;
    const name = contactName(contact) || contact.email;
    setTyped(false); setQuery(name); setMatches([]);
    setLead({ name, state: "loading" });
    // Issue #334: the last lead's warnings go at once; the form clears the fields and keeps the ID of this lead from the moment it is picked.
    setUnmapped({ positions: [], passports: [] });
    if (!onPickLead) { onSetup({ leadContactId: contact.id }); setLead({ name, state: "failed" }); return; }
    const result = await onPickLead(contact);
    // A later pick or "Not this lead" replaced this one: its answer changes nothing.
    if (!result) return;
    setUnmapped(result.unmapped);
    setLead({ name, state: result.filled ? "filled" : "failed" });
  }

  function clearLead() { setLead(null); setQuery(""); setUnmapped({ positions: [], passports: [] }); if (onClearLead) onClearLead(); else onSetup({ leadContactId: "" }); }

  const leadHelp = lead?.state === "loading" ? `Loading ${lead.name}…` : lead?.state === "filled" ? `Filled from ${lead.name}. Check each field with the player.`
    : lead?.state === "failed" ? `Linked to ${lead.name}. Their details could not be loaded: type what is missing.` : "Type a name, email or WhatsApp number. The form fills from GHL and the pre-call form; everything stays editable.";
  // Issue #360: one rule set. Blocked options are greyed out with the reason; a saved set that breaks a rule loads as it is, shows why and is refused on save until fixed.
  // Issue #705: the positions are chips with their order on them; the rule's reasons are the chips' tooltips.
  const positions = codesOf(setup.positions), choices = positionChoices(positions), passports = codesOf(setup.passports);
  const countryName = COUNTRIES.find(item => item.value === setup.country.toUpperCase())?.label ?? setup.country;
  const labelled = (key: string, label: string) => <>{label}{source(key) && <SourceTag>{source(key)}</SourceTag>}</>;
  const summary: SummaryItem[] = [
    { key: "firstName", label: labelled("firstName", "First name"), value: answers.firstName, error: err("firstName") },
    { key: "lastName", label: labelled("lastName", "Last name"), value: answers.lastName, error: err("lastName") },
    { key: "playerEmail", label: labelled("playerEmail", "Player's email address"), value: answers.playerEmail, error: err("playerEmail") },
    { key: "whatsapp", label: labelled("whatsappNational", "WhatsApp number"), value: phoneText(answers.phoneCountry, answers.whatsappNational), figure: true, error: err("whatsappNational") || err("phoneCountry") },
    { key: "country", label: labelled("country", "Country"), value: setup.country ? countryName : "", error: err("country") },
    { key: "dateOfBirth", label: labelled("dateOfBirth", "Date of birth"), value: setup.dateOfBirth ? shortDate(setup.dateOfBirth) : "", figure: true, error: err("dateOfBirth") },
  ];
  const noDetails = !answers.firstName && !answers.lastName && !answers.playerEmail && !answers.whatsappNational.trim() && !setup.country && !setup.dateOfBirth;
  const shown: PlayerTab = leadContext ? tab : "confirm";
  const panel = (value: PlayerTab) => (leadContext ? { id: value === shown ? `${TABS_ID}-panel` : undefined, role: "tabpanel", "aria-labelledby": `${TABS_ID}-tab-${value}`, hidden: value !== shown } : {});
  const edit = <Button type="button" variant="secondary" size="small" icon="edit" onClick={() => modal.onEdit("player")}>Edit</Button>;
  return (
    <FormSection id="contact" {...PLAYER_SECTION} card tag={<ToneChip tone="warning">Required</ToneChip>} action={edit} errorCount={sectionErrorCount(errors, "player")}>
      <FormField label="Find the lead" help={leadHelp} error={err("leadContactId")} wide
        labelAside={<>{setup.leadContactId && <Button type="button" variant="clear" size="small" onClick={clearLead}>Not this lead</Button>} Optional auto-fill</>}>
        <EmailLookupField type="text" name="leadSearch" placeholder="Name, email or WhatsApp number" maxLength={100} value={query} autoComplete="off"
          onChange={value => { setQuery(value); setTyped(true); }} onSelectMatch={pick} matches={matches.map(contact => ({ id: contact.id, name: contactName(contact), email: contact.email }))}
          searching={searching} fillHint="Fills the form from this lead" />
      </FormField>
      {leadContext && <Tabs tabs={PLAYER_TABS} active={shown} onChange={value => onTab?.(value as PlayerTab)} id={TABS_ID} panelId={`${TABS_ID}-panel`} label="Lead details" variant="underline" />}
      <div className="form-fields" {...panel("confirm")}>
        <SummaryGrid items={summary} columns={3} aria-label="Player details"
          footer={noDetails ? <Button type="button" variant="secondary" size="small" icon="user-plus" onClick={() => modal.onEdit("player")}>Add player details</Button> : <span className="field-help">Under 18: a parent pays.</span>} />
        <div className="wizard-grid">
          <CountryPicker id="passports" name="passports" label="Passports" options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={passports} error={err("passports")}
            help="Pick each passport country. An EU passport opens Europe routes." unrecognised={unmapped.passports} source={source("passports")} optionTags={EU_TAGS}
            labelAside={`${passports.length} / ${MAX_PASSPORTS} max`} onChange={value => onSetup({ passports: joined(value) })} />
          <div className="wizard-field">
            <div className="wizard-field__head">
              <span className="fxp-selection__label">Positions{source("positions") && <SourceTag>{source("positions")}</SourceTag>}</span>
              <span className="wizard-field__aside">{choices.slots} / {MAX_POSITIONS} slots</span>
            </div>
            <ChipToggleGroup<PositionCode> label="Positions" ordered places={choices.places} invalid={!!err("positions")} options={POSITION_OPTIONS} value={positions as PositionCode[]} disabledReasons={choices.reasons}
              onChange={value => onSetup({ positions: joined(value) })} />
            <p className="field-help">{POSITION_HELP}</p>
            {err("positions") && <p className="field-error" role="alert">{err("positions")}</p>}
            {!err("positions") && choices.problem && <Alert tone="warning" title="Fix these positions">{choices.problem}</Alert>}
            {unmapped.positions.length > 0 && <Alert tone="warning" title="Unrecognised: pick from the list">Not on the list: {unmapped.positions.join(", ")}.</Alert>}
          </div>
        </div>
      </div>
      {leadContext && <div className="form-fields" {...panel("application")} tabIndex={0}><LeadApplicationPanel context={leadContext} /></div>}
      <EditModal id="player" control={modal} description="These details go on the registration and the acceptance letter.">
        <div className="wizard-grid">
          <FormField label="First name" required error={err("firstName")} source={source("firstName")}>
            <Input name="firstName" value={answers.firstName} maxLength={120} autoComplete="off" placeholder="Player's first name" onChange={event => onAnswers({ firstName: event.target.value })} />
          </FormField>
          <FormField label="Last name" required error={err("lastName")} source={source("lastName")}>
            <Input name="lastName" value={answers.lastName} maxLength={120} autoComplete="off" placeholder="Player's last name" onChange={event => onAnswers({ lastName: event.target.value })} />
          </FormField>
          <FormField label="Player's email address" required error={err("playerEmail")} source={source("playerEmail")} help={setup.leadContactId ? "Editing the email keeps the picked lead." : undefined}>
            <Input name="playerEmail" type="email" value={answers.playerEmail} maxLength={254} autoComplete="off" placeholder="player@example.com" onChange={event => onAnswers({ playerEmail: event.target.value })} />
          </FormField>
          <PhoneField id="whatsapp" name="whatsapp" label="WhatsApp number" required country={answers.phoneCountry} value={answers.whatsappNational} error={err("whatsappNational")} source={source("whatsappNational")}
            onChange={({ country, national }) => onAnswers({ phoneCountry: country, whatsappNational: national })} />
          <FormField label="Country" required error={err("country")} help="Sets the time zone and the currency." source={source("country")}>
            <Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={setup.country} onChange={value => onSetup({ country: value })} />
          </FormField>
          <FormField label="Date of birth" required error={err("dateOfBirth")} help="Under 18: a parent pays." source={source("dateOfBirth")}>
            <DatePicker name="dateOfBirth" value={setup.dateOfBirth} max={today} yearMenus placeholder="Full date of birth" onChange={value => onSetup({ dateOfBirth: value })} />
          </FormField>
        </div>
      </EditModal>
    </FormSection>
  );
}
