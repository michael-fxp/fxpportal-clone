"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Checkbox, ConfirmationPanel, DraftStatus, Dropdown, EmailLookupField, FormActions, FormField, FormSection, Input, PhoneField, TextareaField } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";
import { CURRENCIES, DRAFT_KEY, DRAFT_VERSION, FORM_SECTION, PARENT_NAME_MAX, PAYMENT_NOTES_MAX, PAYMENT_PLANS, PAYMENT_SECTION, PROGRAMS, RESPONDENT_ROLES, emptyAnswers, latestPaymentDate, parseDraft, validateAll } from "@/lib/onboarding";
import type { FieldErrors, OnboardingAnswers } from "@/lib/onboarding";
import { contactName } from "@/lib/email-lookup";
import { suggestFields, suggestFillHint, suggestPatch } from "@/lib/contact-suggest";
import type { SuggestField } from "@/lib/contact-suggest";
import { useContactSuggest } from "./use-contact-suggest";

/**
 * The onboarding form (Onboard Player): contact details, the optional payment details and consent, validated on submit and sent as one multipart request (the answers, and `from` for a
 * correction). Since plan 0067 it has no payment method and no receipt: the registration is saved as Awaiting payment and the player uploads their receipt from the payment link. Typing in the player's first name, last name or email (the parent's email for a guardian) suggests
 * matching GHL contacts from the search engine copy (plans 0027 and 0034); a pick fills the names and the email.
 */
export function OnboardingForm({ initial, replaces, back = { href: "/closers", label: "Back to Closer Dashboard" }, detailBase = "/closers" }: {
  initial?: OnboardingAnswers; /** Where the confirmation of a correction sends the user back to (plan 0065: Players for admins). */ back?: { href: string; label: string };
  /** The id of the sent-back submission this one corrects (plan 0031). The player uploads a new receipt from a new payment link. */ replaces?: string;
  /** Where the saved registration is opened to send its payment link: `/approvals` for an admin, `/closers` for a closer (plan 0067). */ detailBase?: "/approvals" | "/closers";
} = {}) {
  const [answers, setAnswers] = useState<OnboardingAnswers>(() => initial ?? emptyAnswers());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState(""), [formLink, setFormLink] = useState(""), [draftStatus, setDraftStatus] = useState("");
  const [busy, setBusy] = useState(false), [reference, setReference] = useState(""), [savedId, setSavedId] = useState("");
  const [restored, setRestored] = useState(false), [focusTick, setFocusTick] = useState(0);
  // Who the last submission was for, shown in the confirmation after the form has been cleared.
  const [submittedFor, setSubmittedFor] = useState({ name: "", email: "" });
  const root = useRef<HTMLDivElement>(null);

  // Restore a saved draft once, after the first render so server and browser markup match.
  useEffect(() => {
    if (replaces) { setRestored(true); return; } // a correction starts from the sent-back answers, not from the saved draft
    try {
      const draft = parseDraft(localStorage.getItem(DRAFT_KEY));
      if (draft) { setAnswers(draft.answers); setDraftStatus("Your earlier answers were restored from this device."); }
    } catch { /* storage unavailable: carry on without a draft */ }
    setRestored(true);
  }, []);

  // Autosave a moment after each change. Only answers are kept, and never the consent tick (parseDraft drops it).
  useEffect(() => {
    if (!restored || reference || replaces) return;
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: DRAFT_VERSION, answers })); }
      catch { setDraftStatus("Saving your answers on this device is unavailable. You can keep going in this tab; refreshing will lose them."); }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [restored, reference, replaces, answers]);

  // Move focus to the first field with a problem (page order) once the error markup is on screen.
  useEffect(() => {
    if (!focusTick) return;
    const frame = requestAnimationFrame(() => {
      const target = root.current?.querySelector<HTMLElement>('input[aria-invalid="true"]:not([type="hidden"]):not([type="file"]), textarea[aria-invalid="true"], button[aria-invalid="true"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [focusTick]);

  // After a successful submission the confirmation replaces the form: start at its top and announce it.
  useEffect(() => {
    if (!reference) return;
    window.scrollTo({ top: 0 });
    document.getElementById("confirmation-title")?.focus({ preventScroll: true });
  }, [reference]);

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
    const checked = validateAll(answers);
    if (!checked.ok) {
      setErrors(checked.errors);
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
      body.set("answers", JSON.stringify(answers));
      if (replaces) body.set("from", replaces);
      try { response = await fetch("/api/onboarding", { method: "POST", body }); }
      catch { setFormError("We could not reach the server. Check your connection and try again."); return; }
      const data = await response.json().catch(() => ({})) as { ok?: boolean; reference?: string; id?: string; error?: string; fields?: FieldErrors; duplicate?: { reviewPath?: string } };
      if (response.ok && data.ok) {
        try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
        setReference(data.reference ?? ""); setSavedId(data.id ?? ""); setSubmittedFor({ name: answers.firstName, email: answers.playerEmail }); setAnswers(emptyAnswers());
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
      setBusy(false);
    }
  }

  type TextName = "parentName" | "totalPrice" | "amountPaid" | "paymentDate";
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
  const choice = (name: "program" | "respondentRole" | "paymentPlan" | "currency", label: string, options: readonly (string | { value: string; label: string })[], placeholder: string, required = true) => (
    <FormField label={label} required={required} error={err(name)}>
      <Dropdown name={name} options={options} placeholder={placeholder} value={answers[name]} onChange={value => update({ [name]: value })} />
    </FormField>
  );

  if (reference) {
    return (
      <div ref={root}><h2 className="sr-only">Player Onboarding</h2><ConfirmationPanel status="Awaiting payment" title="Saved, awaiting payment" reference={reference} referenceLabel="Reference"
        description={`${submittedFor.name ? submittedFor.name + "'s" : "The player's"} registration is saved as Awaiting payment. Send the player a payment link so they can pay and upload their own receipt; it then goes to Approvals.`}>
        <h3 className="mini-heading">What happens next</h3>
        <p>{detailBase === "/approvals" ? "Open the registration in Approvals" : "Open the player"} and choose Send payment link{submittedFor.email ? <> to email <strong>{submittedFor.email}</strong></> : ""}. The approver reviews it once the receipt is in. The player is not added to Players until it is approved.</p>
        {savedId && <p><a className="btn" href={`${detailBase}/${encodeURIComponent(savedId)}`}>Send the payment link</a></p>}
        {replaces
          ? <a className="btn btn-outline" href={back.href}>{back.label}</a>
          : <Button type="button" variant="outline" onClick={() => { setReference(""); setSavedId(""); setSubmittedFor({ name: "", email: "" }); }}>Onboard another player</Button>}
      </ConfirmationPanel></div>
    );
  }

  return (
    <div ref={root}>
      <form className="form-card" noValidate onSubmit={submit} aria-label="Player Onboarding">
        <FormSection id="contact" {...FORM_SECTION}>
          <div className="wizard-grid">
            {nameField("firstName", "First name", "Player's first name", "given-name")}
            {nameField("lastName", "Last name", "Player's last name", "family-name")}
            {choice("program", "Program", PROGRAMS, "Select a program")}
            {choice("respondentRole", "Who is the contact: the player or the guardian?", RESPONDENT_ROLES, "Choose Player or Guardian")}
            {emailField("playerEmail", "Player's email address", "player@example.com", !guardian)}
            {guardian && emailField("guardianEmail", "Parent Email Address", "parent@example.com", false)}
            {guardian && text("parentName", "Parent Name", { placeholder: "Parent's full name", maxLength: PARENT_NAME_MAX, autoComplete: "name", wide: true })}
          </div>
          <PhoneField id="whatsapp" name="whatsapp" label="WhatsApp number" required country={answers.phoneCountry} value={answers.whatsappNational} error={err("whatsappNational")}
            onChange={({ country, national }) => update({ phoneCountry: country, whatsappNational: national })} />
        </FormSection>
        <FormSection id="payment" {...PAYMENT_SECTION}>
          <div className="wizard-grid">
            {choice("paymentPlan", "Payment plan", PAYMENT_PLANS, "Full, Split or Custom", false)}
            {choice("currency", "Currency", CURRENCIES, "Select a currency", false)}
            {text("totalPrice", "Total program price", { placeholder: "1200.00", maxLength: 16, inputMode: "decimal", required: false })}
            {/* For Split and Custom this is the latest payment: it fills GHL's "last payment" fields, not a per-instalment slot. */}
            {text("amountPaid", "Amount paid", { placeholder: "600.00", maxLength: 16, inputMode: "decimal", required: false })}
            {text("paymentDate", "Payment date", { type: "date", max: latestPaymentDate(), required: false, wide: true })}
          </div>
          <FormField label="Additional notes" error={err("paymentNotes")} wide>
            <TextareaField bare name="paymentNotes" rows={3} value={answers.paymentNotes} maxLength={PAYMENT_NOTES_MAX} placeholder="Anything about the payment the team should know (goes to the GHL payment note)."
              invalid={Boolean(err("paymentNotes"))} onChange={event => update({ paymentNotes: event.target.value })} />
          </FormField>
          <div>
            <Checkbox name="consent" label="The player (or guardian) has agreed to the privacy statement."
              description="FutXPerform uses these details only to review the application and contact the player, and shares them only with the FutXPerform team. If the player is under 18, the guardian must be the one who agrees."
              checked={answers.consent} aria-invalid={err("consent") ? true : undefined} onChange={event => update({ consent: event.target.checked })} />
            {err("consent") && <p className="field-error" role="alert">{err("consent")}</p>}
          </div>
          {formError && <p className="notice" role="alert">{formError}{formLink && <> <a className="link" href={formLink}>Open it in Approvals</a></>}</p>}
          <FormActions align="start" submitLabel={busy ? "Saving…" : "Save registration"} busy={busy || !restored} />
          <DraftStatus>{draftStatus}</DraftStatus>
        </FormSection>
      </form>
    </div>
  );
}
