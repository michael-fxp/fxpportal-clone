"use client";
import { useId, useState, type ReactNode } from "react";
import { Switch } from "./controls";
import { tabTarget } from "./navigation";

export type FieldSheetRow = { label: string; value?: ReactNode };
/** `wide` spans the full sheet width and stacks each label over its answer (long free-text answers). */
export type FieldSheetGroup = { title: string; rows: FieldSheetRow[]; wide?: boolean };
export type FieldSheetCollection = { key: string; title: string; description?: string; groups: FieldSheetGroup[] };

const isEmpty = (value: ReactNode) => value === undefined || value === null || value === false || (typeof value === "string" && value.trim() === "");
const recorded = (rows: readonly FieldSheetRow[]) => rows.filter(row => !isEmpty(row.value)).length;

/**
 * A long record read as a sheet (plan 0086, the player intake): a switcher between collections that shows how much of each is filled in,
 * shared rows (contact details) shown once above, and the chosen collection's groups packed into columns. Empty values show `emptyText`
 * and can be hidden with the "Show empty fields" switch; a group with nothing left to show is dropped.
 */
export function FieldSheet({ collections, shared, emptyText = "Not recorded", label = "Collections" }: {
  collections: readonly FieldSheetCollection[]; shared?: readonly FieldSheetRow[]; emptyText?: string; label?: string;
}) {
  const id = useId();
  const [active, setActive] = useState(collections[0]?.key ?? "");
  const [showEmpty, setShowEmpty] = useState(true);
  const index = Math.max(0, collections.findIndex(collection => collection.key === active));
  const current = collections[index];
  if (!current) return null;
  const panelId = `${id}-panel`;
  const value = (row: FieldSheetRow) => isEmpty(row.value) ? <dd className="is-empty">{emptyText}</dd> : <dd>{row.value}</dd>;
  const groups = current.groups.map(group => ({ ...group, rows: showEmpty ? group.rows : group.rows.filter(row => !isEmpty(row.value)) })).filter(group => group.rows.length);

  return (
    <div className="ds-field-sheet">
      {collections.length > 1 && (
        <div className="ds-field-sheet__switcher" role="tablist" aria-label={label}>
          {collections.map((collection, position) => {
            const rows = collection.groups.flatMap(group => group.rows), done = recorded(rows), selected = position === index;
            return (
              <button key={collection.key} type="button" role="tab" id={`${id}-tab-${collection.key}`} aria-selected={selected} aria-controls={panelId} tabIndex={selected ? 0 : -1}
                className="ds-field-sheet__collection" onClick={() => setActive(collection.key)}
                onKeyDown={event => {
                  const next = tabTarget(index, event.key, collections.length);
                  if (next === index) return;
                  event.preventDefault();
                  setActive(collections[next].key);
                  (event.currentTarget.parentElement?.children[next] as HTMLElement | undefined)?.focus();
                }}>
                <span className="ds-field-sheet__collection-title">{collection.title}</span>
                <span className="ds-field-sheet__count"><b>{done}</b> of {rows.length} recorded</span>
                <span className="ds-field-sheet__meter" aria-hidden="true"><span style={{ width: rows.length ? `${(done / rows.length) * 100}%` : "0%" }} /></span>
              </button>
            );
          })}
        </div>
      )}

      {shared && shared.length > 0 && (
        <dl className="ds-field-sheet__shared">
          {shared.map(row => <div key={row.label}><dt>{row.label}</dt>{value(row)}</div>)}
        </dl>
      )}

      <div className="ds-field-sheet__panel" id={panelId} role={collections.length > 1 ? "tabpanel" : undefined} aria-labelledby={collections.length > 1 ? `${id}-tab-${current.key}` : undefined}>
        <div className="ds-field-sheet__head">
          <div>
            <h3>{current.title}</h3>
            {current.description && <p>{current.description}</p>}
          </div>
          <label className="ds-field-sheet__toggle"><Switch checked={showEmpty} onChange={setShowEmpty} label="Show empty fields" /><span aria-hidden="true">Show empty fields</span></label>
        </div>
        {groups.length ? (
          <div className="ds-field-sheet__groups">
            {groups.map(group => {
              const all = current.groups.find(item => item.title === group.title)?.rows ?? group.rows;
              return (
                <section key={group.title} className={group.wide ? "ds-field-group ds-field-group--wide" : "ds-field-group"} aria-label={group.title}>
                  <header><h4>{group.title}</h4><span>{recorded(all)}/{all.length}</span></header>
                  <dl>{group.rows.map((row, position) => <div key={position} className={isEmpty(row.value) ? "ds-field-row is-empty" : "ds-field-row"}><dt>{row.label}</dt>{value(row)}</div>)}</dl>
                </section>
              );
            })}
          </div>
        ) : <p className="ds-field-sheet__none">Nothing recorded in {current.title} yet.</p>}
      </div>
    </div>
  );
}
