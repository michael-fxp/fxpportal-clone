"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionStack, Alert, Button, Checkbox, CheckboxGroup, DatePicker, Dropdown, FormField, FormGroup, FormSection, Input, SelectionDropdown, TextareaField, ToneChip } from "@fxp/design-system";
import type { SectionToggle } from "./registration-player-section";
import { DEFAULT_PATHWAY, LETTER_LIMITS, NO_CASE_STUDY, ROUTES, zoneOptions } from "@/lib/letter-fields";
import { COUNTRIES } from "@/lib/payment-plan";
import type { SetupAnswers } from "@/lib/payment-plan";
import { LEVEL_OPTIONS, pathwayText, suggestRoute } from "@/lib/registration";
import { GOAL_MOVES, GOAL_PURPOSES, LETTER_STRUGGLES, MAX_PURPOSES, OTHER, OTHER_MAX, KNOWN_STRUGGLES, STRUGGLES, TARGET_REGIONS, joinKeys, keyList, toggleKey } from "@/lib/player-goals";
import { FIX_GROUPS, LINE_MAX, struggleOptions } from "@/lib/line-library";
import { FIX_GROUP_DEFAULT, OPENING_MAX, letterOpening } from "@/lib/letter-opening";
import type { StruggleLine } from "@/lib/line-library";

export const LETTER_SECTION = { title: "Acceptance Letter", description: "What the player told you on the strategy call: goals, target regions, struggles, route and letter copy." } as const;
type Choice = { id: string; name: string; text: string; match: boolean };

/**
 * Issue #152, revised by issue #173 (Brief 5.7): the letter fields of the closer setup. Strategy call date (today by default); issue #198: the goal fields (`GoalFields`); the current level (a tier dropdown plus an optional detail line); the route and the target country, suggested from the player's country and passport, and the case
 * study (the allowed choices for the route and package, from the server), which the closer confirms; "Why this pathway", written from the program and the route and editable
 * afterwards. The target and first-move fields are gone. The server checks everything again.
 */
export function LetterSetupSection({ setup, errors, onChange, today, lines, open, onOpenChange }: SectionToggle & {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; today: string;
  /** Issue #199: the Line library rows (the struggle picker offers the active ones). Without them, every struggle of `lib/struggles.ts`. */ lines?: readonly StruggleLine[];
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const change = useRef(onChange), written = useRef(""), writtenOpening = useRef(""), suggested = useRef({ route: "", targetCountry: "" });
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

  // Issue #200: the letter opening is written from the goal, the struggles and the Line library while it still holds what was written last (or nothing); an edited text is kept.
  const opening = useMemo(() => letterOpening(
    { move: setup.goalMove, moveOther: setup.goalMoveOther, purposes: keyList(setup.goalPurposes), purposeOther: setup.goalPurposeOther, struggles: keyList(setup.struggles) }, lines ?? [],
    { problemLine: setup.struggleProblemLine, fixLine: setup.struggleFixLine, fixGroup: Number(setup.struggleFixGroup || FIX_GROUP_DEFAULT) },
  ), [setup.goalMove, setup.goalMoveOther, setup.goalPurposes, setup.goalPurposeOther, setup.struggles, setup.struggleProblemLine, setup.struggleFixLine, setup.struggleFixGroup, lines]);
  useEffect(() => {
    if ((!setup.letterOpening || setup.letterOpening === writtenOpening.current) && opening !== setup.letterOpening) change.current({ letterOpening: opening });
    writtenOpening.current = opening;
  }, [opening, setup.letterOpening]);
  const openingEdited = !!setup.letterOpening && setup.letterOpening !== opening;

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
    <FormSection id="letter" {...LETTER_SECTION} number={4} tag={<ToneChip>{"Call notes & route"}</ToneChip>} collapsible open={open} onOpenChange={onOpenChange}>
      <FormGroup title="Strategy call & goals">
      <div className="wizard-grid">
        <FormField label="Strategy call date" required error={err("strategyCallOn")}>
          <DatePicker name="strategyCallOn" value={setup.strategyCallOn} max={today} placeholder="Date of the call" onChange={value => onChange({ strategyCallOn: value })} />
        </FormField>
        <FormField label="Current level" required error={err("playingLevel")}>
          <Dropdown name="playingLevel" options={LEVEL_OPTIONS} placeholder="Choose the level" value={setup.playingLevel} onChange={value => onChange({ playingLevel: value })} />
        </FormField>
        <FormField label="Level detail" error={err("playingLevelDetail")} help="Optional. Shown in brackets, for example US college, NCAA Division II.">
          <Input name="playingLevelDetail" value={setup.playingLevelDetail} maxLength={LETTER_LIMITS.playingLevelDetail} placeholder="Optional" onChange={event => onChange({ playingLevelDetail: event.target.value })} />
        </FormField>
      </div>
      <GoalFields part="goal" setup={setup} errors={errors} onChange={onChange} lines={lines} />
      </FormGroup>
      <FormGroup>
        <GoalFields part="regions" setup={setup} errors={errors} onChange={onChange} lines={lines} />
      </FormGroup>
      <FormGroup title="Route & letter copy">
      <FormField label="Letter opening" required error={err("letterOpening")}
        help="Written from the goal and the struggles; it opens the letter under Your goal. Read it through and check the grammar of any words typed in the player's words. An edit is kept.">
        <TextareaField bare name="letterOpening" rows={5} value={setup.letterOpening} maxLength={OPENING_MAX} placeholder="Choose the move and what it's for first" onChange={event => onChange({ letterOpening: event.target.value })} />
      </FormField>
      {openingEdited && opening && (
        <ActionStack notice={<Alert tone="info" title="The fields now give">{opening}</Alert>}>
          <Button variant="secondary" type="button" onClick={() => onChange({ letterOpening: opening })}>Rewrite from the fields</Button>
        </ActionStack>
      )}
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
      </FormGroup>
    </FormSection>
  );
}

/**
 * Issue #198 (Addendum A1): the goal in two parts, the target regions and the struggles, prefilled from GHL when the lead has them and confirmed on the call. "Other, in their
 * words" shows a required line under its field. Issue #243: the pack's 8 regions and 7 struggles, both as tick boxes; "Other" shows only on an old plan that has it.
 * The struggles are for FXP only: the player never sees them.
 */
function GoalFields({ part, setup, errors, onChange, lines }: { part: "goal" | "regions"; setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; lines?: readonly StruggleLine[] }) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const purposes = keyList(setup.goalPurposes), regions = keyList(setup.targetRegions), struggles = keyList(setup.struggles);
  // Issue #199: the active Line library rows in sort order; a struggle already picked stays listed (and ticked) even when its row is now inactive.
  const struggleChoices = lines ? struggleOptions(lines, struggles) : struggles.includes(OTHER) ? KNOWN_STRUGGLES : STRUGGLES;
  const list = (value: string | string[]) => joinKeys(Array.isArray(value) ? value : value ? [value] : []);
  // Issue #371: the goal sits under "Strategy call & goals"; the regions and struggles are their own group.
  if (part === "goal") return (
      <div className="wizard-grid">
        <FormField label="The move" required error={err("goalMove")} help="Goal, part 1: the move the player wants to make.">
          <Dropdown name="goalMove" options={GOAL_MOVES} placeholder="Choose the move" value={setup.goalMove} onChange={value => onChange({ goalMove: value })} />
        </FormField>
        {setup.goalMove === OTHER && (
          <FormField label="The move, in their words" required error={err("goalMoveOther")}>
            <Input name="goalMoveOther" value={setup.goalMoveOther} maxLength={OTHER_MAX} onChange={event => onChange({ goalMoveOther: event.target.value })} />
          </FormField>
        )}
        <SelectionDropdown label="What it's for" name="goalPurposes" multiple maxSelections={MAX_PURPOSES} required options={GOAL_PURPOSES} value={purposes} placeholder="Choose 1 or 2"
          help={`Goal, part 2. Choose 1 or ${MAX_PURPOSES}.`} error={err("goalPurposes")} onChange={value => onChange({ goalPurposes: list(value) })} />
        {purposes.includes(OTHER) && (
          <FormField label="What it's for, in their words" required error={err("goalPurposeOther")}>
            <Input name="goalPurposeOther" value={setup.goalPurposeOther} maxLength={OTHER_MAX} onChange={event => onChange({ goalPurposeOther: event.target.value })} />
          </FormField>
        )}
      </div>
  );
  return (
    <>
      <CheckboxGroup label="Target regions" name="targetRegions" required options={TARGET_REGIONS} value={regions}
        help="Tick at least one." error={err("targetRegions")} onChange={(value, checked) => onChange({ targetRegions: toggleKey(setup.targetRegions, value, checked) })} />
      <CheckboxGroup label="Struggles" name="struggles" options={struggleChoices} value={struggles}
        help={`Optional. The letter uses the first ${LETTER_STRUGGLES} in Line library order. For FXP only: the player never sees these labels.`} error={err("struggles")}
        onChange={(value, checked) => onChange({ struggles: toggleKey(setup.struggles, value, checked) })} />
      {struggles.includes(OTHER) && (
        <div className="wizard-grid">
          <FormField label="The struggle, in their words" required error={err("struggleOther")}>
            <Input name="struggleOther" value={setup.struggleOther} maxLength={OTHER_MAX} onChange={event => onChange({ struggleOther: event.target.value })} />
          </FormField>
        </div>
      )}
      {/* Issue #200: an "Other" struggle has no library lines, so the closer writes them (lower case, no final full stop) and Jaden reviews the letter opening. */}
      {struggles.includes(OTHER) && (
        <div className="wizard-grid">
          <FormField label="Problem line" required error={err("struggleProblemLine")} help="How the letter names it, for example: you've had no reply from agents">
            <Input name="struggleProblemLine" value={setup.struggleProblemLine} maxLength={LINE_MAX} onChange={event => onChange({ struggleProblemLine: event.target.value })} />
          </FormField>
          <FormField label="Fix line" required error={err("struggleFixLine")} help="What FXP does first, for example: we put your profile in front of the right people">
            <Input name="struggleFixLine" value={setup.struggleFixLine} maxLength={LINE_MAX} onChange={event => onChange({ struggleFixLine: event.target.value })} />
          </FormField>
          <FormField label="Fix group" required error={err("struggleFixGroup")} help="Sets where the fix comes in the order. Jaden reviews this opening.">
            <Dropdown name="struggleFixGroup" options={FIX_GROUPS} placeholder="Choose a group" value={setup.struggleFixGroup || String(FIX_GROUP_DEFAULT)} onChange={value => onChange({ struggleFixGroup: value })} />
          </FormField>
        </div>
      )}
    </>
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
