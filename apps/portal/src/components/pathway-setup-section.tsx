"use client";
import { useMemo } from "react";
import { Alert, Checkbox, ChoiceGroup, Dropdown, FormField, FormGroup, FormSection, PropertyList, PropertyRow, StatusBadge, ToneChip } from "@fxp/design-system";
import { pathwayTag } from "@/lib/onboarding-sections";
import type { SectionToggle } from "./registration-player-section";
import type { SetupAnswers } from "@/lib/payment-plan";
import { bookEuro as euro } from "@/lib/price-book";
import type { PriceRow } from "@/lib/price-book";
import {
  COMMITMENTS, LETTER_VERSION_LABEL, MISSING_PRICE_ERROR, WINDOW1_WHY, WINDOW2_LEVEL_ERROR, WINDOW2_TIMINGS, WINDOW_LEVEL_OPTIONS, letterVersion, listPrices, priceMaths, upcomingWindows,
  window2Above, window2WhyOptions, windowsText,
} from "@/lib/pathway";

export const PATHWAY_SECTION = { title: "Pathway", description: "What the player committed to on the call: it picks the letter version and builds the window staircase." } as const;

/**
 * Issue #223 (Portal Pack ch.3 §3, ch.5 §5): the verbal commitment, the proven spender tick, window 1 (an upcoming window, a target level and a why line) and window 2 (6 or 12
 * months later, a higher level and a why line matched to the timing). It shows the letter version that will send and the price maths, read-only: the server works out both
 * again on save, from the closer's own price list.
 */
export function PathwaySetupSection({ setup, errors, onChange, today, book = [], open, onOpenChange }: SectionToggle & {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; today: string; book?: readonly PriceRow[];
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const windows = useMemo(() => upcomingWindows(today), [today]);
  const version = letterVersion(setup.commitment, setup.provenSpender === "yes");
  const row = book.find(item => item.id === setup.priceRowId && !item.archived);
  const prices = row ? listPrices(book, row) : null;
  const maths = prices && prices.oneMinor !== null && prices.twoMinor !== null ? priceMaths(prices.oneMinor, prices.twoMinor) : null;
  const whyOptions = window2WhyOptions(setup.window2Months);
  const levelClash = !!setup.window1Level && !!setup.window2Level && !window2Above(setup.window1Level, setup.window2Level);
  const wrongProgram = !!setup.commitment && version === "two_only" && !!setup.package && setup.package !== "two_window";
  // A change of timing clears a why line that no longer matches it.
  const changeTiming = (months: string) => onChange(window2WhyOptions(months).some(item => item.value === setup.window2Why) ? { window2Months: months } : { window2Months: months, window2Why: "" });
  return (
    <FormSection id="pathway" {...PATHWAY_SECTION} tag={<ToneChip tone="gold">{pathwayTag(version)}</ToneChip>} collapsible open={open} onOpenChange={onOpenChange}>
      <FormGroup title="Commitment">
      <ChoiceGroup variant="segmented" label="Verbal commitment" name="commitment" required options={COMMITMENTS} value={setup.commitment} error={err("commitment")} onChange={value => onChange({ commitment: value })} />
      <Checkbox name="provenSpender" label="Proven spender" description="Sends the Two Window only letter, whatever the verbal answer." checked={setup.provenSpender === "yes"}
        onChange={event => onChange({ provenSpender: event.target.checked ? "yes" : "" })} />
      </FormGroup>
      <FormGroup title="Window staircase">
      <div className="wizard-grid">
        <FormField label="Window 1" required error={err("window1")}>
          <Dropdown name="window1" options={windows} placeholder="Choose the window" value={setup.window1} onChange={value => onChange({ window1: value })} />
        </FormField>
        <FormField label="Window 1 level" required error={err("window1Level")}>
          <Dropdown name="window1Level" options={WINDOW_LEVEL_OPTIONS} placeholder="Choose the level" value={setup.window1Level} onChange={value => onChange({ window1Level: value })} />
        </FormField>
        <FormField label="Why window 1" required wide error={err("window1Why")}>
          <Dropdown name="window1Why" options={WINDOW1_WHY} placeholder="Choose the line" value={setup.window1Why} onChange={value => onChange({ window1Why: value })} />
        </FormField>
      </div>
      <div className="wizard-grid">
        <FormField label="Window 2 timing" required error={err("window2Months")}>
          <Dropdown name="window2Months" options={WINDOW2_TIMINGS} placeholder="6 or 12 months" value={setup.window2Months} onChange={changeTiming} />
        </FormField>
        <FormField label="Window 2 level" required error={err("window2Level") || (levelClash ? WINDOW2_LEVEL_ERROR : "")} help="Must be higher than window 1.">
          <Dropdown name="window2Level" options={WINDOW_LEVEL_OPTIONS} placeholder="Choose the level" value={setup.window2Level} onChange={value => onChange({ window2Level: value })} />
        </FormField>
        <FormField label="Why window 2" required wide error={err("window2Why")} help={setup.window2Months ? undefined : "Choose the timing first."}>
          <Dropdown name="window2Why" options={whyOptions} placeholder="Choose the line" value={setup.window2Why} disabled={!setup.window2Months} onChange={value => onChange({ window2Why: value })} />
        </FormField>
      </div>
      <PropertyList aria-label="Letter version and prices">
        <PropertyRow label="Letter version"><StatusBadge tone={version === "two_only" ? "success" : "neutral"}>{LETTER_VERSION_LABEL[version]}</StatusBadge></PropertyRow>
        {setup.window1 && <PropertyRow label="Window(s) in the letter">{windowsText(setup.package, setup.window1, setup.window2Months)}</PropertyRow>}
        {maths && prices && (
          <>
            <PropertyRow label="One Window">{euro(prices.oneMinor!)}</PropertyRow>
            <PropertyRow label="Two Window">{`${euro(prices.twoMinor!)}, ${euro(maths.perWindowMinor)} a window`}</PropertyRow>
            <PropertyRow label="Two windows one at a time">{euro(maths.anchorMinor)}</PropertyRow>
            <PropertyRow label="Saving">{maths.showSaving ? `You keep ${euro(maths.savingMinor)}` : `${euro(maths.savingMinor)}, under 15%, so the letter hides it`}</PropertyRow>
            <PropertyRow label="Upgrade">{`Only ${euro(maths.upgradeMinor)} more than One Window`}</PropertyRow>
          </>
        )}
      </PropertyList>
      <p className="muted">Worked out from your price list. You cannot edit these prices.</p>
      {wrongProgram && <Alert tone="warning" title="Two Window only">This letter needs the Two Window program. Choose a Two Window price, or change the commitment.</Alert>}
      {row && version === "full" && !maths && <Alert tone="warning" title="Missing price">{MISSING_PRICE_ERROR}</Alert>}
      </FormGroup>
    </FormSection>
  );
}
