"use client";
import { useMemo, useState } from "react";
import { Alert, Button, ChangeLedger, CountryPicker, DatePicker, Dropdown, FormField, Input, Modal, ModalFooter, PositionPicker, Tabs, TextareaField } from "@fxp/design-system";
import type { LedgerItem } from "@fxp/design-system";
import { EDIT_TABS, EDIT_LONG_MAX, LIST_KINDS, PICKED_KINDS, editPositionsProblem, editProblem, normalizeEdit } from "@/lib/player-edit";
import { LEVEL_OPTIONS, levelTier } from "@/lib/registration";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITION_PICKER_OPTIONS, normalizePassports, normalizePositions, passportsText, positionChoices } from "@/lib/field-lists";
import type { EditField, EditForm, EditTab } from "@/lib/player-edit";
import type { GuardianDetails } from "@/lib/guardian";
import { failureMessage } from "@/lib/http";

const todayIso = () => new Date().toISOString().slice(0, 10);
const INPUT_TYPE: Partial<Record<EditField["kind"], string>> = { link: "url", email: "email", phone: "tel" };

/**
 * The Edit player modal (Player Detail, admin): every detail the page shows that lives on the player's GHL contact, in four tabs, with the pending changes listed beside
 * the form before and after. Only changed values are sent; the server checks them again. Tabs with changes or errors say so in their label. Closing with unsaved changes
 * asks first. The error of a failed save shows under the Save button. Mount it only while open, so it starts from the saved values.
 */
export function PlayerEditModal({ playerName, contactId, form, guardian, onClose, onSaved, initialTab = "profile" }: {
  playerName: string; contactId: string; form: EditForm; guardian: GuardianDetails | null; onClose: () => void; onSaved: (fields: string[]) => void; initialTab?: EditTab;
}) {
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(form.fields.map(field => [field.key, field.value])));
  const [tab, setTab] = useState<EditTab>(initialTab), [busy, setBusy] = useState(false), [error, setError] = useState(""), [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [submitted, setSubmitted] = useState(false), [leaving, setLeaving] = useState(false);
  const dirty = useMemo(() => form.fields.filter(field => normalizeEdit(field.kind, values[field.key] ?? "") !== normalizeEdit(field.kind, field.value)), [form.fields, values]);
  // Issue #277: an untouched list field (positions, passports, issue #635: the tier) may hold older free text; it only needs a fix once it is changed.
  const problems = useMemo(() => {
    const found: Record<string, string> = Object.fromEntries(form.fields.map(field => [field.key, PICKED_KINDS.has(field.kind) && !dirty.includes(field) ? "" : editProblem(field, normalizeEdit(field.kind, values[field.key] ?? ""))]).filter(([, problem]) => problem));
    // Issue #360: the positions as one set; a saved set that breaks a rule blocks the save until it is fixed, as the server does.
    const positions = editPositionsProblem(form.fields, key => values[key] ?? "");
    if (positions) found[positions.key] ??= positions.problem;
    return found;
  }, [form.fields, values, dirty]);
  const shownError = (field: EditField) => serverErrors[field.key] || ((touched[field.key] || submitted) ? problems[field.key] ?? "" : "");
  const tabs = EDIT_TABS.filter(entry => form.fields.some(field => field.tab === entry.value) || (entry.value === "contact" && guardian)).map(entry => {
    const changed = dirty.filter(field => field.tab === entry.value).length, broken = form.fields.some(field => field.tab === entry.value && shownError(field));
    return { value: entry.value, label: `${entry.label}${broken ? " (needs a fix)" : changed ? ` (${changed})` : ""}` };
  });
  const ledger: LedgerItem[] = dirty.map(field => ({ key: field.key, label: field.label, group: EDIT_TABS.find(entry => entry.value === field.tab)?.label, before: field.value, after: normalizeEdit(field.kind, values[field.key] ?? "") }));

  function change(key: string, value: string) { setValues(current => ({ ...current, [key]: value })); setServerErrors(current => { const rest = { ...current }; delete rest[key]; return rest; }); setLeaving(false); }
  function close() { if (busy) return; if (dirty.length && !leaving) { setLeaving(true); return; } onClose(); }
  async function save() {
    setSubmitted(true); setError("");
    const broken = form.fields.find(field => problems[field.key]);
    if (broken) { setTab(broken.tab); setError("Some details need a fix before they can be saved."); return; }
    if (!dirty.length) { setError("Nothing has changed."); return; }
    setBusy(true);
    try {
      const response = await fetch(`/api/players/${encodeURIComponent(contactId)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ changes: Object.fromEntries(dirty.map(field => [field.key, values[field.key] ?? ""])) }) });
      if (!response.ok) {
        const body = await response.clone().json().catch(() => ({})) as { errors?: Record<string, string> };
        if (body.errors && Object.keys(body.errors).length) { setServerErrors(body.errors); const first = form.fields.find(field => body.errors?.[field.key]); if (first) setTab(first.tab); }
        throw new Error(await failureMessage(response, "The player could not be saved. Try again."));
      }
      onSaved(((await response.json()) as { fields: string[] }).fields);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "The player could not be saved. Try again."); }
    finally { setBusy(false); }
  }

  const fields = form.fields.filter(field => field.tab === tab);
  return (
    <Modal open onClose={close} size="2xl" title="Edit player" eyebrow={<span>{playerName}</span>}
      description="Changes are saved to the player's GHL contact and shown here straight away."
      aside={<ChangeLedger items={ledger} onUndo={busy ? undefined : key => change(key, form.fields.find(field => field.key === key)?.value ?? "")} />} asideLabel="Changes to save">
      <form className="player-edit" noValidate onSubmit={event => { event.preventDefault(); if (!busy) void save(); }}>
        <Tabs variant="underline" tabs={tabs} active={tab} onChange={value => setTab(value as EditTab)} id="player-edit-tabs" panelId="player-edit-panel" label="Player detail sections" />
        <div id="player-edit-panel" role="tabpanel" aria-labelledby={`player-edit-tabs-tab-${tab}`} className="player-edit__panel">
          <EditFieldsPanel fields={fields} values={values} errorOf={shownError} dirtyKeys={new Set(dirty.map(field => field.key))} busy={busy} guardian={tab === "contact" ? guardian : undefined}
            onChange={change} onBlur={key => setTouched(current => ({ ...current, [key]: true }))} />
        </div>
        <ModalFooter className="modal__footer--split player-edit__footer">
          {leaving && <p className="player-edit__leaving" role="status">You have {dirty.length} unsaved {dirty.length === 1 ? "change" : "changes"}.</p>}
          <span className="modal__spacer" />
          {leaving
            ? <><Button type="button" variant="secondary" onClick={() => setLeaving(false)}>Keep editing</Button><Button type="button" variant="destructive" onClick={onClose}>Discard changes</Button></>
            : <><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" icon="check" loading={busy}>Save changes</Button></>}
        </ModalFooter>
        {error && <div className="player-edit__error"><Alert tone="error">{error}</Alert></div>}
      </form>
    </Modal>
  );
}

/**
 * One tab of the Edit player form: its fields under their group headings, a dot on each changed label, and on the Contact tab the guardian, read only.
 * `guardian` undefined leaves the guardian part out; null says none is saved.
 */
export function EditFieldsPanel({ fields, values, errorOf, dirtyKeys, busy, guardian, onChange, onBlur }: {
  fields: readonly EditField[]; values: Record<string, string>; errorOf: (field: EditField) => string; dirtyKeys: ReadonlySet<string>; busy: boolean;
  guardian?: GuardianDetails | null; onChange: (key: string, value: string) => void; onBlur: (key: string) => void;
}) {
  const groups = [...new Set(fields.map(field => field.group))];
  return (
    <>
      {groups.map(group => (
        <fieldset key={group} className="ds-edit-group">
          <legend>{group}</legend>
          <div className="ds-edit-group__fields">
            {fields.filter(field => field.group === group).map(field => LIST_KINDS.has(field.kind) ? <ListField key={field.key} field={field} fields={fields} values={values} error={errorOf(field)} dirty={dirtyKeys.has(field.key)} busy={busy} onChange={onChange} /> : (
              <FormField key={field.key} label={field.label} required={field.required} help={field.help ?? (field.kind === "list" ? "Separate entries with commas." : undefined)} error={errorOf(field)}
                wide={field.kind === "textarea" || field.kind === "list" || field.kind === "link"} className={dirtyKeys.has(field.key) ? "is-dirty" : undefined}>
                {/* Issue #365: a date shows DD/MM/YYYY in every locale (the design-system date picker); the value stays YYYY-MM-DD. */}
                {/* Issue #635: the 6 tiers and no empty option; a value that is not a tier shows nothing picked and stays as it is until a tier is picked. */}
                {field.kind === "tier"
                  ? <Dropdown name={field.key} options={LEVEL_OPTIONS} value={levelTier(values[field.key]) ?? ""} disabled={busy} placeholder="Choose a level" onChange={value => { onChange(field.key, value); onBlur(field.key); }} />
                  : field.kind === "date"
                  ? <DatePicker name={field.key} value={values[field.key] ?? ""} disabled={busy} yearMenus={field.key === "std.dateOfBirth"} max={field.key === "std.dateOfBirth" ? todayIso() : undefined} placeholder="Pick a date" onChange={value => { onChange(field.key, value); onBlur(field.key); }} />
                  : field.kind === "textarea"
                  ? <TextareaField name={field.key} rows={4} maxLength={EDIT_LONG_MAX} value={values[field.key] ?? ""} disabled={busy} onChange={event => onChange(field.key, event.target.value)} onBlur={() => onBlur(field.key)} />
                  : <Input name={field.key} type={INPUT_TYPE[field.kind] ?? "text"} autoComplete="off" value={values[field.key] ?? ""} disabled={busy} onChange={event => onChange(field.key, event.target.value)} onBlur={() => onBlur(field.key)} />}
              </FormField>
            ))}
          </div>
        </fieldset>
      ))}
      {guardian !== undefined && (
        <fieldset className="ds-edit-group">
          <legend>Guardian</legend>
          <p className="muted player-edit__note">{guardian ? `${guardian.name} (${guardian.relationship}), ${guardian.email}, ${guardian.phone}. ` : "No guardian saved. "}The player manages their guardian in their own Settings, so it is not edited here.</p>
        </fieldset>
      )}
    </>
  );
}

/**
 * Issue #277: a positions or passports field of Edit player, picked from the fixed list. Answers that do not map stay listed as unrecognised until a pick replaces them.
 * Issue #360: the positions fields are one set (Primary Position first): options the rules block are greyed out with the reason, the chips say Primary or Secondary, and the
 * first positions field says why a set that breaks a rule cannot be saved.
 */
function ListField({ field, fields, values, error, dirty, busy, onChange }: {
  field: EditField; fields: readonly EditField[]; values: Record<string, string>; error: string; dirty: boolean; busy: boolean; onChange: (key: string, value: string) => void;
}) {
  const value = values[field.key] ?? "";
  if (field.kind === "positions") {
    const read = normalizePositions(value);
    const own = fields.filter(other => other.kind === "positions"), before = own.slice(0, own.indexOf(field)).flatMap(other => normalizePositions(values[other.key] ?? "").codes);
    const all = [...new Set([...before, ...own.slice(own.indexOf(field)).flatMap(other => normalizePositions(values[other.key] ?? "").codes)])], choices = positionChoices(all);
    const tags = read.codes.map(code => choices.roles[all.indexOf(code)] ?? "Secondary"), first = own[0] === field;
    return <PositionPicker id={`edit-${field.key}`} label={field.label} options={POSITION_PICKER_OPTIONS} max={MAX_POSITIONS} value={read.codes} unrecognised={read.unknown}
      disabledReasons={choices.reasons} chipTags={tags} selectionCount={choices.slots} warning={first && !error ? choices.problem : ""} warningTitle="Fix these positions"
      help={field.help} error={error} disabled={busy} className={dirty ? "is-dirty" : undefined} onChange={codes => onChange(field.key, codes.join(", "))} />;
  }
  const read = normalizePassports(value);
  return <CountryPicker id={`edit-${field.key}`} label={field.label} options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={read.codes} unrecognised={read.unknown}
    help={field.help} error={error} disabled={busy} className={dirty ? "is-dirty" : undefined} onChange={codes => onChange(field.key, passportsText(codes))} />;
}
