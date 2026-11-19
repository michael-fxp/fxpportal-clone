"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Checkbox, DatePicker, Dropdown, FormField, FormSection, Input, TextareaField } from "@fxp/design-system";
import { DEFAULT_PATHWAY, LETTER_LIMITS, NO_CASE_STUDY, ROUTES, zoneOptions } from "@/lib/letter-fields";
import type { SetupAnswers } from "@/lib/payment-plan";
import { emailOk } from "@/lib/onboarding";

export const LETTER_SECTION = { title: "Acceptance Letter", description: "What the player told you on the strategy call. It goes into their Acceptance Letter as written." } as const;
type Choice = { id: string; name: string; text: string; match: boolean };

/**
 * Issue #152: the letter fields of the closer setup. Strategy call date (today by default), the player's goal, where they are now (looked up from GHL by the player's email and
 * confirmed, or typed), the target, what the first move must achieve, why this pathway (seeded from the package default), the route and the case study (the allowed choices for
 * the route and package, from the server). The offer's time and zone sit with the expiry date in the payment setup. The server checks everything again.
 */
export function LetterSetupSection({ setup, errors, onChange, playerEmail, today }: { setup: SetupAnswers; errors: Record<string, string>; onChange: (patch: Partial<SetupAnswers>) => void; playerEmail: string; today: string }) {
  const err = (name: keyof SetupAnswers) => errors[name] ?? "";
  const [lookup, setLookup] = useState<"idle" | "searching" | "found" | "none">("idle");
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const latest = useRef(""), change = useRef(onChange);
  useEffect(() => { change.current = onChange; });

  // Row 7: the key is the current normalized player email. A new email clears the confirmed level and starts a new lookup; a late answer for an older email is ignored.
  const email = playerEmail.trim().toLowerCase();
  useEffect(() => {
    latest.current = email;
    change.current({ playingLevel: "", playingLevelConfirmed: "" });
    if (!emailOk(email)) { setLookup("idle"); return; }
    setLookup("searching");
    const timer = window.setTimeout(async () => {
      let level = "";
      try {
        const response = await fetch(`/api/onboarding/playing-level?email=${encodeURIComponent(email)}`, { headers: { accept: "application/json" } });
        if (response.ok) level = String(((await response.json()) as { level?: unknown }).level ?? "").trim();
      } catch { level = ""; }
      if (latest.current !== email) return;
      setLookup(level ? "found" : "none");
      if (level) change.current({ playingLevel: level, playingLevelConfirmed: "" });
    }, 500);
    return () => window.clearTimeout(timer);
  }, [email]);

  // Row 10: the package default seeds the text while it is empty or still another package's default.
  useEffect(() => {
    const fallback = DEFAULT_PATHWAY[setup.package] ?? "";
    if (fallback && (!setup.pathway || Object.values(DEFAULT_PATHWAY).includes(setup.pathway)) && setup.pathway !== fallback) change.current({ pathway: fallback });
  }, [setup.package, setup.pathway]);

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
  const levelHelp = lookup === "searching" ? "Looking up the level from the application…" : lookup === "found" ? "From the player's application. Confirm it with the player, or change it."
    : lookup === "none" ? "Not found in the application. Enter the level the player gave you." : "Enter the player's email first to look it up, or type the level.";
  const text = (name: "letterGoal" | "targetLevel" | "firstMove", label: string, placeholder: string, help?: string) => (
    <FormField label={label} required error={err(name)} help={help}>
      <Input name={name} value={setup[name]} maxLength={LETTER_LIMITS[name]} placeholder={placeholder} onChange={event => onChange({ [name]: event.target.value })} />
    </FormField>
  );
  return (
    <FormSection id="letter" {...LETTER_SECTION}>
      <div className="wizard-grid">
        <FormField label="Strategy call date" required error={err("strategyCallOn")}>
          <DatePicker name="strategyCallOn" value={setup.strategyCallOn} max={today} placeholder="Date of the call" onChange={value => onChange({ strategyCallOn: value })} />
        </FormField>
        {text("letterGoal", "Player's goal", "In the player's words", "Shown in quotes under Your goal.")}
        <FormField label="Where the player is now" required error={err("playingLevel")} help={levelHelp}>
          <Input name="playingLevel" value={setup.playingLevel} maxLength={LETTER_LIMITS.playingLevel} placeholder="For example Semi pro lower" onChange={event => onChange({ playingLevel: event.target.value, playingLevelConfirmed: "" })} />
        </FormField>
        <FormField label="Level detail" error={err("playingLevelDetail")} help="Optional. Shown in brackets, for example US college, NCAA Division II.">
          <Input name="playingLevelDetail" value={setup.playingLevelDetail} maxLength={LETTER_LIMITS.playingLevelDetail} placeholder="Optional" onChange={event => onChange({ playingLevelDetail: event.target.value })} />
        </FormField>
      </div>
      <div>
        <Checkbox name="playingLevelConfirmed" label="I confirmed this level with the player" description="Required: the looked-up level, or the one you typed, is what the player told you."
          checked={setup.playingLevelConfirmed === "yes"} aria-invalid={err("playingLevelConfirmed") ? true : undefined} onChange={event => onChange({ playingLevelConfirmed: event.target.checked ? "yes" : "" })} />
        {err("playingLevelConfirmed") && <p className="field-error" role="alert">{err("playingLevelConfirmed")}</p>}
      </div>
      <div className="wizard-grid">
        {text("targetLevel", "Target for the first move", "Level and region")}
        {text("firstMove", "What the first move must achieve", "One line")}
      </div>
      <FormField label="Why this pathway" required error={err("pathway")} help="Starts from the package's text. Edit it to fit the player.">
        <TextareaField bare name="pathway" rows={3} value={setup.pathway} maxLength={LETTER_LIMITS.pathway} placeholder="Why this pathway fits the player's goal" onChange={event => onChange({ pathway: event.target.value })} />
      </FormField>
      <div className="wizard-grid">
        <FormField label="Route" required error={err("route")}>
          <Dropdown name="route" options={ROUTES} placeholder="Choose the route" value={setup.route} onChange={value => onChange({ route: value })} />
        </FormField>
        <FormField label="Case study" required error={err("caseStudy")} help={!setup.route || !setup.package ? "Choose the package and the route first." : choices && choices.length > 1 && !setup.caseStudy ? "Several stories match. Choose one." : undefined}>
          <Dropdown name="caseStudy" options={storyOptions} placeholder="Choose a case study" value={setup.caseStudy} disabled={!choices} onChange={value => onChange({ caseStudy: value })} />
        </FormField>
      </div>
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
