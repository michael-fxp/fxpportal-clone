"use client";
import { useState } from "react";
import { Alert, Button, Card, Checkbox, Dropdown, FormField, Input, PhoneField } from "@fxp/design-system";
import { phoneCountries } from "@fxp/design-system/phone";
import { GUARDIAN_MESSAGES, GUARDIAN_PHONE_HINT, GUARDIAN_RELATIONSHIPS, guardianProblem, guardianSchema, splitPhone } from "@/lib/guardian";
import type { GuardianCardState } from "@/lib/guardian";
import { failureMessage } from "@/lib/http";
import { PRIVACY_COPY, PRIVACY_PATH } from "@/lib/privacy";

const DEFAULT_COUNTRY = "ph";

/**
 * Settings, players only (plan 0073): one guardian to add or edit up to the age cutoff. Older players and players with no date of birth see the fields disabled, with the reason.
 * Issue #455 PR 4: with nothing saved, the phone can come from GHL's Parent Phone Number ("from application" until edited); a number GHL has that fails the rule leaves a note.
 */
export function GuardianCard({ state }: { state: GuardianCardState }) {
  const start = splitPhone(state.saved?.phone ?? state.prefill?.phone ?? "");
  const [phoneFromGhl, setPhoneFromGhl] = useState(!state.saved && !!state.prefill?.phone && !!start);
  const [name, setName] = useState(state.saved?.name ?? state.prefill?.name ?? ""), [email, setEmail] = useState(state.saved?.email ?? state.prefill?.email ?? "");
  const [country, setCountry] = useState(start?.country ?? DEFAULT_COUNTRY), [national, setNational] = useState(start?.national ?? "");
  const [relationship, setRelationship] = useState(state.saved?.relationship ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [success, setSuccess] = useState(false);
  // Issue #279: the guardian's agreement to the Privacy Policy, ticked on every save and recorded with it.
  const [agreed, setAgreed] = useState(false);
  const editable = state.access === "eligible", disabled = !editable || busy;
  const reason = state.access === "over_age" || state.access === "unknown" ? GUARDIAN_MESSAGES[state.access] : "";
  const touch = () => { setError(""); setSuccess(false); };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    touch();
    const digits = national.replace(/[\s().-]/g, ""), code = phoneCountries.find(item => item.iso === country)?.code ?? "";
    const input = guardianSchema.safeParse({ name, email, phone: digits ? code + digits : "", relationship });
    if (!input.success) { setError(guardianProblem(input.error)); return; }
    if (!agreed) { setError(PRIVACY_COPY.guardianTickMissing); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/player/guardian", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...input.data, privacyConsent: true }) });
      if (!response.ok) { setError(await failureMessage(response, "The guardian could not be saved.")); return; }
      setSuccess(true);
    } catch { setError("Unable to connect. Please try again."); }
    finally { setBusy(false); }
  }

  return (
    <Card className="settings-guardian-card">
      <h2 id="guardian-title">Guardian</h2>
      <p className="muted">{reason || "The parent or guardian the FUTXPERFORM team can contact about you."}</p>
      <form className="fxp-stack" aria-labelledby="guardian-title" aria-busy={busy} noValidate onSubmit={submit}>
        <FormField label="Guardian name" required><Input name="guardianName" autoComplete="off" disabled={disabled} value={name} onChange={event => { setName(event.target.value); touch(); }} /></FormField>
        <FormField label="Guardian email" required><Input name="guardianEmail" type="email" autoComplete="off" disabled={disabled} value={email} onChange={event => { setEmail(event.target.value); touch(); }} /></FormField>
        <PhoneField id="guardian-phone" label="Guardian phone" required disabled={disabled} help="Select the country, then enter the number without the country code." country={country} value={national}
          source={phoneFromGhl ? "from application" : undefined}
          onCountryChange={iso => { setCountry(iso); setPhoneFromGhl(false); touch(); }} onChange={next => { setNational(next.national); setPhoneFromGhl(false); touch(); }} />
        {editable && !state.saved && state.prefill?.phoneHint && <Alert tone="warning" title="Unrecognised: enter the number">{GUARDIAN_PHONE_HINT}</Alert>}
        <FormField label="Relationship" required><Dropdown name="guardianRelationship" options={GUARDIAN_RELATIONSHIPS} placeholder="Select a relationship" disabled={disabled} value={relationship} onChange={value => { setRelationship(value); touch(); }} /></FormField>
        {editable && <div>
          <Checkbox name="guardianPrivacyConsent" label={PRIVACY_COPY.guardianTick} disabled={busy} checked={agreed} onChange={event => { setAgreed(event.target.checked); touch(); }} />
          <p className="field-help"><a className="link" href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">{PRIVACY_COPY.policyLink}</a></p>
        </div>}
        {editable && <div><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>}
        {(error || state.error) && <Alert tone="error">{error || state.error}</Alert>}
        {success && <Alert tone="success" title="Guardian details saved" />}
      </form>
    </Card>
  );
}
