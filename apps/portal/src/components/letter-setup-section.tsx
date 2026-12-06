"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActionStack, Alert, Button, Checkbox, CheckboxGroup, DatePicker, Dropdown, FormField, FormGroup, FormSection, Input, ListPicker, TextareaField, ToneChip } from "@fxp/design-system";
import type { SectionToggle } from "./registration-player-section";
import { DEFAULT_PATHWAY, LETTER_ANSWER_LIMITS, LETTER_LIMITS, NO_CASE_STUDY, ROUTES, storyPreselect, zoneOptions } from "@/lib/letter-fields";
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
/** Issue #334: how the form writes a value it works out itself (see `deriveSetup` in onboarding-form.tsx). */
export type DeriveSetup = (patch: Partial<SetupAnswers>, options?: { hard?: Partial<SetupAnswers>; confirmOnChange?: boolean; fill?: readonly string[] }) => void;
/** Issue #334 (3.2, 3.3): a limited text's count under the field ("312 of 200 characters"), with the ask to shorten it when it is over. */
export function countHelp(value: string, max: number, help = ""): string {
  const count = value.length, line = count ? `${count} of ${max} characters.` : "";
  return [count > max ? `${line} Shorten it to ${max} or fewer before you save.` : help, count > max ? "" : line].filter(Boolean).join(" ");
}

export function LetterSetupSection({ setup, errors, onChange, onDerived, today, lines, filled, callQuestion = "", storyPicked = "", unrecognisedPurposes = [], unrecognisedRegions = [], open, onOpenChange }: SectionToggle & {
  setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; today: string;
  /** Issue #199: the Line library rows (the struggle picker offers the active ones). Without them, every struggle of `lib/struggles.ts`. */ lines?: readonly StruggleLine[];
  /** Issue #334: the form's path for values it works out (route, target country, pathway, letter opening, case study). Defaults to `onChange`. */ onDerived?: DeriveSetup;
  /** Issue #334 (R2 §2.1): the fields filled from the lead, tagged "from application" until the closer changes them. */ filled?: ReadonlySet<string>;
  /** Issue #455: the lead's Next Move Purpose when it names no option, shown under "What it's for" to pick from the list; never filled or saved. */ unrecognisedPurposes?: readonly string[];
  /** Issue #455 PR 2: the lead's Preferred Region answers that name no region, shown under "Target regions"; never filled or saved. */ unrecognisedRegions?: readonly string[];
  /** Issue #334 (3.4): the player's pre-call question, shown read only; never stored. */ callQuestion?: string;
  /** Issue #334 (3.5): the player's pre-call story; it preselects the case study of that name. */ storyPicked?: string;
}) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const source = (key: string) => (filled?.has(key) ? "from application" : undefined);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const change = useRef<DeriveSetup>((patch, options) => onChange({ ...patch, ...options?.hard })), written = useRef(""), writtenOpening = useRef(""), suggested = useRef({ route: "", targetCountry: "" });
  // Issue #334: the latest setup for the async case study answer, and the closer's own case study pick (it stands while it stays valid).
  const latest = useRef(setup), closerStory = useRef("");
  useEffect(() => { change.current = onDerived ?? ((patch, options) => onChange({ ...patch, ...(options?.confirmOnChange ? { routeConfirmed: "" } : {}), ...options?.hard })); latest.current = setup; });

  // Route and target country: suggested from the country and the passports while the closer has not changed them (they still hold the last suggestion, or nothing).
  useEffect(() => {
    const next = suggestRoute(setup.country, setup.passports), last = suggested.current, patch: Partial<SetupAnswers> = {};
    if (!setup.route || setup.route === last.route) patch.route = next.route;
    if (!setup.targetCountry || setup.targetCountry === last.targetCountry) patch.targetCountry = next.targetCountry;
    suggested.current = next;
    if ((patch.route !== undefined && patch.route !== setup.route) || (patch.targetCountry !== undefined && patch.targetCountry !== setup.targetCountry)) change.current(patch, { confirmOnChange: true });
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

  // Rows 17 and 18: the allowed choices for the route and package, with the preselection rule from the server. Issue #334 (3.5): the player's pre-call story wins when it names
  // a choice. The closer's own pick stands while it is still a choice; a case study that is not a choice for the new route or package is always replaced.
  useEffect(() => {
    if (!setup.route || !setup.package) { setChoices(null); return; }
    let stale = false;
    const apply = (body: { choices: Choice[]; preselect: string }) => {
      const pick = storyPreselect(body.choices, body.preselect, storyPicked), current = latest.current.caseStudy;
      const valid = current === NO_CASE_STUDY || body.choices.some(choice => choice.id === current);
      const fill = pick !== body.preselect || (!!storyPicked && body.choices.some(choice => choice.id === pick && choice.name.trim().toLowerCase() === storyPicked.trim().toLowerCase())) ? ["caseStudy"] : [];
      if (valid && current && current === closerStory.current) return;
      if (valid) change.current({ caseStudy: pick }, { fill });
      else change.current({}, { hard: current ? { caseStudy: pick, routeConfirmed: "" } : { caseStudy: pick }, fill });
    };
    (async () => {
      try {
        const response = await fetch(`/api/onboarding/case-studies?route=${encodeURIComponent(setup.route)}&package=${encodeURIComponent(setup.package)}`, { headers: { accept: "application/json" } });
        const body = response.ok ? await response.json() as { choices: Choice[]; preselect: string } : { choices: [], preselect: NO_CASE_STUDY };
        if (stale) return;
        setChoices(body.choices);
        apply(body);
      } catch { if (!stale) { setChoices([]); apply({ choices: [], preselect: NO_CASE_STUDY }); } }
    })();
    return () => { stale = true; };
  }, [setup.route, setup.package, storyPicked]);

  const storyOptions = useMemo(() => [...(choices ?? []).map(story => ({ value: story.id, label: `${story.name}: ${story.text}${story.match ? "" : " (package default)"}` })), { value: NO_CASE_STUDY, label: "No case study" }], [choices]);
  const suggestion = suggested.current.route && setup.route === suggested.current.route ? "Suggested from the player's country and passport." : undefined;
  return (
    <FormSection id="letter" {...LETTER_SECTION} tag={<ToneChip>{"Call notes & route"}</ToneChip>} collapsible open={open} onOpenChange={onOpenChange}>
      <FormGroup title="Strategy call & goals">
      <div className="wizard-grid">
        <FormField label="Strategy call date" required error={err("strategyCallOn")} source={source("strategyCallOn")}>
          <DatePicker name="strategyCallOn" value={setup.strategyCallOn} max={today} placeholder="Date of the call" onChange={value => onChange({ strategyCallOn: value })} />
        </FormField>
        <FormField label="Current level" required error={err("playingLevel")} source={source("playingLevel")}>
          <Dropdown name="playingLevel" options={LEVEL_OPTIONS} placeholder="Choose the level" value={setup.playingLevel} onChange={value => onChange({ playingLevel: value })} />
        </FormField>
        {/* Issue #334 (3.2): no maxLength, so the pre-call playing history shows in full; the count shows and the save waits until it is 200 or fewer. */}
        <FormField label="Level detail" wide error={err("playingLevelDetail")} source={source("playingLevelDetail")}
          help={countHelp(setup.playingLevelDetail, LETTER_LIMITS.playingLevelDetail, "Optional. Shown in brackets, for example US college, NCAA Division II.")}>
          <Input name="playingLevelDetail" value={setup.playingLevelDetail} placeholder="Optional" onChange={event => onChange({ playingLevelDetail: event.target.value })} />
        </FormField>
        {/* Issue #334 (3.3): from the pre-call page; prints on the letter under the player profile when not blank. */}
        <FormField label="Countries already tried" wide error={err("countriesTried")} source={source("countriesTried")}
          help={countHelp(setup.countriesTried, LETTER_ANSWER_LIMITS.countriesTried, "Optional. Prints on the letter as \u201cCountries you've already tried\u201d.")}>
          <Input name="countriesTried" value={setup.countriesTried} placeholder="Optional" onChange={event => onChange({ countriesTried: event.target.value })} />
        </FormField>
      </div>
      <GoalFields part="goal" setup={setup} errors={errors} onChange={onChange} lines={lines} filled={filled} unrecognisedPurposes={unrecognisedPurposes} />
      {/* Issue #334 (3.4): the player's question is read only and never stored; only the closer's answer prints, under "Your question from the call". */}
      {callQuestion && <Alert tone="info" title="The player asked">{callQuestion}</Alert>}
      <FormField label="Your answer to the player's question" error={err("callAnswer")} wide
        labelAside={`${setup.callAnswer.length}/${LETTER_ANSWER_LIMITS.callAnswer}`}
        help={countHelp(setup.callAnswer, LETTER_ANSWER_LIMITS.callAnswer, "Optional. Prints on the letter under \u201cYour question from the call\u201d. Leave it blank to print nothing.")}>
        <TextareaField bare counter={false} name="callAnswer" rows={3} value={setup.callAnswer} maxLength={LETTER_ANSWER_LIMITS.callAnswer} placeholder="Optional"
          onChange={event => onChange({ callAnswer: event.target.value })} />
      </FormField>
      </FormGroup>
      <FormGroup>
        <GoalFields part="regions" setup={setup} errors={errors} onChange={onChange} lines={lines} filled={filled} unrecognisedRegions={unrecognisedRegions} />
      </FormGroup>
      <FormGroup title="Route & letter copy">
      <FormField label="Letter opening" required wide error={err("letterOpening")}
        labelAside={`${setup.letterOpening.length}/${OPENING_MAX}`}
        help="Written from the goal and the struggles; it opens the letter under Your goal. Read it through and check the grammar of any words typed in the player's words. An edit is kept.">
        <TextareaField bare counter={false} name="letterOpening" rows={5} value={setup.letterOpening} maxLength={OPENING_MAX} placeholder="Choose the move and what it's for first" onChange={event => onChange({ letterOpening: event.target.value })} />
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
        <FormField label="Case study" required wide error={err("caseStudy")} source={source("caseStudy")} help={!setup.route || !setup.package ? "Choose the package and the route first." : choices && choices.length > 1 && !setup.caseStudy ? "Several stories match. Choose one." : undefined}>
          <Dropdown name="caseStudy" options={storyOptions} placeholder="Choose a case study" value={setup.caseStudy} disabled={!choices} onChange={value => { closerStory.current = value; onChange({ caseStudy: value }); }} />
        </FormField>
      </div>
      <div>
        <Checkbox name="routeConfirmed" label="I confirmed the route, target country and case study with the player" checked={setup.routeConfirmed === "yes"}
          aria-invalid={err("routeConfirmed") ? true : undefined} onChange={event => onChange({ routeConfirmed: event.target.checked ? "yes" : "" })} />
        {err("routeConfirmed") && <p className="field-error" role="alert">{err("routeConfirmed")}</p>}
      </div>
      <FormField label="Why this pathway" required wide error={err("pathway")}
        labelAside={`${setup.pathway.length}/${LETTER_LIMITS.pathway}`}
        help="Written from the package and the route. Edit it to fit the player.">
        <TextareaField bare counter={false} name="pathway" rows={3} value={setup.pathway} maxLength={LETTER_LIMITS.pathway} placeholder="Why this pathway fits the player's goal" onChange={event => onChange({ pathway: event.target.value })} />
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
function GoalFields({ part, setup, errors, onChange, lines, filled, unrecognisedPurposes = [], unrecognisedRegions = [] }: { part: "goal" | "regions"; setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; lines?: readonly StruggleLine[]; filled?: ReadonlySet<string>; unrecognisedPurposes?: readonly string[]; unrecognisedRegions?: readonly string[] }) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const source = (key: string) => (filled?.has(key) ? "from application" : undefined);
  const purposes = keyList(setup.goalPurposes), regions = keyList(setup.targetRegions), struggles = keyList(setup.struggles);
  // Issue #199: the active Line library rows in sort order; a struggle already picked stays listed (and ticked) even when its row is now inactive.
  const struggleChoices = lines ? struggleOptions(lines, struggles) : struggles.includes(OTHER) ? KNOWN_STRUGGLES : STRUGGLES;
  const list = (value: string | string[]) => joinKeys(Array.isArray(value) ? value : value ? [value] : []);
  // Issue #371: the goal sits under "Strategy call & goals"; the regions and struggles are their own group.
  if (part === "goal") return (
      <div className="wizard-grid">
        <FormField label="The move" required error={err("goalMove")} help="Goal, part 1: the move the player wants to make." source={source("goalMove")}>
          <Dropdown name="goalMove" options={GOAL_MOVES} placeholder="Choose the move" value={setup.goalMove} onChange={value => onChange({ goalMove: value })} />
        </FormField>
        {setup.goalMove === OTHER && (
          <FormField label="The move, in their words" required error={err("goalMoveOther")} source={source("goalMoveOther")}>
            <Input name="goalMoveOther" value={setup.goalMoveOther} maxLength={OTHER_MAX} onChange={event => onChange({ goalMoveOther: event.target.value })} />
          </FormField>
        )}
        {/* Issue #455: a ListPicker, so a Next Move Purpose off the list shows the same "Unrecognised: pick from the list" note as positions and passports. */}
        <ListPicker label="What it's for" name="goalPurposes" max={MAX_PURPOSES} required options={GOAL_PURPOSES} value={purposes} placeholder="Choose 1 or 2" unrecognised={unrecognisedPurposes}
          help={`Goal, part 2. Choose 1 or ${MAX_PURPOSES}.`} error={err("goalPurposes")} source={source("goalPurposes")} onChange={value => onChange({ goalPurposes: list(value) })} />
        {purposes.includes(OTHER) && (
          <FormField label="What it's for, in their words" required error={err("goalPurposeOther")} source={source("goalPurposeOther")}>
            <Input name="goalPurposeOther" value={setup.goalPurposeOther} maxLength={OTHER_MAX} onChange={event => onChange({ goalPurposeOther: event.target.value })} />
          </FormField>
        )}
      </div>
  );
  return (
    <>
      <CheckboxGroup label="Target regions" name="targetRegions" required columns={4} options={TARGET_REGIONS} value={regions}
        help="Tick at least one." error={err("targetRegions")} source={source("targetRegions")} onChange={(value, checked) => onChange({ targetRegions: toggleKey(setup.targetRegions, value, checked) })} />
      {/* Issue #455 PR 2: the same note the list pickers show for an answer off the list. */}
      {unrecognisedRegions.length > 0 && <Alert tone="warning" title="Unrecognised: pick from the list">Not on the list: {unrecognisedRegions.join(", ")}.</Alert>}
      <CheckboxGroup label="Struggles" name="struggles" columns={3} options={struggleChoices} value={struggles}
        help={`Optional. The letter uses the first ${LETTER_STRUGGLES} in Line library order. For FXP only: the player never sees these labels.`} error={err("struggles")} source={source("struggles")}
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
