"use client";
import { useEffect, useState } from "react";
import { Button, DatePicker, Dropdown, EmailLookupField, FormField, FormSection, Input, PhoneField } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";
import { COUNTRIES } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import type { OnboardingAnswers } from "@/lib/onboarding";
import { contactName, scheduleLookup } from "@/lib/email-lookup";
import type { LookupContact } from "@/lib/email-lookup";
import { suggestQuery, suggestUrl } from "@/lib/contact-suggest";
import { leadSearchUrl, phoneQuery, prefillPatches } from "@/lib/registration";
import type { LeadPrefill } from "@/lib/registration";

export const PLAYER_SECTION = { title: "Player", description: "Search the lead first: the form fills from GHL and the pre-call form. Everything stays editable." } as const;

/**
 * Issue #173 (Brief 5.1): the player part of the new registration. The first field searches GHL contacts by name or email (the search engine) or by WhatsApp number (GHL); picking
 * a match loads that lead's details and fills the names, email, WhatsApp, country, date of birth, nationality, passports, positions, level and goal. The picked contact's ID is kept
 * on the setup (`leadContactId`) and stays when the email is edited afterwards; "Not this lead" clears it.
 */
export function RegistrationPlayerSection({ answers, setup, errors, onAnswers, onSetup, today }: {
  answers: OnboardingAnswers; setup: SetupAnswers; errors: Record<string, string>; today: string;
  onAnswers: (patch: Partial<OnboardingAnswers>) => void; onSetup: (patch: Partial<SetupAnswers>) => void;
}) {
  const err = (name: string) => errors[name] ?? "";
  const [query, setQuery] = useState(""), [typed, setTyped] = useState(false);
  const [matches, setMatches] = useState<LookupContact[]>([]), [searching, setSearching] = useState(false);
  const [lead, setLead] = useState<{ name: string; state: "loading" | "filled" | "failed" } | null>(null);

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
    // The ID is the lead's from the moment it is picked, whatever the prefill does.
    onSetup({ leadContactId: contact.id });
    let prefill: LeadPrefill | undefined;
    try {
      const response = await fetch(`/api/onboarding/contacts/lead?id=${encodeURIComponent(contact.id)}`, { headers: { accept: "application/json" } });
      if (response.ok) prefill = ((await response.json()) as { lead?: LeadPrefill }).lead;
    } catch { prefill = undefined; }
    const patches = prefillPatches(prefill ?? { id: contact.id, firstName: contact.firstName, lastName: contact.lastName, email: contact.email });
    onAnswers(patches.answers);
    onSetup({ ...patches.setup, leadContactId: contact.id });
    setLead({ name, state: prefill ? "filled" : "failed" });
  }

  function clearLead() { setLead(null); setQuery(""); onSetup({ leadContactId: "" }); }

  const leadHelp = lead?.state === "loading" ? `Loading ${lead.name}…` : lead?.state === "filled" ? `Filled from ${lead.name}. Check each field with the player.`
    : lead?.state === "failed" ? `Linked to ${lead.name}. Their details could not be loaded: type what is missing.` : "Type a name, email or WhatsApp number.";
  const text = (name: "nationality" | "passports" | "positions", label: string, placeholder: string, max: number, help?: string) => (
    <FormField label={label} error={err(name)} help={help}>
      <Input name={name} value={setup[name]} maxLength={max} placeholder={placeholder} onChange={event => onSetup({ [name]: event.target.value })} />
    </FormField>
  );
  return (
    <FormSection id="contact" {...PLAYER_SECTION}>
      <FormField label="Find the lead" help={leadHelp} error={err("leadContactId")} wide>
        <EmailLookupField type="text" name="leadSearch" placeholder="Name, email or WhatsApp number" maxLength={100} value={query} autoComplete="off"
          onChange={value => { setQuery(value); setTyped(true); }} onSelectMatch={pick} matches={matches.map(contact => ({ id: contact.id, name: contactName(contact), email: contact.email }))}
          searching={searching} fillHint="Fills the form from this lead" />
      </FormField>
      {setup.leadContactId && <div><Button type="button" variant="clear" size="small" onClick={clearLead}>Not this lead</Button></div>}
      <div className="wizard-grid">
        <FormField label="First name" required error={err("firstName")}>
          <Input name="firstName" value={answers.firstName} maxLength={120} autoComplete="off" placeholder="Player's first name" onChange={event => onAnswers({ firstName: event.target.value })} />
        </FormField>
        <FormField label="Last name" required error={err("lastName")}>
          <Input name="lastName" value={answers.lastName} maxLength={120} autoComplete="off" placeholder="Player's last name" onChange={event => onAnswers({ lastName: event.target.value })} />
        </FormField>
        <FormField label="Player's email address" required error={err("playerEmail")} help={setup.leadContactId ? "Editing the email keeps the picked lead." : undefined}>
          <Input name="playerEmail" type="email" value={answers.playerEmail} maxLength={254} autoComplete="off" placeholder="player@example.com" onChange={event => onAnswers({ playerEmail: event.target.value })} />
        </FormField>
        <PhoneField id="whatsapp" name="whatsapp" label="WhatsApp number" required country={answers.phoneCountry} value={answers.whatsappNational} error={err("whatsappNational")}
          onChange={({ country, national }) => onAnswers({ phoneCountry: country, whatsappNational: national })} />
        <FormField label="Country" required error={err("country")} help="Sets the time zone and the currency.">
          <Dropdown name="country" options={COUNTRIES} placeholder="Choose a country" value={setup.country} onChange={value => onSetup({ country: value })} />
        </FormField>
        <FormField label="Date of birth" error={err("dateOfBirth")} help="Under 18: a parent pays.">
          <DatePicker name="dateOfBirth" value={setup.dateOfBirth} max={today} placeholder="Full date of birth" onChange={value => onSetup({ dateOfBirth: value })} />
        </FormField>
        {text("nationality", "Nationality", "For example American", 80)}
        {text("passports", "Passports", "For example USA, Italy", 200, "Comma separated. An EU passport opens Europe routes.")}
        {text("positions", "Positions", "For example Striker, Winger", 200, "Up to 3, comma separated.")}
      </div>
    </FormSection>
  );
}
