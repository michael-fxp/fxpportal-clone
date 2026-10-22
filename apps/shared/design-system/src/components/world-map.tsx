"use client";
import { useState } from "react";
import { ChartFigure, formatCompact, formatNumber } from "./charts";
import type { ChartState, ChartTone } from "./charts";
import { WORLD_LAND_PATH, WORLD_MAP_VIEWBOX } from "../data/world-map";
import { cx } from "./utils";

export type MapMarker = { id: string; label: string; latitude: number; longitude: number; value: number; tone?: ChartTone };

/** Marker position as a percentage of the map, from latitude and longitude (equirectangular, matching the land outline). */
export function markerPosition(latitude: number, longitude: number) {
  return { left: ((longitude + 180) / 360) * 100, top: ((90 - latitude) / 180) * 100 };
}

/**
 * Land map with a bubble per location, sized by value. Each bubble is a button: hover or focus shows its value, and
 * the table view lists the same figures. Bubble area follows the value (square-root scale), so the largest value
 * gets the largest bubble and smaller values stay visible.
 */
export function WorldMap({ title, description, markers, valueFormat = formatCompact, tooltipValue = formatNumber, onSelect, selectedId, state }: {
  title: string; description?: string; markers: readonly MapMarker[]; state?: ChartState;
  valueFormat?: (value: number) => string; tooltipValue?: (value: number) => string;
  /** Called with the marker when a bubble is chosen. */
  onSelect?: (marker: MapMarker) => void;
  selectedId?: string;
}) {
  const [active, setActive] = useState<string | null>(null);
  const max = Math.max(1, ...markers.map(marker => marker.value));
  const shown = markers.find(marker => marker.id === (active ?? selectedId));
  return (
    <ChartFigure state={state} title={title} description={description} table={{ caption: title, columns: ["Location", "Value"], rows: markers.map(marker => [marker.label, marker.value]) }}>
      <div className="ds-map" onPointerLeave={() => setActive(null)}>
        <svg className="ds-map__land" viewBox={WORLD_MAP_VIEWBOX} preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">
          <path d={WORLD_LAND_PATH} />
        </svg>
        {markers.map(marker => {
          const { left, top } = markerPosition(marker.latitude, marker.longitude);
          const size = 14 + (Math.sqrt(marker.value / max) * 26);
          const isSelected = marker.id === selectedId;
          return (
            <button key={marker.id} type="button" className={cx("ds-map__marker", isSelected && "is-selected")} data-tone={marker.tone ?? 1}
              style={{ left: `${left}%`, top: `${top}%`, width: size, height: size }}
              aria-label={`${marker.label}: ${tooltipValue(marker.value)}`}
              aria-pressed={onSelect ? isSelected : undefined}
              onPointerEnter={() => setActive(marker.id)} onFocus={() => setActive(marker.id)} onBlur={() => setActive(null)}
              onClick={() => onSelect?.(marker)} />
          );
        })}
        {shown && (
          <div className="ds-map__tooltip" role="status" aria-live="polite" style={{ left: `${markerPosition(shown.latitude, shown.longitude).left}%`, top: `${markerPosition(shown.latitude, shown.longitude).top}%` }}>
            <strong>{shown.label}</strong><span>{tooltipValue(shown.value)}</span>
          </div>
        )}
      </div>
      <ol className="ds-map__list" aria-label={`${title} by location`}>
        {[...markers].sort((a, b) => b.value - a.value).map(marker => (
          <li key={marker.id}><span className="ds-chart__swatch" data-tone={marker.tone ?? 1} aria-hidden="true" />{marker.label}<b>{valueFormat(marker.value)}</b></li>
        ))}
      </ol>
    </ChartFigure>
  );
}
