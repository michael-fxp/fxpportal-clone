"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Button, Checkbox, ConfirmationPanel, DraftStatus, Dropdown, EmailLookupField, FormActions, FormField, FormSection, Input, PaymentChannelField, PhoneField, TextareaField, UploadDropzone } from "@fxp/design-system";
import type { EmailMatch } from "@fxp/design-system";
import { CURRENCIES, DRAFT_KEY, DRAFT_VERSION, FORM_SECTION, MAX_RECEIPT_BYTES, PARENT_NAME_MAX, PAYMENT_CHANNELS, PAYMENT_NOTES_MAX, PAYMENT_PLANS, PAYMENT_SECTION, PROGRAMS, RECEIPT_ACCEPT, RECEIPT_HELP, RECEIPT_MESSAGES, RECEIPT_TYPE_LABEL, RESPONDENT_ROLES, checkReceipt, checkReceiptMeta, emptyAnswers, latestPaymentDate, parseDraft, validateAll } from "@/lib/onboarding";
import type { FieldErrors, OnboardingAnswers } from "@/lib/onboarding";
import { contactName } from "@/lib/email-lookup";
import { suggestFields, suggestFillHint, suggestPatch } from "@/lib/contact-suggest";
import type { SuggestField } from "@/lib/contact-suggest";
import { useContactSuggest } from "./use-contact-suggest";

/**
 * The admin onboarding form (Players → Onboarding Player): payment method, contact details, payment receipt, the optional payment details and consent,
 * validated on submit and sent as one multipart request. Typing in the player's first name, last name or email (the parent's email for a guardian) suggests
 * matching GHL contacts from the search engine copy (plans 0027 and 0034); a pick fills the names and the email.
 */
export function OnboardingForm({ initial, replaces, back = { href: "/closers", label: "Back to Closer Dashboard" } }: { initial?: OnboardingAnswers; /** Where the confirmation of a correction sends the user back to (plan 0065: Players for admins). */ back?: { href: string; label: string }; /** The id of the sent-back submission this one corrects (plan 0031). The receipt has to be chosen again. */ replaces?: string } = {}) {
  const [answers, setAnswers] = useState<OnboardingAnswers>(() => initial ?? emptyAnswers());
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState(""), [formLink, setFormLink] = useState(""), [draftStatus, setDraftStatus] = useState("");
  const [busy, setBusy] = useState(false), [reference, setReference] = useState("");
  // The receipt is a File, so it is never part of the draft: after a refresh it has to be chosen again.
  const [receipt, setReceipt] = useState<File | undefined>();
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

  // A chosen file is checked as the server will: the dropzone has already checked type and size; name, type and size are looked at again here.
  function chooseReceipt(files: File[]) {
    const file = files[0];
    setFormError("");
    const meta = file ? checkReceiptMeta(file) : undefined;
    setErrors(current => {
      const next = { ...current };
      delete next.receipt;
      return meta && !meta.ok ? { ...next, receipt: meta.message } : next;
    });
    setReceipt(file && meta?.ok ? file : undefined);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    // Check the whole form at once; show every problem, then move to the first one on the page.
    const checked = validateAll(answers);
    const problems: FieldErrors = checked.ok ? {} : { ...checked.errors };
    // The receipt: required, and the file's first bytes must match its type (a renamed file is caught here, as on the server).
    if (!receipt) problems.receipt = RECEIPT_MESSAGES.missing;
    else {
      const head = new Uint8Array(await receipt.slice(0, 16).arrayBuffer().catch(() => new ArrayBuffer(0)));
      const result = checkReceipt(receipt, head);
      if (!result.ok) problems.receipt = result.message;
    }
    if (Object.keys(problems).length) {
      // Page order is what the focus effect uses, so the receipt problem is shown with the others and the first of them gets focus.
      setErrors(problems);
      setFormError("Some answers need attention. Check the highlighted fields.");
      setFocusTick(tick => tick + 1);
      return;
    }
    setErrors({});
    await send();
  }

  async function send() {
    setBusy(true); setFormError(""); setFormLink("");
    try {
      let response: Response;
      // multipart/form-data: the browser sets the content type and boundary itself.
      const body = new FormData();
      body.set("answers", JSON.stringify(answers));
      if (receipt) body.set("receipt", receipt, receipt.name);
      if (replaces) body.set("from", replaces);
      try { response = await fetch("/api/onboarding", { method: "POST", body }); }
      catch { setFormError("We could not reach the server. Check your connection and try again."); return; }
      const data = await response.json().catch(() => ({})) as { ok?: boolean; reference?: string; error?: string; fields?: FieldErrors; duplicate?: { reviewPath?: string } };
      if (response.ok && data.ok) {
        try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
        setReference(data.reference ?? ""); setReceipt(undefined); setSubmittedFor({ name: answers.firstName, email: answers.playerEmail }); setAnswers(emptyAnswers());
        return;
      }
      if (response.status === 401) { setFormError("Your session has ended. Sign in again, then submit."); return; }
      // The same player is already registered (pending or approved): the message names the status and the closer, and an admin also gets the link to that submission.
      if (response.status === 409 && data.duplicate) { setFormError(data.error || "This player is already registered."); setFormLink(data.duplicate.reviewPath ?? ""); return; }
      if (response.status === 403) { setFormError("Only admins and closers can onboard players."); return; }
      if ((response.status === 400 || response.status === 413 || response.status === 415) && data.fields && Object.keys(data.fields).length) { setErrors(data.fields); setFocusTick(tick => tick + 1); }
      setFormError(response.status === 429 ? "Too many submissions this hour. Try again later."
        : response.status === 413 && !data.fields ? "The files are too large. Choose a receipt up to 10 MB."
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
      <div ref={root}><h2 className="sr-only">Player Onboarding</h2><ConfirmationPanel status="Pending Approval" title="Sent for review" reference={reference} referenceLabel="Reference"
        description={`${submittedFor.name ? submittedFor.name + "'s" : "The player's"} registration is Pending Approval in Approvals. The player is not added to Players until the approver approves it.`}>
        <h3 className="mini-heading">What happens next</h3>
        <p>The approver reviews the submission{submittedFor.email ? <> for <strong>{submittedFor.email}</strong></> : ""} in Approvals. You can enter another player now.</p>
        {replaces
          ? <a className="btn" href={back.href}>{back.label}</a>
          : <Button type="button" onClick={() => { setReference(""); setSubmittedFor({ name: "", email: "" }); }}>Onboard another player</Button>}
      </ConfirmationPanel></div>
    );
  }

  return (
    <div ref={root}>
      <form className="form-card" noValidate onSubmit={submit} aria-label="Player Onboarding">
        <FormSection id="contact" {...FORM_SECTION}>
          <div className="wizard-grid">
            <PaymentChannelField id="payment-channel" name="paymentChannel" channels={PAYMENT_CHANNELS} label="Payment method" placeholder="Select a payment method" required
              unselectedHint="Choose a payment method first" value={answers.paymentChannel} error={err("paymentChannel")} onChange={value => update({ paymentChannel: value })} />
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
          <div className="wizard-field wide">
            <UploadDropzone id="receipt" label="Payment receipt *" accept={RECEIPT_ACCEPT} typeLabel={RECEIPT_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES}
              prompt="Drag your receipt here, or choose a file" help="PDF, PNG, JPG or WebP · Up to 10 MB" value={receipt ? [receipt] : []} onChange={chooseReceipt} error={err("receipt")} />
            <p className="field-help">{RECEIPT_HELP}</p>
          </div>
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
          <FormActions submitLabel={busy ? "Submitting…" : "Submit for Admin Approval"} busy={busy || !restored} />
          <DraftStatus>{draftStatus}</DraftStatus>
        </FormSection>
      </form>
    </div>
  );
}
