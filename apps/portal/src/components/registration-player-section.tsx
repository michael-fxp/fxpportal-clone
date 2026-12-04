"use client";
import { useEffect, useState } from "react";
import { Button, CountryPicker, DatePicker, Dropdown, EmailLookupField, FormField, FormGroup, FormSection, Input, PhoneField, PositionPicker, ToneChip } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";
import { COUNTRIES } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { contactName, scheduleLookup } from "@/lib/email-lookup";
import type { LookupContact } from "@/lib/email-lookup";
import { suggestQuery, suggestUrl } from "@/lib/contact-suggest";
import { leadSearchUrl, phoneQuery } from "@/lib/registration";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITION_HELP, POSITION_PICKER_OPTIONS, fitPositions, normalizePassports, normalizePositions, positionChoices } from "@/lib/field-lists";

/** Issue #277: list values as the form keeps them ("ST, RW"; "IT, US"). */
const joined = (codes: readonly string[]) => codes.join(", ");
const codesOf = (value: string) => value.split(",").map(item => item.trim()).filter(Boolean);

export const PLAYER_SECTION = { title: "Player", description: "Lead lookup, contact details, eligibility and playing positions." } as const;

/** Issue #371: a numbered section's open state, from the form (Expand all, and errors on save). */
export type SectionToggle = { open?: boolean; onOpenChange?: (open: boolean) => void };

/**
 * Issue #173 (Brief 5.1): the player part of the new registration. The first field searches GHL contacts by name or email (the search engine) or by WhatsApp number (GHL); picking
 * a match loads that lead's details and fills the names, email, WhatsApp, country, date of birth, nationality, passports, positions, level and goal. The picked contact's ID is kept
 * on the setup (`leadContactId`) and stays when the email is edited afterwards; "Not this lead" clears it.
 */
export function RegistrationPlayerSection({ answers, setup, errors, onAnswers, onSetup, onDerived, today, filled, onPickLead, onClearLead, open, onOpenChange }: SectionToggle & {
  answers: OnboardingAnswers; setup: SetupAnswers; errors: Record<string, string>; today: string;
  onAnswers: (patch: Partial<OnboardingAnswers>) => void; onSetup: (patch: Partial<SetupAnswers>) => void;
  /** Issue #334: a value the form works out itself (a cleaned list); it never overwrites what the closer changed while a lead loads. Defaults to `onSetup`. */
  onDerived?: (patch: Partial<SetupAnswers>) => void;
  /** Issue #334 (R2 §2.1): the fields filled from the lead, each tagged "from application" until the closer changes it. */
  filled?: ReadonlySet<string>;
  /**
   * Issue #334: the form's lead pick (it clears the form, loads the lead and fills it) and "Not this lead". The pick answers null when a later pick or a clear replaced it, and
   * `filled: false` when the lead could not be loaded. Without them (tests, older callers) the section only keeps the lead's ID.
   */
  onPickLead?: (contact: LookupContact) => Promise<{ filled: boolean; unmapped: { positions: string[]; passports: string[] } } | null>;
  onClearLead?: () => void;
}) {
  const err = (name: string) => errors[name] ?? "";
  const source = (key: string) => (filled?.has(key) ? "from application" : undefined);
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
  const positions = codesOf(setup.positions), choices = positionChoices(positions);
  const text = (name: "nationality", label: string, placeholder: string, max: number, help?: string) => (
    <FormField label={label} error={err(name)} help={help} source={source(name)}>
      <Input name={name} value={setup[name]} maxLength={max} placeholder={placeholder} onChange={event => onSetup({ [name]: event.target.value })} />
    </FormField>
  );
  return (
    <FormSection id="contact" {...PLAYER_SECTION} tag={<ToneChip tone="warning">Required</ToneChip>} collapsible open={open} onOpenChange={onOpenChange}>
      <FormGroup title="Lead lookup" aside="Optional auto-fill">
      <FormField label="Find the lead" help={leadHelp} error={err("leadContactId")} wide>
        <EmailLookupField type="text" name="leadSearch" placeholder="Name, email or WhatsApp number" maxLength={100} value={query} autoComplete="off"
          onChange={value => { setQuery(value); setTyped(true); }} onSelectMatch={pick} matches={matches.map(contact => ({ id: contact.id, name: contactName(contact), email: contact.email }))}
          searching={searching} fillHint="Fills the form from this lead" />
      </FormField>
      {setup.leadContactId && <div><Button type="button" variant="clear" size="small" onClick={clearLead}>Not this lead</Button></div>}
      </FormGroup>
      <FormGroup title="Identity & contact">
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
      </div>
      </FormGroup>
      <FormGroup title="Eligibility & positions">
      <div className="wizard-grid">
        <FormField label="Country" required error={err("country")} help="Sets the time zone and the currency." source={source("country")}>
          <Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={setup.country} onChange={value => onSetup({ country: value })} />
        </FormField>
        <FormField label="Date of birth" required error={err("dateOfBirth")} help="Under 18: a parent pays." source={source("dateOfBirth")}>
          <DatePicker name="dateOfBirth" value={setup.dateOfBirth} max={today} yearMenus placeholder="Full date of birth" onChange={value => onSetup({ dateOfBirth: value })} />
        </FormField>
        {text("nationality", "Nationality", "For example American", 80)}
        <CountryPicker id="passports" name="passports" label="Passports" options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={codesOf(setup.passports)} error={err("passports")}
          help="Pick each passport country. An EU passport opens Europe routes." unrecognised={unmapped.passports} source={source("passports")}
          onChange={value => onSetup({ passports: joined(value) })} />
        <PositionPicker id="positions" name="positions" label="Positions" className="wide" options={POSITION_PICKER_OPTIONS} max={MAX_POSITIONS} value={positions} error={err("positions")}
          help={POSITION_HELP} disabledReasons={choices.reasons} chipTags={choices.roles} selectionCount={choices.slots}
          warning={err("positions") ? "" : choices.problem} warningTitle="Fix these positions" unrecognised={unmapped.positions} source={source("positions")}
          onChange={value => onSetup({ positions: joined(value) })} />
      </div>
      </FormGroup>
    </FormSection>
  );
}
