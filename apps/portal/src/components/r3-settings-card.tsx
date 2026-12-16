"use client";
import { useState } from "react";
import { ActionStack, Alert, Button, Card, FormField, Input, MoneyInput, SectionCard, Switch, Textarea } from "@fxp/design-system";
import { R3_DEFINITIONS, parseR3Value } from "@/lib/r3-settings";
import type { R3Definition, R3Settings } from "@/lib/r3-settings";

/** A value as the form holds it: text for numbers (euros for a money setting), a boolean for a switch. */
type Draft = Record<string, string | boolean>;
const draftOf = (settings: R3Settings): Draft => Object.fromEntries(R3_DEFINITIONS.map(definition => {
  const value = settings[definition.key];
  return [definition.key, definition.kind === "minor" ? ((value as number) / 100).toFixed(2) : typeof value === "boolean" ? value : String(value)];
}));

/**
 * The PUT /api/settings/r3 body for a draft: money in minor units, numbers as numbers. A viewer who is not the funds approver leaves out the tolerance keys (the server
 * refuses them with 403). With a `saved` draft, only the keys that changed since that save are sent, so a stale value in this card never overwrites a newer one
 * saved elsewhere (the Payment card also writes the tolerance). Returns the key of the first value that is not valid for its kind, so the form can say which one.
 */
export function r3SavePayload(draft: Draft, approver: boolean, saved?: Draft): { body: Record<string, unknown> } | { invalid: string } {
  const body: Record<string, unknown> = {};
  for (const definition of R3_DEFINITIONS) {
    if ("approverOnly" in definition && !approver) continue;
    if (saved && draft[definition.key] === saved[definition.key]) continue;
    const raw = draft[definition.key];
    const value = definition.kind === "minor" && typeof raw === "string" && /^\d{1,4}(\.\d{1,2})?$/.test(raw.trim()) ? Math.round(Number(raw.trim()) * 100)
      : definition.kind === "minor" ? undefined : typeof raw === "string" && definition.kind !== "text" ? raw.trim() : raw;
    if (parseR3Value(definition, value) === undefined) return { invalid: definition.key };
    body[definition.key] = typeof value === "string" && definition.kind !== "text" ? Number(value) : value;
  }
  return { body };
}

/**
 * Issue #592 (R3.1 spec 7.4): the settings the payment, check-in, opportunity and link rules read, on Settings for funds reviewers. The tolerance is the funds approver's
 * (`approver`), as the flat tolerance already is. Every row comes from `R3_DEFINITIONS`, so a new setting needs no change here.
 */
export function R3SettingsCard({ initial, approver = false, sectionValue }: { initial: R3Settings; approver?: boolean; sectionValue?: string }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial)), [saved, setSaved] = useState<Draft>(() => draftOf(initial)), [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "info" | "error"; text: string } | null>(null), [invalid, setInvalid] = useState("");
  const set = (key: string, value: string | boolean) => setDraft(current => ({ ...current, [key]: value }));

  async function save() {
    const payload = r3SavePayload(draft, approver, saved);
    if ("body" in payload && Object.keys(payload.body).length === 0) { setMessage({ tone: "info", text: "Nothing to save." }); return; }
    if ("invalid" in payload) { setInvalid(payload.invalid); setMessage({ tone: "error", text: `Check ${R3_DEFINITIONS.find(definition => definition.key === payload.invalid)?.label ?? "the settings"}.` }); return; }
    setBusy(true); setMessage(null); setInvalid("");
    try {
      const response = await fetch("/api/settings/r3", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(payload.body) });
      const data = await response.json().catch(() => ({})) as { error?: string; fields?: Record<string, string>; settings?: R3Settings };
      if (response.ok && data.settings) { setDraft(draftOf(data.settings)); setSaved(draftOf(data.settings)); }
      else setInvalid(Object.keys(data.fields ?? {})[0] ?? "");
      setMessage(response.ok ? { tone: "info", text: "Settings saved." } : { tone: "error", text: data.error || "The settings could not be saved." });
    } catch { setMessage({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }

  const field = (definition: R3Definition) => {
    const locked = ("approverOnly" in definition && !approver) || busy, value = draft[definition.key];
    if (definition.kind === "boolean") return (
      <div key={definition.key} className="settings-inline-row">
        <div className="settings-inline-row__text">
          <strong className="settings-inline-row__label">{definition.label}</strong>
          <p className="muted">{definition.help}</p>
        </div>
        <Switch label={definition.label} checked={value === true} disabled={locked} onChange={checked => set(definition.key, checked)} />
      </div>
    );
    return (
      <FormField key={definition.key} label={definition.label} help={definition.help} error={invalid === definition.key ? "Check this value." : undefined} wide={definition.kind === "text"}>
        {definition.kind === "minor" ? <MoneyInput name={definition.key} currency="EUR" value={String(value)} min={definition.min! / 100} max={definition.max! / 100} disabled={locked} onChange={next => set(definition.key, next)} />
          : definition.kind === "text" ? <Textarea name={definition.key} rows={2} maxLength={300} value={String(value)} disabled={locked} onChange={event => set(definition.key, event.target.value)} />
          : <Input name={definition.key} className="fxp-figure" type="number" inputMode={definition.kind === "percent" ? "decimal" : "numeric"} min={definition.min} max={definition.max} step={definition.kind === "percent" ? "0.01" : "1"}
            value={String(value)} disabled={locked} onChange={event => set(definition.key, event.target.value)} />}
      </FormField>
    );
  };

  const body = (
    <div className="settings-payment">
      <div className="settings-bank-fields">{R3_DEFINITIONS.map(field)}</div>
      {!approver && <p className="muted">Only the funds approver can change the short payment tolerance.</p>}
      <ActionStack notice={message ? <Alert tone={message.tone}>{message.text}</Alert> : undefined}>
        <Button variant="primary" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save program rules"}</Button>
      </ActionStack>
    </div>
  );
  const description = "Short payment tolerance, check-ins, opportunity replies, link life and the email footer.";
  if (sectionValue) return <SectionCard id="settings-program-rules" value={sectionValue} title="Program rules" description={description}>{body}</SectionCard>;
  return <Card><h2>Program rules</h2><p className="muted">{description}</p>{body}</Card>;
}
