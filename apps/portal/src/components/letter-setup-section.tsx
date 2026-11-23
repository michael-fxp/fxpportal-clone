"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Checkbox, DatePicker, Dropdown, FormField, FormSection, Input, TextareaField } from "@fxp/design-system";
import { DEFAULT_PATHWAY, LETTER_LIMITS, NO_CASE_STUDY, ROUTES, zoneOptions } from "@/lib/letter-fields";
import { COUNTRIES } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { GOALS, LEVEL_OPTIONS, pathwayText, suggestRoute } from "@/lib/registration";

export const LETTER_SECTION = { title: "Acceptance Letter", description: "What the player told you on the strategy call. It goes into their Acceptance Letter." } as const;
type Choice = { id: string; name: string; text: string; match: boolean };

/**
 * Issue #152, revised by issue #173 (Brief 5.7): the letter fields of the closer setup. Strategy call date (today by default); the goal (a dropdown plus an optional "In their
 * words" line); the current level (a tier dropdown plus an optional detail line); the route and the target country, suggested from the player's country and passport, and the case
 * study (the allowed choices for the route and package, from the server), which the closer confirms; "Why this pathway", written from the program and the route and editable
 * afterwards. The target and first-move fields are gone. The server checks everything again.
 */
export function LetterSetupSection({ setup, errors, onChange, today }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; today: string }) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const change = useRef(onChange), written = useRef(""), suggested = useRef({ route: "", targetCountry: "" });
  useEffect(() => { change.current = onChange; });

  // Route and target country: suggested from the country and the passports while the closer has not changed them (they still hold the last suggestion, or nothing).
  useEffect(() => {
    const next = suggestRoute(setup.country, setup.passports), last = suggested.current, patch: Partial<SetupAnswers> = {};
    if (!setup.route || setup.route === last.route) patch.route = next.route;
    if (!setup.targetCountry || setup.targetCountry === last.targetCountry) patch.targetCountry = next.targetCountry;
    suggested.current = next;
    if ((patch.route !== undefined && patch.route !== setup.route) || (patch.targetCountry !== undefined && patch.targetCountry !== setup.targetCountry)) change.current({ ...patch, routeConfirmed: "" });
    // Only a new country or passport list suggests again.
  }, [setup.country, setup.passports]);

  // "Why this pathway" is written from the program, the route and the target while it still holds what was written last (or nothing); an edited text is kept.
  useEffect(() => {
    const text = pathwayText(setup.package, setup.route, setup.targetCountry);
    if ((!setup.pathway || setup.pathway === written.current || Object.values(DEFAULT_PATHWAY).includes(setup.pathway)) && text !== setup.pathway) change.current({ pathway: text });
    written.current = text;
  }, [setup.package, setup.route, setup.targetCountry, setup.pathway]);

  // Rows 17 and 18: the allowed choices for the route and package, with the preselection rule from the server.
  useEffect(() => {
    if (!setup.route || !setup.package) { setChoices(null); return; }
    let stale = false;
    (async () => {
      try {
        const response = await fetch(`/api/onboarding/case-studies?route=${encodeURIComponent(setup.route)}&package=${encodeURIComponent(setup.package)}`, { headers: { accept: "application/json" } });
        const body = response.ok ? await response.json() as { choices: Choice[]; preselect: string } : { choices: [], preselect: NO_CASE_STUDY };
        if (stale) return;
        setChoices(body.choices);
        change.current({ caseStudy: body.preselect });
      } catch { if (!stale) { setChoices([]); change.current({ caseStudy: NO_CASE_STUDY }); } }
    })();
    return () => { stale = true; };
  }, [setup.route, setup.package]);

  const storyOptions = useMemo(() => [...(choices ?? []).map(story => ({ value: story.id, label: `${story.name}: ${story.text}${story.match ? "" : " (package default)"}` })), { value: NO_CASE_STUDY, label: "No case study" }], [choices]);
  const suggestion = suggested.current.route && setup.route === suggested.current.route ? "Suggested from the player's country and passport." : undefined;
  return (
    <FormSection id="letter" {...LETTER_SECTION}>
      <div className="wizard-grid">
        <FormField label="Strategy call date" required error={err("strategyCallOn")}>
          <DatePicker name="strategyCallOn" value={setup.strategyCallOn} max={today} placeholder="Date of the call" onChange={value => onChange({ strategyCallOn: value })} />
        </FormField>
        <FormField label="Player's goal" required error={err("goal")} help="Jay to confirm the options.">
          <Dropdown name="goal" options={GOALS} placeholder="Choose the goal" value={setup.goal} onChange={value => onChange({ goal: value })} />
        </FormField>
        <FormField label="In their words" error={err("letterGoal")} help="Optional. Shown in quotes under Your goal instead of the option.">
          <Input name="letterGoal" value={setup.letterGoal} maxLength={LETTER_LIMITS.letterGoal} placeholder="Optional" onChange={event => onChange({ letterGoal: event.target.value })} />
        </FormField>
        <FormField label="Current level" required error={err("playingLevel")}>
          <Dropdown name="playingLevel" options={LEVEL_OPTIONS} placeholder="Choose the level" value={setup.playingLevel} onChange={value => onChange({ playingLevel: value })} />
        </FormField>
        <FormField label="Level detail" error={err("playingLevelDetail")} help="Optional. Shown in brackets, for example US college, NCAA Division II.">
          <Input name="playingLevelDetail" value={setup.playingLevelDetail} maxLength={LETTER_LIMITS.playingLevelDetail} placeholder="Optional" onChange={event => onChange({ playingLevelDetail: event.target.value })} />
        </FormField>
      </div>
      <div className="wizard-grid">
        <FormField label="Route" required error={err("route")} help={suggestion}>
          <Dropdown name="route" options={ROUTES} placeholder="Choose the route" value={setup.route} onChange={value => onChange({ route: value, routeConfirmed: "" })} />
        </FormField>
        <FormField label="Target country" required error={err("targetCountry")} help="Drives the window countdown.">
          <Dropdown name="targetCountry" options={COUNTRIES} placeholder="Choose a country" value={setup.targetCountry} onChange={value => onChange({ targetCountry: value, routeConfirmed: "" })} />
        </FormField>
        <FormField label="Case study" required error={err("caseStudy")} help={!setup.route || !setup.package ? "Choose the package and the route first." : choices && choices.length > 1 && !setup.caseStudy ? "Several stories match. Choose one." : undefined}>
          <Dropdown name="caseStudy" options={storyOptions} placeholder="Choose a case study" value={setup.caseStudy} disabled={!choices} onChange={value => onChange({ caseStudy: value })} />
        </FormField>
      </div>
      <div>
        <Checkbox name="routeConfirmed" label="I confirmed the route, target country and case study with the player" checked={setup.routeConfirmed === "yes"}
          aria-invalid={err("routeConfirmed") ? true : undefined} onChange={event => onChange({ routeConfirmed: event.target.checked ? "yes" : "" })} />
        {err("routeConfirmed") && <p className="field-error" role="alert">{err("routeConfirmed")}</p>}
      </div>
      <FormField label="Why this pathway" required error={err("pathway")} help="Written from the package and the route. Edit it to fit the player.">
        <TextareaField bare name="pathway" rows={3} value={setup.pathway} maxLength={LETTER_LIMITS.pathway} placeholder="Why this pathway fits the player's goal" onChange={event => onChange({ pathway: event.target.value })} />
      </FormField>
    </FormSection>
  );
}

/** The offer's time and the player's time zone (row 14), shown beside the offer expiry date. */
export function OfferTimeFields({ setup, errors, onChange }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void }) {
  const zones = useMemo(zoneOptions, []);
  return (
    <>
      <FormField label="Offer ends at" required error={errors.offerExpiresTime ?? ""} help="Local time in the player's time zone.">
        <Input name="offerExpiresTime" type="time" value={setup.offerExpiresTime} placeholder="18:00" onChange={event => onChange({ offerExpiresTime: event.target.value })} />
      </FormField>
      <FormField label="Player's time zone" required error={errors.offerZone ?? ""} help="Confirm it with the player.">
        <Dropdown name="offerZone" options={zones} placeholder="Choose a time zone" value={setup.offerZone} onChange={value => onChange({ offerZone: value })} />
      </FormField>
    </>
  );
}
