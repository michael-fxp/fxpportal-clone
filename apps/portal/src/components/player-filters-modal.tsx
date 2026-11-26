"use client";
import { useEffect, useState } from "react";
import { Button, Checkbox, Modal, ModalFooter, RangeSlider, SegmentedControl, SelectionDropdown, Switch, TagInput } from "@fxp/design-system";
import type { ReactNode } from "react";
import { AGE_BOUNDS, draftFromFilters, filtersFromDraft, POSITIONS } from "@/lib/players";
import type { AdvancedFilters, FilterDraft } from "@/lib/players";

type Facets = { countries: string[]; partners: string[]; preferred: string[] };
type Group = keyof FilterDraft["on"];

/** One filter group: a checkbox that switches it on, and its control. */
function Section({ group, title, draft, onToggle, hint, children }: { group: Group; title: string; draft: FilterDraft; onToggle: (group: Group, on: boolean) => void; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="pf-group">
      <legend className="sr-only">{title}</legend>
      <Checkbox compact label={title} checked={draft.on[group]} onChange={event => onToggle(group, event.target.checked)} />
      {hint && <p className="pf-hint">{hint}</p>}
      <div className="pf-control" aria-disabled={!draft.on[group] || undefined}>{children}</div>
    </fieldset>
  );
}

/** Advanced filters for the Players table. Apply sends only the groups that are switched on. */
export function PlayerFiltersModal({ applied, onApply, onClose }: { applied: AdvancedFilters; onApply: (filters: AdvancedFilters) => void; onClose: () => void }) {
  const [draft, setDraft] = useState<FilterDraft>(() => draftFromFilters(applied));
  const [facets, setFacets] = useState<Facets>({ countries: [], partners: [], preferred: [] });
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/players/facets", { signal: controller.signal }).then(response => (response.ok ? response.json() as Promise<Facets> : null)).then(data => { if (data) setFacets(data); }).catch(() => {});
    return () => controller.abort();
  }, []);
  const set = <K extends keyof FilterDraft>(key: K, value: FilterDraft[K]) => setDraft(current => ({ ...current, [key]: value }));
  const toggle = (group: Group, on: boolean) => setDraft(current => ({ ...current, on: { ...current.on, [group]: on } }));
  const props = { draft, onToggle: toggle };
  const off = (group: Group) => !draft.on[group];
  const [low, high] = draft.age;
  const setAge = (next: [number, number]) => setDraft(current => ({ ...current, age: next, on: { ...current.on, age: true } }));
  const clamp = (value: number) => Math.min(AGE_BOUNDS.max, Math.max(AGE_BOUNDS.min, Math.round(value) || AGE_BOUNDS.min));

  return (
    <Modal open size="xl" title="Advanced filters" description="Switch a filter on to use it. Lists match any entry." onClose={onClose}>
      <form onSubmit={event => { event.preventDefault(); onApply(filtersFromDraft(draft)); }}>
        <div className="pf-grid">
          <div className="pf-col">
            <Section group="countries" title="Passport country" {...props}><TagInput label="Passport countries" values={draft.countries} suggestions={facets.countries} placeholder="Search or add passport countries…" disabled={off("countries")} onChange={value => set("countries", value)} /></Section>
            {/* Issue #140: the partners in D1, picked from the list (a comma in a name never splits it). A partner already applied stays offered. */}
            <Section group="partners" title="Partners" {...props}><SelectionDropdown label="Partners" multiple searchable maxSelections={30} options={[...new Set([...facets.partners, ...draft.partners])]} value={draft.partners} placeholder="Select partners" help="Players with any of these partners." disabled={off("partners")} onChange={value => set("partners", value as string[])} /></Section>
            <Section group="preferred" title="Preferred countries" {...props}><TagInput label="Preferred countries" values={draft.preferred} suggestions={facets.preferred} placeholder="Search or add preferred countries…" disabled={off("preferred")} onChange={value => set("preferred", value)} /></Section>
            <Section group="tm" title="Transfermarkt (TM) profile" hint={draft.tm ? "Has a Transfermarkt link" : "Has no Transfermarkt link"} {...props}><Switch label="Has a Transfermarkt link" checked={draft.tm} disabled={off("tm")} onChange={value => set("tm", value)} /></Section>
            <Section group="status" title="Passport status" {...props}><SegmentedControl label="Passport status" disabled={off("status")} value={draft.status} onChange={value => set("status", value)} options={[{ value: "EU", label: "EU Passport" }, { value: "Non-EU", label: "Non-EU Passport" }]} /></Section>
          </div>
          <div className="pf-col">
            <Section group="age" title="Age" {...props}>
              <div className="pf-age">
                <input type="number" aria-label="Minimum age" min={AGE_BOUNDS.min} max={AGE_BOUNDS.max} value={low} disabled={off("age")} onChange={event => setAge([clamp(Number(event.target.value)), Math.max(high, clamp(Number(event.target.value)))])} />
                <strong>{low} – {high}</strong>
                <input type="number" aria-label="Maximum age" min={AGE_BOUNDS.min} max={AGE_BOUNDS.max} value={high} disabled={off("age")} onChange={event => setAge([Math.min(low, clamp(Number(event.target.value))), clamp(Number(event.target.value))])} />
              </div>
              <RangeSlider min={AGE_BOUNDS.min} max={AGE_BOUNDS.max} value={draft.age} disabled={off("age")} onChange={setAge} labels={["Minimum age", "Maximum age"]} />
            </Section>
            <Section group="window" title="Window" hint="Coming soon: window is not stored in the CRM yet." {...props}><SegmentedControl label="Window" disabled value="" onChange={() => {}} options={[{ value: "single", label: "Single" }, { value: "double", label: "Double" }]} /></Section>
            <Section group="positions" title="Positions" {...props}><TagInput label="Positions" values={draft.positions} suggestions={POSITIONS} placeholder="Search or add positions…" disabled={off("positions")} onChange={value => set("positions", value)} /></Section>
            <Section group="club" title="Club" {...props}><SegmentedControl label="Club" disabled={off("club")} value={draft.club} onChange={value => set("club", value)} options={[{ value: "signed", label: "Signed" }, { value: "free_agent", label: "Free agent" }]} /></Section>
          </div>
        </div>
        <ModalFooter className="modal__footer--split">
          <Button type="button" variant="secondary" onClick={() => setDraft(draftFromFilters({}))}>Clear all</Button>
          <span className="modal__spacer" />
          <Button type="submit">Apply filters</Button>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
