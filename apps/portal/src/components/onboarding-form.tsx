"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { flushSync } from "react-dom";
import { Button, Checkbox, DashboardHeader, DatePicker, DraftStatus, Dropdown, EmailLookupField, FormActions, FormField, FormSection, Input, MoneyInput, PhoneField, TextareaField, localIsoDate, startTopLoader } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";
import { CURRENCY_VALUES, DRAFT_KEY, DRAFT_VERSION, FORM_SECTION, PARENT_NAME_MAX, PAYMENT_NOTES_MAX, PAYMENT_PLANS, PAYMENT_SECTION, PROGRAMS, RESPONDENT_ROLES, emptyAnswers, latestPaymentDate, parseDraft, validateAll } from "@/lib/onboarding";
import type { FieldErrors, OnboardingAnswers } from "@/lib/onboarding";
import { contactName } from "@/lib/email-lookup";
import { suggestFields, suggestFillHint, suggestPatch } from "@/lib/contact-suggest";
import type { SuggestField } from "@/lib/contact-suggest";
import { useContactSuggest } from "./use-contact-suggest";
import { PaymentSetupSection } from "./payment-setup-section";
import { LetterSetupSection } from "./letter-setup-section";
import { PathwaySetupSection } from "./pathway-setup-section";
import type { StruggleLine } from "@/lib/line-library";
import { RegistrationPlayerSection } from "./registration-player-section";
import { countryZone, defaultCurrency, isMinor, payerContactPatch, presetExpiryDate } from "@/lib/registration";
import { PACKAGE_PROGRAM, emptySetup, validateSetup } from "@/lib/payment-plan";
import type { PriceRow } from "@/lib/price-book";
import type { SetupAnswers } from "@/lib/payment-plan";
import { PRIVACY_COPY, PRIVACY_PATH } from "@/lib/privacy";
import { DEFAULT_OPEN, allOpen, openForErrors, setAll } from "@/lib/onboarding-sections";
import type { OpenSections, SectionKey } from "@/lib/onboarding-sections";

/** Quick-add chips under the amounts. */
const QUICK_ADD = [100, 500, 1000] as const;
/** The currency a new registration starts in. */
const DEFAULT_CURRENCY = "USD";

/**
 * The onboarding form (Onboard Player): contact details, the optional payment details and consent, validated on submit and sent as one multipart request (the answers, and `from` for a
 * correction). Since plan 0067 it has no payment method and no receipt: the registration is saved as Awaiting payment and the player uploads their receipt from the payment link. A saved registration goes straight to its detail page, where the payment link is sent (plan 0079). Typing in the player's first name, last name or email (the parent's email for a guardian) suggests
 * matching GHL contacts from the search engine copy (plans 0027 and 0034); a pick fills the names and the email.
 */
export function OnboardingForm({ initial, replaces, detailBase = "/closers", newFlow = false, businessToday, book = [], lines, journey }: {
  initial?: OnboardingAnswers;
  /** Issue #371: the journey tracker, shown under the page header and above the form. */ journey?: ReactNode;
  /** The id of the sent-back submission this one corrects (plan 0031). The player uploads a new receipt from a new payment link. */ replaces?: string;
  /** Where the saved registration is opened to send its payment link: `/approvals` for an admin, `/closers` for a closer (plan 0067). */ detailBase?: "/approvals" | "/closers";
  /** Plan 0108: the new payment flow is on. The payment section is the closer setup (package, price, split, expiry, payer) and is sent as `setup`. */ newFlow?: boolean;
  /** Issue #152: today in the business time zone (the strategy call date's default and latest day). */ businessToday?: string;
  /** Issue #174: the signed-in account's Price Book rows (the program and price dropdowns). The server checks the row again. */ book?: readonly PriceRow[];
  /** Issue #199: the Line library rows; the struggle picker offers the active ones. */ lines?: readonly StruggleLine[];
} = {}) {
  // Issue #173: "Player is paying" starts ticked and the offer starts on the 48 hour preset.
  const [setup, setSetup] = useState<SetupAnswers>(() => ({ ...emptySetup(), strategyCallOn: businessToday ?? "", payerIsPlayer: "yes", expiryPreset: "48h" }));
  const [answers, setAnswers] = useState<OnboardingAnswers>(() => initial ?? emptyAnswers());
  const [errors, setErrors] = useState<FieldErrors>({});
  const errorsRef = useRef(errors);
  useEffect(() => { errorsRef.current = errors; });
  const [formError, setFormError] = useState(""), [formLink, setFormLink] = useState(""), [draftStatus, setDraftStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [restored, setRestored] = useState(false), [focusTick, setFocusTick] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // Issue #371: which numbered sections are open (new flow only). Player and Payment setup start open; Expand all opens every one.
  const [open, setOpen] = useState<OpenSections>(DEFAULT_OPEN);
  const expanded = allOpen(open);
  const toggle = (key: SectionKey) => ({ open: open[key], onOpenChange: (value: boolean) => setOpen(current => ({ ...current, [key]: value })) });
  // Set once the registration is saved and the page is leaving: no draft is written again and the button stays busy until the next page loads.
  const saved = useRef(false);

  // Restore a saved draft once, after the first render so server and browser markup match.
  useEffect(() => {
    if (replaces) { setRestored(true); return; } // a correction starts from the sent-back answers, not from the saved draft
    try {
      const draft = parseDraft(localStorage.getItem(DRAFT_KEY));
      if (draft) { setAnswers(draft.answers); setDraftStatus("Your earlier answers were restored from this device."); }
    } catch { /* storage unavailable: carry on without a draft */ }
    // A new registration starts in US dollars with today's payment date (the browser's date); a restored draft keeps its own.
    setAnswers(current => ({ ...current, currency: current.currency || DEFAULT_CURRENCY, paymentDate: current.paymentDate || localIsoDate() }));
    setRestored(true);
  }, []);

  // Autosave a moment after each change. Only answers are kept, and never the consent tick (parseDraft drops it).
  useEffect(() => {
    if (!restored || replaces) return;
    const timer = window.setTimeout(() => {
      if (saved.current) return;
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: DRAFT_VERSION, answers })); }
      catch { setDraftStatus("Saving your answers on this device is unavailable. You can keep going in this tab; refreshing will lose them."); }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [restored, replaces, answers]);

  // Move focus to the first field with a problem (page order) once the error markup is on screen.
  useEffect(() => {
    if (!focusTick) return;
    const frame = requestAnimationFrame(() => {
      // Issue #371: every closed section holding an error opens before focus moves, so no error stays hidden.
      flushSync(() => setOpen(current => openForErrors(current, Object.keys(errorsRef.current))));
      const target = root.current?.querySelector<HTMLElement>('input[aria-invalid="true"]:not([type="hidden"]):not([type="file"]), textarea[aria-invalid="true"], button[aria-invalid="true"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTick]);

  // Suggestions belong to the fields of the contact the respondent is (suggestFields): a player's first name, last name and email, or the parent's email for
  // a guardian. Only text typed in one of them asks (`typing`); a pick, a restored draft or a switch of respondent does not. One request runs at a time.
  const guardian = answers.respondentRole === "guardian", fields = suggestFields(answers.respondentRole);
  const [typing, setTyping] = useState<{ field: SuggestField; text: string } | null>(null);
  const suggest = useContactSuggest(typing && fields.includes(typing.field) && answers[typing.field] === typing.text ? typing : null);
  const suggestFor = (field: SuggestField) => {
    const shown = typing?.field === field;
    return { matches: shown ? suggest.matches.map(contact => ({ id: contact.id, name: contactName(contact), email: contact.email })) : [], searching: shown && suggest.searching, fillHint: suggestFillHint(answers.respondentRole, field, answers) };
  };

  const err = (name: string) => errors[name] ?? "";
  function update(patch: Partial<OnboardingAnswers>) {
    if ("respondentRole" in patch) setTyping(null); // switching the respondent cancels a pending lookup and closes the list
    setAnswers(current => ({ ...current, ...patch }));
    setFormLink("");
    setErrors(current => {
      const next = { ...current };
      for (const key of Object.keys(patch)) for (const existing of Object.keys(next)) if (existing === key || existing.startsWith(key + ".")) delete next[existing];
      return next;
    });
    setFormError("");
  }

  function changeSetup(patch: Partial<SetupAnswers>) {
    setSetup(current => {
      const next = { ...current, ...patch };
      // Issue #173: the currency follows the country until the closer changes it; a preset sets the expiry date in the player's zone; under 18 a parent pays.
      if ("country" in patch && (!current.currency || current.currency === defaultCurrency(current.country))) next.currency = defaultCurrency(next.country);
      if (next.country && next.expiryPreset !== "custom") next.offerExpiresOn = presetExpiryDate(next.expiryPreset, Date.now(), countryZone(next.country)) ?? next.offerExpiresOn;
      if ("dateOfBirth" in patch && isMinor(next.dateOfBirth, businessToday ?? localIsoDate())) { next.payerIsPlayer = "no"; next.payerKind = "parent"; }
      return next;
    });
    // The answers' program follows the package, so the shared answer rules still hold (plan 0108).
    if (patch.package) update({ program: PACKAGE_PROGRAM[patch.package] ?? "" }); else setErrors(current => { const next = { ...current }; for (const key of Object.keys(patch)) delete next[key]; return next; });
  }

  // Typing in a suggesting field changes the answer and asks for suggestions for the new text.
  function type(field: SuggestField, text: string) {
    update({ [field]: text });
    setTyping({ field, text });
  }

  // Choosing a match fills the names it holds and the email, by the plan 0027 rules (suggestPatch). The user can still edit them afterwards.
  function pick(match: EmailMatch) {
    const contact = suggest.matches.find(item => item.id === match.id);
    if (!contact) return;
    setTyping(null);
    update(suggestPatch(answers.respondentRole, contact));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Check the whole form at once; show every problem, then move to the first one on the page.
    const sent = newFlow ? { ...answers, ...payerContactPatch(setup) } : answers;
    const checked = validateAll(sent), checkedSetup = newFlow ? validateSetup(setup, businessToday ?? localIsoDate(), Date.now(), { firstName: answers.firstName, lastName: answers.lastName, email: answers.playerEmail.trim().toLowerCase(), phoneCountry: answers.phoneCountry, whatsappNational: answers.whatsappNational }, book, lines) : undefined;
    if (!checked.ok || (checkedSetup && !checkedSetup.ok)) {
      setErrors({ ...(checked.ok ? {} : checked.errors), ...(checkedSetup && !checkedSetup.ok ? checkedSetup.errors : {}) });
      setFormError("Some answers need attention. Check the highlighted fields.");
      setFocusTick(tick => tick + 1);
      return;
    }
    setErrors({});
    void send();
  }

  async function send() {
    setBusy(true); setFormError(""); setFormLink("");
    try {
      let response: Response;
      // multipart/form-data: the browser sets the content type and boundary itself.
      const body = new FormData();
      body.set("answers", JSON.stringify(newFlow ? { ...answers, ...payerContactPatch(setup) } : answers));
      if (replaces) body.set("from", replaces);
      if (newFlow) body.set("setup", JSON.stringify(setup));
      try { response = await fetch("/api/onboarding", { method: "POST", body }); }
      catch { setFormError("We could not reach the server. Check your connection and try again."); return; }
      const data = await response.json().catch(() => ({})) as { ok?: boolean; id?: string; error?: string; fields?: FieldErrors; duplicate?: { reviewPath?: string } };
      if (response.ok && data.ok) {
        try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
        saved.current = true;
        // Replace, so Back does not return to the form. The API always sends the id; without one the role's list is still a way on.
        startTopLoader();
        location.replace(data.id ? `${detailBase}/${encodeURIComponent(data.id)}` : detailBase === "/approvals" ? "/approvals" : "/closers/players");
        return;
      }
      if (response.status === 401) { setFormError("Your session has ended. Sign in again, then submit."); return; }
      // The same player is already registered (pending or approved): the message names the status and the closer, and an admin also gets the link to that submission.
      if (response.status === 409 && data.duplicate) { setFormError(data.error || "This player is already registered."); setFormLink(data.duplicate.reviewPath ?? ""); return; }
      if (response.status === 403) { setFormError("Only admins and closers can onboard players."); return; }
      if ((response.status === 400 || response.status === 413 || response.status === 415) && data.fields && Object.keys(data.fields).length) { setErrors(data.fields); setFocusTick(tick => tick + 1); }
      setFormError(response.status === 429 ? "Too many submissions this hour. Try again later."
        : response.status === 413 && !data.fields ? "The request is too large."
        : data.error || "The application could not be sent. Try again.");
    } finally {
      if (!saved.current) setBusy(false);
    }
  }

  type TextName = "parentName";
  const text = (name: TextName, label: string, options: { type?: string; placeholder?: string; maxLength?: number; autoComplete?: string; wide?: boolean; required?: boolean; inputMode?: "decimal"; max?: string }) => (
    <FormField label={label} required={options.required ?? true} wide={options.wide} error={err(name)}>
      <Input name={name} type={options.type ?? "text"} value={answers[name]} placeholder={options.placeholder} maxLength={options.maxLength} autoComplete={options.autoComplete} inputMode={options.inputMode} max={options.max}
        onChange={event => update({ [name]: event.target.value })} />
    </FormField>
  );
  // The player's names suggest contacts while the respondent is the player (EmailLookupField as a text field); for a guardian they are plain inputs.
  const nameField = (name: "firstName" | "lastName", label: string, placeholder: string, autoComplete: string) => (
    <FormField label={label} required error={err(name)}>
      {fields.includes(name)
        ? <EmailLookupField type="text" name={name} placeholder={placeholder} maxLength={120} value={answers[name]} onChange={value => type(name, value)} onSelectMatch={pick} {...suggestFor(name)} />
        : <Input name={name} type="text" value={answers[name]} placeholder={placeholder} maxLength={120} autoComplete={autoComplete} onChange={event => update({ [name]: event.target.value })} />}
    </FormField>
  );
  // The emails the suggestions belong to are EmailLookupFields; the other one is a plain email entry.
  const emailField = (name: "playerEmail" | "guardianEmail", label: string, placeholder: string, wide: boolean) => {
    const value = answers[name];
    return (
      <FormField label={label} required error={err(name)} wide={wide}>
        {fields.includes(name)
          ? <EmailLookupField name={name} placeholder={placeholder} maxLength={254} value={value} onChange={next => type(name, next)} onSelectMatch={pick} {...suggestFor(name)} />
          : <Input name={name} type="email" autoComplete="email" placeholder={placeholder} maxLength={254} value={value} onChange={event => update({ [name]: event.target.value })} />}
      </FormField>
    );
  };
  // The amounts use the design system's MoneyInput. Its currency button is the form's only currency choice (no separate Currency field), shared by both amounts.
  const money = (name: "totalPrice" | "amountPaid", label: string, placeholder: string) => (
    <FormField label={label} error={err(name) || (name === "totalPrice" ? err("currency") : undefined)}>
      <MoneyInput name={name} value={answers[name]} placeholder={placeholder} maxLength={16} currency={answers.currency} currencies={CURRENCY_VALUES}
        quickAdd={QUICK_ADD} onCurrencyChange={currency => update({ currency })} onChange={value => update({ [name]: value })} />
    </FormField>
  );
  const choice = (name: "program" | "respondentRole" | "paymentPlan", label: string, options: readonly (string | { value: string; label: string })[], placeholder: string, required = true) => (
    <FormField label={label} required={required} error={err(name)}>
      <Dropdown name={name} options={options} placeholder={placeholder} value={answers[name]} onChange={value => update({ [name]: value })} />
    </FormField>
  );

  return (
    <div ref={root} className="admin-grid onboarding-page">
      <DashboardHeader title="Onboard Player" subtitle="Register a new player, configure payment terms, and prepare their acceptance letter."
        aside={newFlow && <Button type="button" variant="secondary" size="small" icon={expanded ? "collapse-all" : "expand-all"} aria-controls="contact setup pathway letter"
          onClick={() => setOpen(setAll(!expanded))}>{expanded ? "Collapse all sections" : "Expand all sections"}</Button>} />
      {journey}
      {replaces && <h2>Correct Player Onboarding</h2>}
      <form className="form-sections" noValidate onSubmit={submit} aria-label="Player Onboarding">
        {newFlow && <RegistrationPlayerSection {...toggle("player")} answers={answers} setup={setup} errors={errors} onAnswers={update} onSetup={changeSetup} today={businessToday ?? localIsoDate()} />}
        {!newFlow && <FormSection id="contact" card {...FORM_SECTION}>
          <div className="wizard-grid">
            {nameField("firstName", "First name", "Player's first name", "given-name")}
            {nameField("lastName", "Last name", "Player's last name", "family-name")}
            {!newFlow && choice("program", "Program", PROGRAMS, "Select a program")}
            {choice("respondentRole", "Who is the contact: the player or the guardian?", RESPONDENT_ROLES, "Choose Player or Guardian")}
            {emailField("playerEmail", "Player's email address", "player@example.com", false)}
            <PhoneField id="whatsapp" name="whatsapp" label="WhatsApp number" required country={answers.phoneCountry} value={answers.whatsappNational} error={err("whatsappNational")}
              onChange={({ country, national }) => update({ phoneCountry: country, whatsappNational: national })} />
            {guardian && emailField("guardianEmail", "Parent Email Address", "parent@example.com", false)}
            {guardian && text("parentName", "Parent Name", { placeholder: "Parent's full name", maxLength: PARENT_NAME_MAX, autoComplete: "name" })}
          </div>
        </FormSection>}
        {newFlow && <PaymentSetupSection {...toggle("payment")} setup={setup} errors={errors} onChange={changeSetup} book={book} minor={isMinor(setup.dateOfBirth, businessToday ?? localIsoDate())} />}
        {newFlow && <PathwaySetupSection {...toggle("pathway")} setup={setup} errors={errors} onChange={changeSetup} today={businessToday ?? localIsoDate()} book={book} />}
        {newFlow && <LetterSetupSection {...toggle("letter")} setup={setup} errors={errors} onChange={changeSetup} today={businessToday ?? localIsoDate()} lines={lines} />}
        <FormSection id="payment" card {...(newFlow ? { title: "Consent", description: "The player or guardian agrees before the registration is saved." } : PAYMENT_SECTION)}>
          {!newFlow && <><div className="wizard-grid">
            {choice("paymentPlan", "Payment plan", PAYMENT_PLANS, "Full, Split or Custom", false)}
            <FormField label="Payment date" error={err("paymentDate")}>
              <DatePicker name="paymentDate" value={answers.paymentDate} max={latestPaymentDate()} placeholder="Pick the payment date" onChange={value => update({ paymentDate: value })} />
            </FormField>
            {money("totalPrice", "Total program price", "1200.00")}
            {/* For Split and Custom this is the latest payment: it fills GHL's "last payment" fields, not a per-instalment slot. */}
            {money("amountPaid", "Amount paid", "600.00")}
          </div>
          <FormField label="Additional notes" error={err("paymentNotes")} wide>
            <TextareaField bare name="paymentNotes" rows={3} value={answers.paymentNotes} maxLength={PAYMENT_NOTES_MAX} placeholder="Anything about the payment the team should know (goes to the GHL payment note)."
              invalid={Boolean(err("paymentNotes"))} onChange={event => update({ paymentNotes: event.target.value })} />
          </FormField></>}
          <div>
            <Checkbox name="consent" label="The player (or guardian) has agreed to the privacy statement."
              description="FUTXPERFORM uses these details only to review the application and contact the player, and shares them only with the FUTXPERFORM team. If the player is under 18, the guardian must be the one who agrees."
              checked={answers.consent} aria-invalid={err("consent") ? true : undefined} onChange={event => update({ consent: event.target.checked })} />
            {err("consent") && <p className="field-error" role="alert">{err("consent")}</p>}
            {/* Issue #279: the tick's policy. */}
            <p className="field-help"><a className="link" href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">{PRIVACY_COPY.policyLink}</a></p>
          </div>
          {formError && <p className="notice" role="alert">{formError}{formLink && <> <a className="link" href={formLink}>Open it in Approvals</a></>}</p>}
          <FormActions align="start" submitLabel={busy ? "Saving…" : "Save registration"} busy={busy || !restored} />
          <DraftStatus>{draftStatus}</DraftStatus>
        </FormSection>
      </form>
    </div>
  );
}
