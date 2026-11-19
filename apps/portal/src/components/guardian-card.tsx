"use client";
import { useState } from "react";
import { Alert, Button, Card, Dropdown, FormField, Input, PhoneField } from "@fxp/design-system";
import { phoneCountries } from "@fxp/design-system/phone";
import { GUARDIAN_MESSAGES, GUARDIAN_RELATIONSHIPS, guardianProblem, guardianSchema, splitPhone } from "@/lib/guardian";
import type { GuardianCardState } from "@/lib/guardian";
import { failureMessage } from "@/lib/http";

const DEFAULT_COUNTRY = "ph";

/** Settings, players only (plan 0073): one guardian to add or edit up to the age cutoff. Older players and players with no date of birth see the fields disabled, with the reason. */
export function GuardianCard({ state }: { state: GuardianCardState }) {
  const start = splitPhone(state.saved?.phone ?? "");
  const [name, setName] = useState(state.saved?.name ?? state.prefill?.name ?? ""), [email, setEmail] = useState(state.saved?.email ?? state.prefill?.email ?? "");
  const [country, setCountry] = useState(start?.country ?? DEFAULT_COUNTRY), [national, setNational] = useState(start?.national ?? "");
  const [relationship, setRelationship] = useState(state.saved?.relationship ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [success, setSuccess] = useState(false);
  const editable = state.access === "eligible", disabled = !editable || busy;
  const reason = state.access === "over_age" || state.access === "unknown" ? GUARDIAN_MESSAGES[state.access] : "";
  const touch = () => { setError(""); setSuccess(false); };

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    touch();
    const digits = national.replace(/[\s().-]/g, ""), code = phoneCountries.find(item => item.iso === country)?.code ?? "";
    const input = guardianSchema.safeParse({ name, email, phone: digits ? code + digits : "", relationship });
    if (!input.success) { setError(guardianProblem(input.error)); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/player/guardian", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(input.data) });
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
          onCountryChange={iso => { setCountry(iso); touch(); }} onChange={next => { setNational(next.national); touch(); }} />
        <FormField label="Relationship" required><Dropdown name="guardianRelationship" options={GUARDIAN_RELATIONSHIPS} placeholder="Select a relationship" disabled={disabled} value={relationship} onChange={value => { setRelationship(value); touch(); }} /></FormField>
        {editable && <div><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button></div>}
        {(error || state.error) && <Alert tone="error">{error || state.error}</Alert>}
        {success && <Alert tone="success" title="Guardian details saved" />}
      </form>
    </Card>
  );
}
