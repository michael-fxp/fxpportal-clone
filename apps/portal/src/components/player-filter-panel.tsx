"use client";
import { useEffect, useId, useState } from "react";
import type { Ref } from "react";
import { Button, Card, Checkbox, ChipToggleGroup, Dropdown, Field, Icon, SearchField, SegmentedControl, SelectionDropdown, TagInput } from "@fxp/design-system";
import { BODY_MEASURES } from "@/lib/body-measures";
import type { BodyMeasure } from "@/lib/body-measures";
import { POSITIONS } from "@/lib/players";
import { NO_LEVEL, levelOptions } from "@/lib/levels";
import type { LevelFilter } from "@/lib/levels";
import { activeFilterCount, AGE_BANDS, ageRange, moreFilterCount, POSITION_NAMES } from "@/lib/player-query";
import type { PlayerQuery, Region } from "@/lib/player-query";
import type { IssuesFilter } from "@/lib/player-issues";
import type { PlayerManager } from "@/lib/players";
import { SEARCH_CAP } from "@/lib/search-term";

type Facets = { countries: string[]; partners: string[]; preferred: string[] };
const levelChoices = (current: LevelFilter) => [{ value: "", label: "Any level" }, ...levelOptions(current), { value: NO_LEVEL, label: "No level" }];
const REGIONS = [{ value: "all", label: "All" }, { value: "EU", label: "EU" }, { value: "Non-EU", label: "Non-EU" }] as const;

/** A whole number from 1 to 999 typed in a range box, else null (blank or not a number: no limit). */
const limitOf = (text: string) => (/^\d{1,3}$/.test(text.trim()) && Number(text) > 0 ? Number(text) : null);

/**
 * Issue #622: the Min and Max boxes of one measure. The URL is the source of truth, so Back, Clear and a saved view put their values in the boxes; typing waits for Enter or blur.
 * A Min above the Max is swapped, as the URL parser does.
 */
function RangeFilter({ measure, min, max, onChange }: { measure: BodyMeasure; min: number | null; max: number | null; onChange: (change: Partial<PlayerQuery>) => void }) {
  const { label, unit } = BODY_MEASURES[measure], id = useId().replaceAll(":", "");
  const [low, setLow] = useState(min === null ? "" : String(min)), [high, setHigh] = useState(max === null ? "" : String(max));
  useEffect(() => { setLow(min === null ? "" : String(min)); setHigh(max === null ? "" : String(max)); }, [min, max]);
  function apply() {
    let a = limitOf(low), b = limitOf(high);
    if (a !== null && b !== null && a > b) [a, b] = [b, a];
    setLow(a === null ? "" : String(a)); setHigh(b === null ? "" : String(b));
    if (a !== min || b !== max) onChange(measure === "height" ? { heightMin: a, heightMax: b } : { weightMin: a, weightMax: b });
  }
  const box = (side: "Minimum" | "Maximum", value: string, set: (text: string) => void) => (
    <Field variant="plain" label={`${side} ${label.toLowerCase()} in ${unit}`} type="text" inputMode="numeric" autoComplete="off" maxLength={3} placeholder={side === "Minimum" ? "Min" : "Max"}
      value={value} onChange={event => set(event.target.value.replace(/\D/g, ""))} onBlur={apply} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); apply(); } }} />
  );
  return (
    <div className="players-filters__field"><span className="players-filters__label" id={`${id}-range`}>{label} ({unit})</span>
      <div className="players-filters__range" role="group" aria-labelledby={`${id}-range`}>{box("Minimum", low, setLow)}<span aria-hidden="true">to</span>{box("Maximum", high, setHigh)}</div>
    </div>
  );
}

/**
 * The inline filter panel of the Players page (issue #153, plan 0115 PR A; it replaces the Advanced filters modal). First row: a search bound to the same `q` as the
 * header search, EU or Non-EU, Age, More filters and Clear. Second row: the position chips. More filters opens, in the panel, the groups that had no room in the first
 * row: passport and preferred countries, partners, Transfermarkt link and club. Every change goes straight to the URL through `onChange`.
 * PR B adds Level to the first row and "Include secondary" after the position chips (positions match the main position only without it). `folded` hides the panel at
 * 700px and under, where the page's Filters button opens it.
 * Issue #622: More filters adds Height (cm) and Weight (kg), each a Min and a Max (metric only). A box applies on Enter or when it loses focus, so a number of three digits is one URL change.
 * Issue #356: More filters adds Issues (any issue, critical) and Manager (None, Me, then each active admin or staff account; `managers` from the page). Issue #532 adds VSL only.
 */
export function PlayerFilterPanel({ id: panelId, folded = false, managers = null, query, search, searchRef, onSearch, onChange, onClear }: {
  id?: string; folded?: boolean; managers?: readonly PlayerManager[] | null; query: PlayerQuery; search: string; searchRef?: Ref<HTMLInputElement>; onSearch: (value: string) => void;
  onChange: (change: Partial<PlayerQuery>) => void; onClear: () => void;
}) {
  const more = moreFilterCount(query), [open, setOpen] = useState(more > 0), id = useId().replaceAll(":", "");
  const [facets, setFacets] = useState<Facets>({ countries: [], partners: [], preferred: [] });
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    // Suggestions only; without them the inputs still take typed values.
    fetch("/api/players/facets", { signal: controller.signal }).then(response => (response.ok ? response.json() as Promise<Facets> : null)).then(data => { if (data) setFacets(data); }).catch(() => {});
    return () => controller.abort();
  }, [open]);
  const custom = query.age && !AGE_BANDS.some(band => band.value === query.age) ? ageRange(query.age) : null;
  const ages = [{ value: "", label: "Any age" }, ...AGE_BANDS.map(band => ({ value: band.value, label: band.label })), ...(custom ? [{ value: query.age, label: `Custom (${custom.min} to ${custom.max})` }] : [])];
  const count = activeFilterCount(query);
  // A manager filter for an account no longer in the list still shows (by ID) so it can be cleared.
  const known = !query.manager || ["none", "me"].includes(query.manager) || managers?.some(manager => manager.id === query.manager);
  const managerChoices = [{ value: "", label: "Any manager" }, { value: "none", label: "None" }, { value: "me", label: "Me" },
    ...(managers ?? []).map(manager => ({ value: manager.id, label: manager.name })), ...(known ? [] : [{ value: query.manager, label: query.manager }])];

  return (
    <div className={`players-filters-wrap${folded ? " players-filters-wrap--folded" : ""}`} id={panelId}>
    <Card className="players-filters">
      <div className="players-filters__row">
        <SearchField className="players-filters__search" variant="outline" label="Search players" placeholder="Name, email, club, country" maxLength={SEARCH_CAP} value={search} onChange={onSearch} shortcut={null} hint="/" inputRef={searchRef} />
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Passport</span>
          <SegmentedControl label="Passport region" clearable={false} options={REGIONS} value={query.region || "all"} onChange={value => onChange({ region: (value === "all" ? "" : value) as Region })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" id={`${id}-level`}>Level</span>
          <Dropdown aria-labelledby={`${id}-level`} size="sm" options={levelChoices(query.level)} value={query.level} onChange={value => onChange({ level: value as LevelFilter })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" id={`${id}-age`}>Age</span>
          <Dropdown aria-labelledby={`${id}-age`} size="sm" options={ages} value={query.age} onChange={value => onChange({ age: value })} />
        </div>
        <div className="players-filters__buttons">
          <Button type="button" variant="secondary" size="small" icon="filter" aria-expanded={open} aria-controls={`${id}-more`} onClick={() => setOpen(value => !value)}>
            More filters{more > 0 && <span className="players-filters__count" aria-label={`, ${more} in use`}>{more}</span>}
          </Button>
          <Button type="button" variant="clear" size="small" disabled={!count} onClick={onClear}>Clear</Button>
        </div>
      </div>
      <div className="players-filters__row players-filters__row--chips">
        <span className="players-filters__label" aria-hidden="true">Positions</span>
        <ChipToggleGroup label="Positions" options={POSITIONS.map(code => ({ value: code, label: code, title: POSITION_NAMES[code] }))} value={query.pos} onChange={pos => onChange({ pos })} />
        <Checkbox compact wrapperClassName="players-filters__secondary" label="Include secondary" disabled={!query.pos.length}
          checked={query.secondary && query.pos.length > 0} onChange={event => onChange({ secondary: event.currentTarget.checked })} />
      </div>
      <div className="players-filters__more" id={`${id}-more`} hidden={!open}>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Passport countries</span>
          <TagInput label="Passport countries" values={query.countries} suggestions={facets.countries} placeholder="Search or add passport countries…" onChange={countries => onChange({ countries })} />
        </div>
        {/* Issue #140: the partners in D1, picked from the list (a comma in a name never splits it). A partner already applied stays offered. */}
        <SelectionDropdown label="Partners" multiple searchable maxSelections={30} options={[...new Set([...facets.partners, ...query.partners])]} value={query.partners} placeholder="Select partners" help={null} onChange={value => onChange({ partners: value as string[] })} />
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Preferred countries</span>
          <TagInput label="Preferred countries" values={query.preferred} suggestions={facets.preferred} placeholder="Search or add preferred countries…" onChange={preferred => onChange({ preferred })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Transfermarkt link</span>
          <SegmentedControl label="Transfermarkt link" options={[{ value: "1", label: "Has a link" }, { value: "0", label: "No link" }]} value={query.tm} onChange={tm => onChange({ tm })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Club</span>
          <SegmentedControl label="Club" options={[{ value: "signed", label: "Signed" }, { value: "free_agent", label: "Free agent" }]} value={query.club} onChange={club => onChange({ club })} />
        </div>
        <RangeFilter measure="height" min={query.heightMin} max={query.heightMax} onChange={onChange} />
        <RangeFilter measure="weight" min={query.weightMin} max={query.weightMax} onChange={onChange} />
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Issues</span>
          <SegmentedControl label="Issues" options={[{ value: "any", label: "Any issue" }, { value: "critical", label: "Critical" }]} value={query.issues} onChange={issues => onChange({ issues: issues as IssuesFilter })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">VSL only</span>
          <SegmentedControl label="VSL only" options={[{ value: "1", label: "VSL only" }]} value={query.vsl} onChange={vsl => onChange({ vsl: vsl === "1" ? "1" : "" })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" id={`${id}-manager`}>Manager</span>
          <Dropdown aria-labelledby={`${id}-manager`} size="sm" options={managerChoices} value={query.manager} onChange={manager => onChange({ manager })} />
        </div>
        <p className="players-filters__hint"><Icon name="info" size={14} />Saved registrations have no passport, positions, age, height, weight, club or Transfermarkt link yet, so these filters leave them out.</p>
      </div>
    </Card>
    </div>
  );
}
