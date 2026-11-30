"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, CheckboxGroup, Dropdown, FormField, HomeSection, Icon, Input, Item, ItemGroup, StatusBadge, Textarea } from "@fxp/design-system";
import { LEVEL_OPTIONS } from "@/lib/registration";
import { OPPORTUNITY_KINDS, OPPORTUNITY_POSITIONS_MAX, PASSPORT_REQUIREMENTS } from "@/lib/opportunities";
import { PARTNER_NOTES_MAX, PARTNER_OFFER_MAX, PARTNER_OPPORTUNITY_COPY as COPY, PARTNER_STATUS_LABEL, PARTNER_STATUS_TONE, PARTNER_TEAM_MAX, submissionFacts } from "@/lib/partner-opportunities";
import type { PartnerSubmission } from "@/lib/partner-opportunities";
import { COUNTRIES } from "@/lib/payment-plan";
import { POSITION_OPTIONS } from "@/lib/player-detail";
import { failureMessage } from "@/lib/http";
import { PartnerFrame } from "./partner-home";

type Draft = { country: string; team: string; positions: string[]; passport: string; kind: string; levelTier: string; offer: string; notes: string };
const blank = (countries: readonly string[]): Draft => ({ country: countries.length === 1 ? countries[0]! : "", team: "", positions: [], passport: "any", kind: "trial", levelTier: "", offer: "", notes: "" });

/**
 * Issue #268, slice C: the partner's opportunity form and the status of their own submissions. `countries` is the partner's countries: when set, the country list is
 * only those; when empty, any country (owner decision 4). The server checks the same rule. The notice sits under the Send button.
 */
export function PartnerOpportunities({ name, countries, submissions }: { name: string; countries: string[]; submissions: PartnerSubmission[] }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => blank(countries)), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const options = countries.length ? COUNTRIES.filter(option => countries.includes(option.value)) : COUNTRIES;
  const set = (patch: Partial<Draft>) => { setDraft(current => ({ ...current, ...patch })); setNotice(null); };
  async function send() {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/partner/opportunities", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...draft, offer: draft.offer.trim() || null, notes: draft.notes.trim() || null }) });
      if (!response.ok) { setNotice({ tone: "error", text: await failureMessage(response, "The opportunity could not be sent. Try again.") }); return; }
      setDraft(blank(countries)); setNotice({ tone: "success", text: COPY.sent }); router.refresh();
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <PartnerFrame name={name}>
      <p><Link href="/partner" className="partner-page__back"><Icon name="arrow-left" size={16} /> {COPY.back}</Link></p>
      <h1 className="ds-home-section__title">{COPY.title}</h1>
      <p className="muted">{COPY.intro}</p>
      <HomeSection title={COPY.formTitle}>
        <form className="fxp-stack" onSubmit={event => { event.preventDefault(); void send(); }}>
          <FormField label={COPY.country} required help={countries.length ? COPY.countryHelpLimited : undefined}>
            <Dropdown name="country" options={options} placeholder={COPY.countryAny} value={draft.country} onChange={country => set({ country })} />
          </FormField>
          <FormField label={COPY.team} required help={COPY.teamHelp}><Input name="team" maxLength={PARTNER_TEAM_MAX} value={draft.team} onChange={event => set({ team: event.target.value })} /></FormField>
          <CheckboxGroup label={COPY.positions} name="positions" required options={POSITION_OPTIONS} value={draft.positions}
            disabledValues={draft.positions.length >= OPPORTUNITY_POSITIONS_MAX ? POSITION_OPTIONS.map(option => option.value).filter(value => !draft.positions.includes(value)) : []}
            onChange={(value, checked) => set({ positions: checked ? [...draft.positions, value] : draft.positions.filter(item => item !== value) })} />
          <FormField label={COPY.passport} required><Dropdown name="passport" options={PASSPORT_REQUIREMENTS} value={draft.passport} onChange={passport => set({ passport })} /></FormField>
          <FormField label={COPY.kind} required><Dropdown name="kind" options={OPPORTUNITY_KINDS} value={draft.kind} onChange={kind => set({ kind })} /></FormField>
          <FormField label={COPY.levelTier} required><Dropdown name="levelTier" options={LEVEL_OPTIONS} placeholder="Choose a tier" value={draft.levelTier} onChange={levelTier => set({ levelTier })} /></FormField>
          <FormField label={COPY.offer} markOptional help={COPY.offerHelp}><Input name="offer" maxLength={PARTNER_OFFER_MAX} value={draft.offer} onChange={event => set({ offer: event.target.value })} /></FormField>
          <FormField label={COPY.notes} markOptional help={COPY.notesHelp}><Textarea name="notes" rows={4} maxLength={PARTNER_NOTES_MAX} value={draft.notes} onChange={event => set({ notes: event.target.value })} /></FormField>
          <div><Button type="submit" icon="paper-plane" disabled={busy}>{busy ? COPY.sending : COPY.send}</Button></div>
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        </form>
      </HomeSection>
      <HomeSection title={COPY.mineTitle}><PartnerSubmissionList submissions={submissions} /></HomeSection>
    </PartnerFrame>
  );
}

/** The partner's own submissions with their status, and the reason of a declined one. No staff name and no log id. */
export function PartnerSubmissionList({ submissions }: { submissions: PartnerSubmission[] }) {
  if (!submissions.length) return <p className="muted">{COPY.none}</p>;
  return (
    <ItemGroup aria-label={COPY.mineTitle}>
      {submissions.map(row => (
        <Item key={row.id} variant="outline" icon="megaphone" title={<>{row.team} <StatusBadge tone={PARTNER_STATUS_TONE[row.status]}>{PARTNER_STATUS_LABEL[row.status]}</StatusBadge></>}
          description={<>
            {submissionFacts(row)}<br />
            <span className="muted">{row.createdAt.slice(0, 10)}</span>
            {row.status === "declined" && row.declineReason && <><br />{COPY.reason}: {row.declineReason}</>}
          </>} />
      ))}
    </ItemGroup>
  );
}
