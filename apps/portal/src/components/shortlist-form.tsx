"use client";
import { useState } from "react";
import { Alert, Button, Checkbox, ChipToggleGroup, CountryPicker, DatePicker, FormField, FormSection, Icon, Input, StatusBadge, SummaryGrid } from "@fxp/design-system";
import type { SummaryItem } from "@fxp/design-system";
import { useRouter } from "@/lib/router";
import { failureMessage } from "@/lib/http";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITIONS, POSITION_HELP, POSITION_NAMES, positionChoices } from "@/lib/field-lists";
import type { PositionCode } from "@/lib/field-lists";
import { YOUTUBE_HINT } from "@/lib/shortlist";
import { MAX_COUNTRY_PREFERENCES, SHORTLIST_SAVED, answerRows, dayText, formStatusLine, parseShortlistAnswers } from "@/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistErrors, ShortlistField, ShortlistView } from "@/lib/shortlist-form";

const POSITION_OPTIONS = POSITIONS.map(code => ({ value: code, label: code, title: POSITION_NAMES[code] }));
const PROFILE_HREF = "/player/profile";

/** The read-only profile part, with "Change in Profile" for the player. */
function ProfileBlock({ view, audience }: { view: ShortlistView; audience: "player" | "admin" }) {
  const { profile } = view;
  const items: SummaryItem[] = [
    { key: "firstName", label: "First name", value: profile.firstName }, { key: "lastName", label: "Last name", value: profile.lastName },
    { key: "email", label: "Email", value: profile.email }, { key: "dateOfBirth", label: "Date of birth", value: profile.dateOfBirth ? dayText(profile.dateOfBirth) : "", figure: true },
    { key: "whatsapp", label: "WhatsApp", value: profile.whatsapp, figure: true }, { key: "residence", label: "Country of residence", value: profile.residence },
  ];
  return <SummaryGrid items={items} columns={3} aria-label={audience === "player" ? "Your details" : "Player details"}
    footer={audience === "player" ? <a className="player-link" href={PROFILE_HREF}>Change in Profile <Icon name="arrow-right" size={16} /></a> : <span className="field-help">From the player&apos;s profile.</span>} />;
}

/** The CV row: the approved CV's portal link, read only. */
const CvRow = ({ url }: { url: string }) => (
  <FormField label="CV link" help="Your approved CV. It updates when the team approves a new version.">
    {url ? <a className="player-link" href={url} target="_blank" rel="noopener noreferrer">Open CV <Icon name="external-link" size={16} /></a> : <span className="muted">No approved CV yet.</span>}
  </FormField>
);

/**
 * Issue #702: the Shortlist form's fields, for the player (`/player/shortlist`) and for an admin (the Edit modal on Player Detail). `endpoint` is where Save sends the answers (PUT).
 * The browser runs the server's parser for the inline errors only; the server checks every field again. The notice sits under the button.
 */
export function ShortlistForm({ view, endpoint, audience, submitLabel, onSaved, onCancel }: {
  view: ShortlistView; endpoint: string; audience: "player" | "admin"; submitLabel: string; onSaved?: (answers: ShortlistAnswers, saved: { submittedAt: string }) => void; onCancel?: () => void;
}) {
  const [answers, setAnswers] = useState<ShortlistAnswers>(view.answers), [errors, setErrors] = useState<ShortlistErrors>({});
  const [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const set = (patch: Partial<ShortlistAnswers>) => {
    setAnswers(current => ({ ...current, ...patch }));
    setErrors(current => { const next = { ...current }; for (const key of Object.keys(patch) as ShortlistField[]) delete next[key]; return next; });
    setNotice(null);
  };
  const err = (field: ShortlistField) => errors[field];
  const choices = positionChoices(answers.positions);
  const count = (sections: readonly ShortlistField[]) => sections.filter(field => errors[field]).length;

  async function save() {
    setNotice(null);
    const parsed = parseShortlistAnswers(answers);
    if (!parsed.ok) { setErrors(parsed.errors); setNotice({ tone: "error", text: fixText(Object.keys(parsed.errors).length) }); return; }
    setBusy(true);
    try {
      const response = await fetch(endpoint, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(parsed.answers) });
      if (!response.ok) {
        const body = await response.clone().json().catch(() => null) as { errors?: ShortlistErrors } | null;
        if (body?.errors) { setErrors(body.errors); setNotice({ tone: "error", text: fixText(Object.keys(body.errors).length) }); return; }
        setNotice({ tone: "error", text: await failureMessage(response, "Your form could not be saved. Try again.") }); return;
      }
      const saved = await response.json().catch(() => null) as { submittedAt?: string } | null;
      setAnswers(parsed.answers); setNotice({ tone: "success", text: SHORTLIST_SAVED }); onSaved?.(parsed.answers, { submittedAt: saved?.submittedAt ?? new Date().toISOString() });
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }

  return (
    <form className="shortlist-form fxp-stack" noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      <FormSection title={audience === "player" ? "Your details" : "Player details"} description={audience === "player" ? "From your profile. Clubs see these with your answers." : "From the player's profile. Read only here."} card>
        <ProfileBlock view={view} audience={audience} />
      </FormSection>
      <FormSection title="Club and contract" card errorCount={count(["currentClub", "contractExpiry"])}>
        <Checkbox label="I'm a free agent" description="I have no club now." checked={answers.freeAgent} onChange={event => set({ freeAgent: event.target.checked })} />
        {!answers.freeAgent && (
          <div className="wizard-grid">
            <FormField label="Current club" required error={err("currentClub")}>
              <Input name="currentClub" value={answers.currentClub} maxLength={120} autoComplete="off" placeholder="Club name" onChange={event => set({ currentClub: event.target.value })} />
            </FormField>
            <FormField label="Contract expiry date" required error={err("contractExpiry")}>
              <DatePicker name="contractExpiry" value={answers.contractExpiry} yearMenus placeholder="Pick a date" onChange={value => set({ contractExpiry: value })} />
            </FormField>
          </div>
        )}
      </FormSection>
      <FormSection title="Passports and visas" card errorCount={count(["passports", "visasHeld", "visaExpiry"])}>
        <CountryPicker id="shortlist-passports" name="passports" label="Passports held" required options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={answers.passports} error={err("passports")}
          help="Pick each country you hold a passport for." labelAside={`${answers.passports.length} / ${MAX_PASSPORTS} max`} onChange={value => set({ passports: value })} />
        <Checkbox label="I don't hold a visa" checked={answers.noVisa} onChange={event => set({ noVisa: event.target.checked })} />
        {!answers.noVisa && (
          <div className="wizard-grid">
            <FormField label="Visas held" required error={err("visasHeld")} help="The type and the country, for example: US F-1 student visa.">
              <Input name="visasHeld" value={answers.visasHeld} maxLength={200} autoComplete="off" onChange={event => set({ visasHeld: event.target.value })} />
            </FormField>
            <FormField label="Visa expiry date" required error={err("visaExpiry")}>
              <DatePicker name="visaExpiry" value={answers.visaExpiry} yearMenus placeholder="Pick a date" onChange={value => set({ visaExpiry: value })} />
            </FormField>
          </div>
        )}
      </FormSection>
      <FormSection title="Positions and availability" card errorCount={count(["positions", "availableDate", "countryPreferences"])}>
        <div className="wizard-field">
          <div className="wizard-field__head">
            <span className="fxp-selection__label">Positions</span>
            <span className="wizard-field__aside">{choices.slots} / {MAX_POSITIONS} slots</span>
          </div>
          <ChipToggleGroup<PositionCode> label="Positions" ordered places={choices.places} invalid={!!err("positions")} options={POSITION_OPTIONS} value={answers.positions} disabledReasons={choices.reasons}
            onChange={value => set({ positions: value })} />
          <p className="field-help">{POSITION_HELP}</p>
          {err("positions") && <p className="field-error" role="alert">{err("positions")}</p>}
          {!err("positions") && choices.problem && <Alert tone="warning" title="Fix these positions">{choices.problem}</Alert>}
        </div>
        <div className="wizard-grid">
          <FormField label="Available date" required error={err("availableDate")} help="The first day you can join a club.">
            <DatePicker name="availableDate" value={answers.availableDate} yearMenus placeholder="Pick a date" onChange={value => set({ availableDate: value })} />
          </FormField>
          <CountryPicker id="shortlist-countries" name="countryPreferences" label="Country preferences" required options={PASSPORT_OPTIONS} max={MAX_COUNTRY_PREFERENCES} value={answers.countryPreferences}
            error={err("countryPreferences")} placeholder="Choose the countries" help="The countries you want to play in." labelAside={`${answers.countryPreferences.length} / ${MAX_COUNTRY_PREFERENCES} max`}
            onChange={value => set({ countryPreferences: value })} />
        </div>
      </FormSection>
      <FormSection title="Links" card errorCount={count(["videoHighlight", "fullMatch", "transfermarkt"])}>
        <div className="wizard-grid">
          <CvRow url={view.profile.cvUrl} />
          <FormField label="Video highlight" required error={err("videoHighlight")} help={view.linksVideoStep ? `${YOUTUBE_HINT}. Saving also updates the link on the video step.` : `${YOUTUBE_HINT}.`}>
            <Input name="videoHighlight" type="url" inputMode="url" value={answers.videoHighlight} maxLength={500} placeholder="https://www.youtube.com/watch?v=…" onChange={event => set({ videoHighlight: event.target.value })} />
          </FormField>
          <FormField label="Full match link" markOptional error={err("fullMatch")} help="A link to one full match. Dropbox link is ideal.">
            <Input name="fullMatch" type="url" inputMode="url" value={answers.fullMatch} maxLength={500} placeholder="https://" onChange={event => set({ fullMatch: event.target.value })} />
          </FormField>
          <FormField label="Transfermarkt link" markOptional error={err("transfermarkt")} help="Your Transfermarkt profile, if you have one.">
            <Input name="transfermarkt" type="url" inputMode="url" value={answers.transfermarkt} maxLength={500} placeholder="https://www.transfermarkt.com/…" onChange={event => set({ transfermarkt: event.target.value })} />
          </FormField>
        </div>
      </FormSection>
      <div className="fxp-row">
        <Button type="submit" loading={busy} disabled={busy}>{submitLabel}</Button>
        {onCancel && <Button type="button" variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>}
      </div>
      {notice && <Alert tone={notice.tone} title={notice.tone === "error" ? "Not saved" : undefined}>{notice.text}</Alert>}
    </form>
  );
}
const fixText = (count: number) => (count === 1 ? "Fix the field marked above." : `Fix the ${count} fields marked above.`);

/** The saved answers, read only (the player's View and the staff card). */
export function ShortlistAnswersSummary({ answers, label = "Shortlist answers" }: { answers: ShortlistAnswers; label?: string }) {
  const items: SummaryItem[] = answerRows(answers).map(row => ({
    key: row.field, label: row.label, figure: /Date|date/.test(row.label),
    value: /^https:\/\//.test(row.text) ? <a className="player-link" href={row.text} target="_blank" rel="noopener noreferrer">Open <Icon name="external-link" size={16} /></a> : row.text,
  }));
  return <SummaryGrid items={items} columns={3} aria-label={label} />;
}

/**
 * The player's page body: the form until the first submit (a grandfathered player starts from their earlier answers), then the saved answers with Edit. Saving refreshes the page.
 */
export function ShortlistFormPage({ view }: { view: ShortlistView }) {
  const router = useRouter();
  const [answers, setAnswers] = useState(view.answers), [submittedAt, setSubmittedAt] = useState(view.submittedAt), submitted = !!submittedAt;
  const [editing, setEditing] = useState(!submitted), [saved, setSaved] = useState(false);
  return (
    <div className="shortlist-page fxp-stack">
      <header className="fxp-stack">
        <h1 className="section-title">Shortlist form</h1>
        <p className="muted">Clubs read these answers when the team puts you forward. You can change them at any time.</p>
        {submitted && <p><StatusBadge tone="success" icon="check-circle">{formStatusLine({ submittedAt, grandfatheredAt: view.grandfatheredAt })}</StatusBadge></p>}
        {!submitted && view.grandfatheredAt && <Alert tone="info" title="We copied your earlier answers">You are already on the Shortlist. Check the answers and submit them when you can.</Alert>}
      </header>
      {editing
        ? <ShortlistForm view={{ ...view, answers }} endpoint="/api/player/shortlist" audience="player" submitLabel={submitted ? "Save changes" : "Submit"}
          onCancel={submitted ? () => setEditing(false) : undefined}
          onSaved={(next, result) => { setAnswers(next); setSubmittedAt(result.submittedAt); setSaved(true); setEditing(false); router.refresh(); }} />
        : <>
          <ShortlistAnswersSummary answers={answers} label="Your Shortlist answers" />
          <div className="fxp-row"><Button type="button" variant="secondary" icon="edit" onClick={() => { setSaved(false); setEditing(true); }}>Edit answers</Button></div>
          {saved && <Alert tone="success">{SHORTLIST_SAVED}</Alert>}
        </>}
    </div>
  );
}
