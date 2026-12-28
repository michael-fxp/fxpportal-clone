"use client";
import { useMemo, useState } from "react";
import { Alert, Button, ChangeLedger, CountryPicker, DatePicker, FormField, Input, Modal, ModalFooter, PositionPicker, Tabs, TextareaField } from "@fxp/design-system";
import type { LedgerItem } from "@fxp/design-system";
import { EDIT_TABS, EDIT_LONG_MAX, GUARDIAN_TAB, LEVEL_RANGE_EDIT_KEY, LIST_KINDS, PARTNERS_EDIT_KEY, PICKED_KINDS, editPositionsProblem, editProblem, normalizeEdit, rangeEnds } from "@/lib/player-edit";
import { toList } from "@/lib/players";
import { PartnersField } from "./player-partners-field";
import { LevelRangeFields, rangePickProblem } from "./player-level-picker";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITION_PICKER_OPTIONS, normalizePassports, normalizePositions, passportsText, positionChoices } from "@/lib/field-lists";
import type { EditField, EditForm, EditTab } from "@/lib/player-edit";
import type { GuardianDetails } from "@/lib/guardian";
import { EditSaveError, sendEdit } from "@/lib/player-edit-save";

const todayIso = () => new Date().toISOString().slice(0, 10);
const INPUT_TYPE: Partial<Record<EditField["kind"], string>> = { link: "url", email: "email", phone: "tel" };

/**
 * The Edit player modal (Player Detail and the Players table, admin): every editable detail of the player, in the page's own tabs (issue #659), with the pending changes listed
 * beside the form before and after. Only changed values are sent; the server checks them again. Tabs with changes or errors say so in their label. Closing with unsaved
 * changes asks first. The error of a failed save shows under the Save button. Mount it only while open, so it starts from the saved values.
 * Issue #659: a save is up to two writes, GHL first: the contact details (PATCH /api/players/<id>, then its D1 copy) and then the partners (PUT /api/players/<id>/partners, D1 only).
 * A save that fails halfway keeps what was saved: those fields are the new saved values, only the rest is still a change.
 */
export function PlayerEditModal({ playerName, contactId, form, guardian, onClose, onSaved, onPartlySaved, initialTab = EDIT_TABS[0].value }: {
  playerName: string; contactId: string; form: EditForm; guardian: GuardianDetails | null; onClose: () => void; onSaved: (fields: string[]) => void;
  /** Part of a save landed before a later write failed: the parent reloads what it shows, while the modal stays open for the rest. */
  onPartlySaved?: () => void; initialTab?: EditTab;
}) {
  const [fields, setFields] = useState(form.fields), [names, setNames] = useState<Record<string, string>>(() => fields.find(field => field.key === PARTNERS_EDIT_KEY)?.names ?? {});
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map(field => [field.key, field.value])));
  const [tab, setTab] = useState<EditTab>(initialTab), [busy, setBusy] = useState(false), [error, setError] = useState(""), [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [touched, setTouched] = useState<Record<string, boolean>>({}), [submitted, setSubmitted] = useState(false), [leaving, setLeaving] = useState(false);
  const dirty = useMemo(() => fields.filter(field => normalizeEdit(field.kind, values[field.key] ?? "") !== normalizeEdit(field.kind, field.value)), [fields, values]);
  // Issue #277: an untouched list field (positions, passports, issue #635: the tier) may hold older free text; it only needs a fix once it is changed.
  const problems = useMemo(() => {
    const found: Record<string, string> = Object.fromEntries(fields.map(field => [field.key, PICKED_KINDS.has(field.kind) && !dirty.includes(field) ? "" : editProblem(field, normalizeEdit(field.kind, values[field.key] ?? ""))]).filter(([, problem]) => problem));
    // Issue #360: the positions as one set; a saved set that breaks a rule blocks the save until it is fixed, as the server does.
    const positions = editPositionsProblem(fields, key => values[key] ?? "");
    if (positions) found[positions.key] ??= positions.problem;
    return found;
  }, [fields, values, dirty]);
  // Issue #844 AC 2: Save cannot be pressed while the level's From is above its To.
  const levelOrderBroken = fields.some(field => field.kind === "levelRange" && !!rangePickProblem(values[field.key] ?? ""));
  const shownError = (field: EditField) => serverErrors[field.key] || ((touched[field.key] || submitted) ? problems[field.key] ?? "" : "");
  const tabs = EDIT_TABS.filter(entry => fields.some(field => field.tab === entry.value) || (entry.value === GUARDIAN_TAB && guardian)).map(entry => {
    const changed = dirty.filter(field => field.tab === entry.value).length, broken = fields.some(field => field.tab === entry.value && shownError(field));
    return { value: entry.value, label: `${entry.label}${broken ? " (needs a fix)" : changed ? ` (${changed})` : ""}` };
  });
  // Partners are ids in the value; the list shows their names.
  const shown = (field: EditField, value: string) => (field.kind === "partners" ? toList(value).map(id => names[id] ?? id).sort((a, b) => a.localeCompare(b)).join(", ") : value);
  const ledger: LedgerItem[] = dirty.map(field => ({ key: field.key, label: field.label, group: EDIT_TABS.find(entry => entry.value === field.tab)?.label, before: shown(field, field.value), after: shown(field, normalizeEdit(field.kind, values[field.key] ?? "")) }));

  function change(key: string, value: string) { setValues(current => ({ ...current, [key]: value })); setServerErrors(current => { const rest = { ...current }; delete rest[key]; return rest; }); setLeaving(false); }
  function close() { if (busy) return; if (dirty.length && !leaving) { setLeaving(true); return; } onClose(); }
  async function save() {
    setSubmitted(true); setError("");
    const broken = fields.find(field => problems[field.key]);
    if (broken) { setTab(broken.tab); setError("Some details need a fix before they can be saved."); return; }
    if (!dirty.length) { setError("Nothing has changed."); return; }
    const partners = dirty.find(field => field.key === PARTNERS_EDIT_KEY), level = dirty.find(field => field.key === LEVEL_RANGE_EDIT_KEY), range = level && rangeEnds(values[level.key] ?? "");
    setBusy(true);
    try {
      const { labels } = await sendEdit({ contactId, contact: Object.fromEntries(dirty.filter(field => field.key !== PARTNERS_EDIT_KEY && field.key !== LEVEL_RANGE_EDIT_KEY).map(field => [field.key, values[field.key] ?? ""])),
        ...(level && range?.from && range.to ? { level: { key: level.key, label: level.label, from: range.from, to: range.to } } : {}),
        ...(partners ? { partners: { key: partners.key, label: partners.label, ids: toList(values[partners.key] ?? "") } } : {}) });
      onSaved(labels);
    } catch (failure) {
      if (failure instanceof EditSaveError) {
        // What was saved is now the saved value, so a retry sends only the rest.
        const done = new Set(failure.savedKeys);
        if (done.size) { setFields(current => current.map(field => (done.has(field.key) ? { ...field, value: values[field.key] ?? "" } : field))); onPartlySaved?.(); }
        if (Object.keys(failure.errors).length) { setServerErrors(failure.errors); const first = fields.find(field => failure.errors[field.key]); if (first) setTab(first.tab); }
        setError(failure.message);
      } else setError("The player could not be saved. Try again.");
    } finally { setBusy(false); }
  }

  const tabFields = fields.filter(field => field.tab === tab);
  return (
    <Modal open onClose={close} size="2xl" title="Edit player" eyebrow={<span>{playerName}</span>}
      description="Changes are saved to the player's GHL contact (partners in the portal only) and shown here straight away."
      aside={<ChangeLedger items={ledger} onUndo={busy ? undefined : key => change(key, fields.find(field => field.key === key)?.value ?? "")} />} asideLabel="Changes to save">
      <form className="player-edit" noValidate onSubmit={event => { event.preventDefault(); if (!busy) void save(); }}>
        <Tabs variant="underline" tabs={tabs} active={tab} onChange={value => setTab(value as EditTab)} id="player-edit-tabs" panelId="player-edit-panel" label="Player detail sections" />
        <div id="player-edit-panel" role="tabpanel" aria-labelledby={`player-edit-tabs-tab-${tab}`} className="player-edit__panel">
          <EditFieldsPanel fields={tabFields} values={values} errorOf={shownError} dirtyKeys={new Set(dirty.map(field => field.key))} busy={busy} guardian={tab === GUARDIAN_TAB ? guardian : undefined}
            partners={{ contactId, onNames: found => setNames(current => ({ ...current, ...found })), saved: toList(fields.find(field => field.key === PARTNERS_EDIT_KEY)?.value ?? "") }}
            onChange={change} onBlur={key => setTouched(current => ({ ...current, [key]: true }))} />
        </div>
        <ModalFooter className="modal__footer--split player-edit__footer">
          {leaving && <p className="player-edit__leaving" role="status">You have {dirty.length} unsaved {dirty.length === 1 ? "change" : "changes"}.</p>}
          <span className="modal__spacer" />
          {leaving
            ? <><Button type="button" variant="secondary" onClick={() => setLeaving(false)}>Keep editing</Button><Button type="button" variant="destructive" onClick={onClose}>Discard changes</Button></>
            : <><Button type="button" variant="secondary" disabled={busy} onClick={close}>Cancel</Button><Button type="submit" icon="check" loading={busy} disabled={levelOrderBroken}>Save changes</Button></>}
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
export function EditFieldsPanel({ fields, values, errorOf, dirtyKeys, busy, guardian, partners, onChange, onBlur }: {
  fields: readonly EditField[]; values: Record<string, string>; errorOf: (field: EditField) => string; dirtyKeys: ReadonlySet<string>; busy: boolean;
  guardian?: GuardianDetails | null; /** Issue #659: what the Partners field needs (its tab only); left out where the form has none. */ partners?: { contactId: string; saved: readonly string[]; onNames: (names: Record<string, string>) => void };
  onChange: (key: string, value: string) => void; onBlur: (key: string) => void;
}) {
  const groups = [...new Set(fields.map(field => field.group))];
  return (
    <>
      {groups.map(group => (
        <fieldset key={group} className="ds-edit-group">
          <legend>{group}</legend>
          <div className="ds-edit-group__fields">
            {fields.filter(field => field.group === group).map(field => field.kind === "partners" && partners ? <PartnersField key={field.key} contactId={partners.contactId} value={values[field.key] ?? ""} error={errorOf(field)} busy={busy} current={partners.saved}
              onChange={value => { onChange(field.key, value); onBlur(field.key); }} onNames={partners.onNames} /> : field.kind === "levelRange" ? <LevelRangeFields key={field.key} label={field.label} help={field.help} value={values[field.key] ?? ""}
              error={errorOf(field)} disabled={busy} className={dirtyKeys.has(field.key) ? "is-dirty" : undefined} onChange={value => { onChange(field.key, value); onBlur(field.key); }} /> : LIST_KINDS.has(field.kind) ? <ListField key={field.key} field={field} fields={fields} values={values} error={errorOf(field)} dirty={dirtyKeys.has(field.key)} busy={busy} onChange={onChange} /> : (
              <FormField key={field.key} label={field.label} required={field.required} help={field.help ?? (field.kind === "list" ? "Separate entries with commas." : undefined)} error={errorOf(field)}
                wide={field.kind === "textarea" || field.kind === "list" || field.kind === "link"} className={dirtyKeys.has(field.key) ? "is-dirty" : undefined}>
                {/* Issue #365: a date shows DD/MM/YYYY in every locale (the design-system date picker); the value stays YYYY-MM-DD. */}
                {field.kind === "date"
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
