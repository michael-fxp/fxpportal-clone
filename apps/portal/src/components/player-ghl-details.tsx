"use client";
import type { ReactNode } from "react";
import { FieldSheet, Icon, LinkText } from "@fxp/design-system";
import type { IntakeCollection, IntakeValue } from "@/lib/intake-fields";
import { NOT_RECORDED } from "@/lib/player-detail";
import { rowLabels } from "@/lib/player-sections";

/*
 * Issue #538 (PRD #535, AC 7): the staff GHL fields tab's field sheet, in its own module so the Player Detail page loads its code only when the tab opens
 * (`next/dynamic` in `player-detail-parts.tsx`).
 */

/** A file opens by its name; any other value is its text, with each link in it shown in place (issue #542). */
const intakeValue = (value: IntakeValue): ReactNode =>
  value?.href ? <a className="player-link" href={value.href} target="_blank" rel="noopener noreferrer">{value.text} <Icon name="external-link" size={16} /></a> : value?.text ? <LinkText text={value.text} /> : value?.text;

// Issue #659: the shared rows are the registry's GHL Details section, so the Edit player modal lists the same ones.
const SHARED_KEYS = rowLabels("ghl");
const WIDE_GROUPS = new Set(["Playing evaluation"]);

/** Plan 0086: the football intake field map as a field sheet (see `ghlSection` in `player-detail.tsx`). */
export function GhlDetails({ collections }: { collections: readonly IntakeCollection[] }) {
  const rows = collections.flatMap(collection => collection.sections.flatMap(section => section.rows));
  const shared = SHARED_KEYS.map(label => ({ label, value: intakeValue(rows.find(row => row.label === label && row.value)?.value ?? null) }));
  const sheet = collections.map(collection => ({
    key: collection.key, title: collection.title, description: collection.subtitle.replace(/^\d+ fields · /, ""),
    groups: collection.sections.map(section => ({ title: section.title, wide: WIDE_GROUPS.has(section.title), rows: section.rows.filter(row => !SHARED_KEYS.includes(row.label)).map(row => ({ label: row.label, value: intakeValue(row.value) })) })).filter(group => group.rows.length),
  }));
  return (
    <section aria-labelledby="player-intake-title" className="player-intake">
      <h3 id="player-intake-title" className="sr-only">GHL Details</h3>
      <FieldSheet collections={sheet} shared={shared} emptyText={NOT_RECORDED} label="GHL Details collections" />
    </section>
  );
}

