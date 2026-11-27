"use client";
import { useEffect, useId, useState } from "react";
import { Button, Card, ChipToggleGroup, Dropdown, Icon, SearchField, SegmentedControl, SelectionDropdown, TagInput } from "@fxp/design-system";
import { POSITIONS } from "@/lib/players";
import { activeFilterCount, AGE_BANDS, ageRange, moreFilterCount } from "@/lib/player-query";
import type { PlayerQuery, Position, Region } from "@/lib/player-query";

type Facets = { countries: string[]; partners: string[]; preferred: string[] };
const POSITION_NAMES: Record<Position, string> = {
  GK: "Goalkeeper", RB: "Right back", CB: "Centre back", LB: "Left back", CDM: "Defensive midfielder", CM: "Central midfielder", CAM: "Attacking midfielder", RW: "Right winger", LW: "Left winger", ST: "Striker",
};
const REGIONS = [{ value: "all", label: "All" }, { value: "EU", label: "EU" }, { value: "Non-EU", label: "Non-EU" }] as const;

/**
 * The inline filter panel of the Players page (issue #153, plan 0115 PR A; it replaces the Advanced filters modal). First row: a search bound to the same `q` as the
 * header search, EU or Non-EU, Age, More filters and Clear. Second row: the position chips. More filters opens, in the panel, the groups that had no room in the first
 * row: passport and preferred countries, partners, Transfermarkt link and club. Every change goes straight to the URL through `onChange`.
 * PR B adds Level and "Include secondary" here.
 */
export function PlayerFilterPanel({ query, search, onSearch, onChange, onClear }: {
  query: PlayerQuery; search: string; onSearch: (value: string) => void;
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

  return (
    <Card className="players-filters">
      <div className="players-filters__row">
        <SearchField className="players-filters__search" variant="outline" label="Search in filters" placeholder="Name, email, club or passport country" value={search} onChange={onSearch} shortcut={null} hint={null} />
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Passport</span>
          <SegmentedControl label="Passport region" clearable={false} options={REGIONS} value={query.region || "all"} onChange={value => onChange({ region: (value === "all" ? "" : value) as Region })} />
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
      </div>
      <div className="players-filters__more" id={`${id}-more`} hidden={!open}>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Passport countries</span>
          <TagInput label="Passport countries" values={query.countries} suggestions={facets.countries} placeholder="Search or add passport countries…" onChange={countries => onChange({ countries })} />
        </div>
        {/* Issue #140: the partners in D1, picked from the list (a comma in a name never splits it). A partner already applied stays offered. */}
        <SelectionDropdown label="Partners" multiple searchable maxSelections={30} options={[...new Set([...facets.partners, ...query.partners])]} value={query.partners} placeholder="Select partners" help="Players with any of these partners." onChange={value => onChange({ partners: value as string[] })} />
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Preferred countries</span>
          <TagInput label="Preferred countries" values={query.preferred} suggestions={facets.preferred} placeholder="Search or add preferred countries…" onChange={preferred => onChange({ preferred })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Transfermarkt link</span>
          <SegmentedControl label="Transfermarkt link" options={[{ value: "1", label: "Has a link" }, { value: "0", label: "No link" }]} value={query.tm} onChange={tm => onChange({ tm })} />
        </div>
        <div className="players-filters__field"><span className="players-filters__label" aria-hidden="true">Club</span>
          <SegmentedControl label="Club" options={[{ value: "signed", label: "Signed" }, { value: "free_agent", label: "Free agent" }]} value={query.club} onChange={club => onChange({ club })} />
        </div>
        <p className="players-filters__hint"><Icon name="info" size={14} />Saved registrations have no passport, positions, age, club or Transfermarkt link yet, so these filters leave them out.</p>
      </div>
    </Card>
  );
}
