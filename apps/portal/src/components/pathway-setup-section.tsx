"use client";
import { useMemo } from "react";
import { ActionRow, Alert, Button, CardNote, Checkbox, ChoiceGroup, Dropdown, FormField, FormGroup, FormSection, PriceStrip, ToneChip } from "@fxp/design-system";
import { EditModal, NO_MODAL } from "./edit-modal";
import type { ModalControl } from "./edit-modal";
import { pathwayTag, sectionErrorCount } from "@/lib/onboarding-sections";
import type { SetupAnswers } from "@/lib/payment-plan";
import { bookEuro, bookMoney } from "@/lib/price-book";
import type { FormFixedPrice, PriceRow } from "@/lib/price-book";
import {
  COMMITMENTS, MISSING_PRICE_ERROR, WINDOW1_WHY, WINDOW2_LEVEL_ERROR, WINDOW2_TIMINGS, WINDOW2_WHY, WINDOW_LEVEL_OPTIONS, laterWindow, letterVersion, listPrices, priceMaths, stripPrices, upcomingWindows,
  WINDOW_DATES_NOTE, whyText, window2Above, window2WhyOptions, windowLabel,
} from "@/lib/pathway";

export const PATHWAY_SECTION = { title: "Pathway", description: "What the player committed to on the call: it picks the letter version and builds the window staircase." } as const;

/** Issue #705: the line the closer sees under the strip, word for word from the issue. */
export const PRICE_STRIP_NOTE = "Based on the Price List by FUTXPERFORM. You cannot edit these prices.";
/** Issue #705: under the strip when the offer currency is a live rate: the prices are the Price Book's euros, converted when the letter is sent. */
export const STRIP_LIVE_RATE_NOTE = (currency: string) => `Shown in EUR, converted to ${currency} when sent.`;

/**
 * Issue #223 (Portal Pack ch.3 §3, ch.5 §5): the verbal commitment, the proven spender tick, window 1 (an upcoming window, a target level and a why line) and window 2 (6 or 12
 * months later, a higher level and a why line matched to the timing). It shows the letter version that will send (the tag) and the Price Book prices, read only: the server works
 * out both again on save, from the closer's own price list.
 * Issue #705: the windows are segmented controls on two cards; window 2 levels at or below window 1 are struck through and disabled. Choosing window 1, or the timing of window 2,
 * picks the first why line that fits when none (or none that fits) is chosen; a line the closer picked stays while it still fits. "Edit why lines" opens the modal for both.
 * The price strip shows once a price is chosen and a currency is set, and not when a custom amount replaces the price. It shows the prices in the offer currency when that currency
 * is switched to fixed prices (issue #257), and the Price Book's euros, with a note, when it is a live rate (`stripPrices`); what is saved does not change.
 */
export function PathwaySetupSection({ setup, errors, onChange, today, book = [], fixedPrices = [], modal = NO_MODAL }: {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; today: string; book?: readonly PriceRow[];
  /** Issue #705: the fixed full prices of the book's rows in the currencies switched to fixed (the strip shows them in the offer currency). */ fixedPrices?: readonly FormFixedPrice[];
  /** Issue #705: the Edit staircase rationale modal (the form opens it, also for an error in one of its fields). */ modal?: ModalControl;
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const windows = useMemo(() => upcomingWindows(today), [today]);
  const version = letterVersion(setup.commitment, setup.provenSpender === "yes");
  const row = book.find(item => item.id === setup.priceRowId && !item.archived);
  const prices = row ? listPrices(book, row) : null;
  const customAmount = setup.customAmount.trim() !== "";
  const whyOptions = window2WhyOptions(setup.window2Months);
  const levelClash = !!setup.window1Level && !!setup.window2Level && !window2Above(setup.window1Level, setup.window2Level);
  const wrongProgram = !!setup.commitment && version === "two_only" && !!setup.package && setup.package !== "two_window";
  const resulting = setup.window1 && (setup.window2Months === "6" || setup.window2Months === "12") ? windowLabel(laterWindow(setup.window1, Number(setup.window2Months))) : "";
  const showStrip = !!row && !!setup.currency && !!prices && !customAmount;
  const bothPrices = !!prices && prices.oneMinor !== null && prices.twoMinor !== null;
  const strip = showStrip ? stripPrices(book, row, setup.currency, fixedPrices) : null;
  const money = (minor: number) => (strip?.currency === "EUR" ? bookEuro(minor) : bookMoney(minor, strip?.currency ?? "EUR"));
  const maths = strip && strip.twoMinor !== null ? priceMaths(strip.oneMinor ?? 0, strip.twoMinor) : null;
  // The first line that fits is picked when none is chosen, or the chosen one no longer fits; a line that still fits is kept.
  const chooseWindow1 = (value: string) => onChange(WINDOW1_WHY.some(item => item.value === setup.window1Why) ? { window1: value } : { window1: value, window1Why: WINDOW1_WHY[0].value });
  const changeTiming = (months: string) => {
    const options = window2WhyOptions(months);
    onChange(options.some(item => item.value === setup.window2Why) ? { window2Months: months } : { window2Months: months, window2Why: options[0]?.value ?? "" });
  };
  const levelOptions = WINDOW_LEVEL_OPTIONS.map(option => ({ ...option, ...(setup.window1Level && !window2Above(setup.window1Level, option.value) ? { disabled: true, struck: true } : {}) }));
  const edit = <Button type="button" variant="secondary" size="small" icon="edit" onClick={() => modal.onEdit("why")}>Edit why lines</Button>;
  return (
    <FormSection id="pathway" {...PATHWAY_SECTION} card tag={<ToneChip tone="gold">{pathwayTag(version)}</ToneChip>} action={edit} errorCount={sectionErrorCount(errors, "pathway")}>
      <div className="wizard-grid">
        <ChoiceGroup variant="segmented" fill label="Verbal commitment" name="commitment" required options={COMMITMENTS} value={setup.commitment} error={err("commitment")} onChange={value => onChange({ commitment: value })} />
        <div className="wizard-field">
          <div className="wizard-field__head"><span className="fxp-label">Override</span><span className="wizard-field__aside">Forces Two Window only</span></div>
          <ActionRow action={<ToneChip>Optional</ToneChip>}>
            <Checkbox name="provenSpender" label="Proven spender" checked={setup.provenSpender === "yes"} onChange={event => onChange({ provenSpender: event.target.checked ? "yes" : "" })} />
          </ActionRow>
        </div>
      </div>
      <div className="wizard-grid">
        <FormGroup card>
          <ChoiceGroup variant="segmented" fill label="Window 1" name="window1" required aside={<ToneChip>Step 1</ToneChip>} options={windows} helper={WINDOW_DATES_NOTE} value={setup.window1} error={err("window1")} onChange={chooseWindow1} />
          <ChoiceGroup variant="segmented" fill label="Window 1 level" name="window1Level" required options={WINDOW_LEVEL_OPTIONS} value={setup.window1Level} error={err("window1Level")} onChange={value => onChange({ window1Level: value })} />
          <CardNote label="Why window 1" error={err("window1Why")}>{whyText(WINDOW1_WHY, setup.window1Why) || <span className="muted">Choose the window first.</span>}</CardNote>
        </FormGroup>
        <FormGroup card tone="accent">
          <ChoiceGroup variant="segmented" fill label="Window 2 timing" name="window2Months" required aside={resulting ? <ToneChip tone="gold">{`→ ${resulting}`}</ToneChip> : undefined}
            options={WINDOW2_TIMINGS} value={setup.window2Months} error={err("window2Months")} onChange={changeTiming} />
          <ChoiceGroup variant="segmented" fill label="Window 2 level" name="window2Level" required aside="Must be higher than window 1" options={levelOptions} value={setup.window2Level}
            error={err("window2Level") || (levelClash ? WINDOW2_LEVEL_ERROR : "")} onChange={value => onChange({ window2Level: value })} />
          <CardNote label="Why window 2" error={err("window2Why")}>{whyText(WINDOW2_WHY, setup.window2Why) || <span className="muted">Choose the timing first.</span>}</CardNote>
        </FormGroup>
      </div>
      {strip && (
        <PriceStrip items={[
          { key: "one", label: "One Window", price: strip.oneMinor !== null ? money(strip.oneMinor) : "not set", chosen: setup.package === "one_window" },
          { key: "two", label: "Two Window", price: strip.twoMinor !== null ? money(strip.twoMinor) : "not set", note: maths ? `${money(maths.perWindowMinor)}/window` : undefined, chosen: setup.package === "two_window" },
        ]} extra={maths && strip.oneMinor !== null ? `Only ${money(maths.upgradeMinor)} more` : undefined}
        note={<>{PRICE_STRIP_NOTE}{strip.liveRate && <> {STRIP_LIVE_RATE_NOTE(setup.currency)}</>}</>} aria-label="Price Book prices" />
      )}
      {wrongProgram && <Alert tone="warning" title="Two Window only">This letter needs the Two Window program. Choose a Two Window price, or change the commitment.</Alert>}
      {row && version === "full" && !bothPrices && <Alert tone="warning" title="Missing price">{MISSING_PRICE_ERROR}</Alert>}
      <EditModal id="why" control={modal} size="lg" description="The line printed for each window. Window 2 offers the lines that fit its timing.">
        <FormField label="Why window 1" required error={err("window1Why")}>
          <Dropdown name="window1Why" options={WINDOW1_WHY} placeholder="Choose the line" value={setup.window1Why} onChange={value => onChange({ window1Why: value })} />
        </FormField>
        <FormField label="Why window 2" required error={err("window2Why")} help={setup.window2Months ? undefined : "Choose the timing first."}>
          <Dropdown name="window2Why" options={whyOptions} placeholder="Choose the line" value={setup.window2Why} disabled={!setup.window2Months} onChange={value => onChange({ window2Why: value })} />
        </FormField>
      </EditModal>
    </FormSection>
  );
}
