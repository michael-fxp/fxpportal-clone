"use client";
import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Button, DashboardHeader, DatePicker, DraftStatus, Dropdown, EmailLookupField, FormActions, FormField, FormSection, Input, MoneyInput, PhoneField, TextareaField, localIsoDate, startTopLoader } from "@fxp/design-system";
import { LazyConfirmModal } from "./lazy-confirm-modal";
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
import type { PlayerTab } from "./registration-player-section";
import type { LeadContext } from "./lead-application-panel";
import type { LeadApplicationSection } from "@/lib/lead-application";
import { LEAD_RESET_PATCH, isMinor, leadCountry } from "@/lib/registration";
import type { LeadPrefill, ParentPrefill } from "@/lib/registration";
import { LeadSession, PARENT_PAYER_KEYS, leadAnswers, leadFilled, leadSetup, nextSetup, parentPayerTagged, phoneDecides, resetLeadAnswers, resetLeadSetup, withFormPhone, withParentPayer } from "@/lib/lead-prefill";
import { PACKAGE_PROGRAM, emptySetup, validateSetup } from "@/lib/payment-plan";
import type { FormFixedPrice, PriceRow } from "@/lib/price-book";
import type { SetupAnswers } from "@/lib/payment-plan";
import { ONBOARDING_TITLE, sectionErrorCount } from "@/lib/onboarding-sections";
import { firstErrorKey, modalOf } from "@/lib/onboarding-modals";
import type { ModalId } from "@/lib/onboarding-modals";
import { onboardingBody, sentAnswers } from "@/lib/onboarding-payload";
import type { ModalControl } from "./edit-modal";

/** Quick-add chips under the amounts. */
const QUICK_ADD = [100, 500, 1000] as const;
/** The currency a new registration starts in. */
const DEFAULT_CURRENCY = "USD";

/** Issue #334 and #455: what a lead pick gives besides the fields: the call question and story, the hints for answers off the lists, and the parent payer (#455 PR 2). */
type LeadExtras = { callQuestion: string; storyPicked: string; purposes: string[]; regions: string[]; parent?: ParentPrefill; parentHints: { email: string[]; phone: string[] }; billingHint: string; countrySource?: LeadPrefill["countrySource"] };
const NO_EXTRAS: LeadExtras = { callQuestion: "", storyPicked: "", purposes: [], regions: [], parentHints: { email: [], phone: [] }, billingHint: "" };

/**
 * The onboarding form (Onboard Player): contact details and the optional payment details, validated on submit and sent as one multipart request (the answers, and `from` for a
 * correction). Since plan 0067 it has no payment method and no receipt: the registration is saved as Awaiting payment and the player uploads their receipt from the payment link. A saved registration goes straight to its detail page, where the payment link is sent (plan 0079). Typing in the player's first name, last name or email (the parent's email for a guardian) suggests
 * matching GHL contacts from the search engine copy (plans 0027 and 0034); a pick fills the names and the email.
 */
export function OnboardingForm({ initial, replaces, prefilled, detailBase = "/closers", newFlow = false, businessToday, book = [], fixedPrices = [], lines, journey }: {
  initial?: OnboardingAnswers;
  /** Issue #371: the journey tracker, shown under the page header and above the form. */ journey?: ReactNode;
  /** The id of the sent-back submission this one corrects (plan 0031). The player uploads a new receipt from a new payment link. */ replaces?: string;
  /** Issue #455 PR 2: the correction's answer keys filled from the contact's parent fields (Parent Name, Parent Email Address), labelled until edited. */ prefilled?: readonly string[];
  /** Where the saved registration is opened to send its payment link: `/approvals` for an admin, `/closers` for a closer (plan 0067). */ detailBase?: "/approvals" | "/closers";
  /** Plan 0108: the new payment flow is on. The payment section is the closer setup (package, price, split, expiry, payer) and is sent as `setup`. */ newFlow?: boolean;
  /** Issue #152: today in the business time zone (the strategy call date's default and latest day). */ businessToday?: string;
  /** Issue #174: the signed-in account's Price Book rows (the program and price dropdowns). The server checks the row again. */ book?: readonly PriceRow[];
  /** Issue #705: the fixed full prices of those rows in the currencies switched to fixed (issue #257), for the price strip. Read only: the server prices the offer. */ fixedPrices?: readonly FormFixedPrice[];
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
  const [confirmClear, setConfirmClear] = useState(false), [resetKey, setResetKey] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // Issue #705: every section is always open. An Edit modal edits the form's own state; opening one keeps a copy of that state, Save keeps the edits and Cancel, Escape or a
  // click outside put the copy back (so derived values go back too).
  const [editing, setEditing] = useState<ModalId | null>(null);
  const snapshot = useRef<{ answers: OnboardingAnswers; setup: SetupAnswers; errors: FieldErrors; filled: ReadonlySet<string>; payerTyped: ReadonlySet<string>; /** Issue #907: the closer changed the player's phone in this modal. */ phoneChanged?: boolean } | null>(null);
  // Set once the registration is saved and the page is leaving: no draft is written again and the button stays busy until the next page loads.
  const saved = useRef(false);
  // Skip the next autosave right after Clear form so clearing does not immediately rewrite an empty draft to localStorage.
  const skipNextSave = useRef(false);
  // Issue #334: one lead pick at a time (stale answers change nothing), the closer's edits while it loads, the fields it filled ("from application") and the pre-call answers
  // shown to the closer only (the call question) or used for the case study (the player's story).
  const [lead] = useState(() => new LeadSession());
  const [filled, setFilled] = useState<ReadonlySet<string>>(() => new Set(prefilled ?? []));
  const [leadExtras, setLeadExtras] = useState<LeadExtras>(NO_EXTRAS);
  // Issue #792: the picked lead's own answers, read only (null without a lead). They stay in this state: never in the answers or the setup, so never in the draft or the submission.
  const [leadContext, setLeadContext] = useState<LeadContext | null>(null);
  const [playerTab, setPlayerTab] = useState<PlayerTab>("confirm");
  // Issue #455 PR 2: the payer fields the closer edited since the lead pick; a parent payer never fills them again.
  const [payerTyped, setPayerTyped] = useState<ReadonlySet<string>>(() => new Set());
  const today = businessToday ?? localIsoDate();
  // The latest committed state, for the modal copy and the error routing (both run from handlers and frames that would otherwise see an older render).
  const current = useRef({ answers, setup, errors, filled, payerTyped });
  useEffect(() => { current.current = { answers, setup, errors, filled, payerTyped }; });
  function openModal(id: ModalId) { if (!snapshot.current) snapshot.current = { ...current.current }; if (id === "player") setPlayerTab("confirm"); setEditing(id); }
  function saveModal() {
    // Issue #907: a country read from the phone follows the phone the closer saves; a residence answer or a country the closer picked stays.
    if (snapshot.current?.phoneChanged && phoneDecides(leadExtras.countrySource) && (filled.has("country") || !setup.country)) {
      const { country, countrySource } = leadCountry("", answers);
      deriveSetup({ country }, { fill: country ? ["country"] : [] });
      setLeadExtras(current => ({ ...current, countrySource }));
    }
    snapshot.current = null; setEditing(null);
  }
  function cancelModal() {
    const copy = snapshot.current;
    snapshot.current = null;
    if (copy) { setAnswers(copy.answers); setSetup(copy.setup); setErrors(copy.errors); setFilled(copy.filled); setPayerTyped(copy.payerTyped); }
    setEditing(null);
  }
  const modal: ModalControl = { editing, onEdit: openModal, onSave: saveModal, onCancel: cancelModal };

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

  // Autosave a moment after each change. Only answers are kept.
  useEffect(() => {
    if (!restored || replaces) return;
    if (skipNextSave.current) { skipNextSave.current = false; return; }
    const timer = window.setTimeout(() => {
      if (saved.current) return;
      try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ version: DRAFT_VERSION, answers })); }
      catch { setDraftStatus("Saving your answers on this device is unavailable. You can keep going in this tab; refreshing will lose them."); }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [restored, replaces, answers]);

  // Move focus to the first field with a problem (page order) once the error markup is on screen. Issue #705: when that field is in an Edit modal (a summary on the page), the
  // modal opens and puts focus on it; a field on the page keeps focus as before.
  useEffect(() => {
    if (!focusTick) return;
    const frame = requestAnimationFrame(() => {
      const first = newFlow ? firstErrorKey(errorsRef.current) : undefined, hidden = first ? modalOf(first, current.current.setup) : undefined;
      if (hidden) { openModal(hidden); return; }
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
  /** Issue #334: a field the closer changes loses its "from application" tag. */
  const unfill = (keys: readonly string[]) => setFilled(current => (keys.some(key => current.has(key)) ? new Set([...current].filter(key => !keys.includes(key))) : current));
  const clearErrors = (keys: readonly string[]) => setErrors(current => {
    const next = { ...current };
    for (const key of keys) for (const existing of Object.keys(next)) if (existing === key || existing.startsWith(key + ".")) delete next[existing];
    return next;
  });
  /** The errors of a refused save, then focus on the first one. Issue #792: an error in the Player section opens "Confirm details", which holds its fields. */
  function showErrors(next: FieldErrors) {
    setErrors(next);
    if (sectionErrorCount(next, "player")) setPlayerTab("confirm");
    setFocusTick(tick => tick + 1);
  }
  function update(patch: Partial<OnboardingAnswers>) {
    // Issue #334: the closer's own edit, kept from a lead that is still loading.
    lead.userEdit(Object.keys(patch)); unfill(Object.keys(patch));
    if (snapshot.current && ("phoneCountry" in patch || "whatsappNational" in patch)) snapshot.current.phoneChanged = true;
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

  // Issue #173: the currency follows the country until the closer changes it; a preset sets the expiry date in the player's zone; under 18 a parent pays (lib/lead-prefill.ts).
  function changeSetup(patch: Partial<SetupAnswers>) {
    // Issue #334: the closer's own edit, kept from a lead that is still loading; it drops the field's "from application" tag.
    lead.userEdit(Object.keys(patch)); unfill(Object.keys(patch));
    // Issue #455 PR 2: a payer field the closer edits is theirs; a switch to a parent payer (chosen, or a minor date of birth) fills only the empty, never edited fields.
    const edited = PARENT_PAYER_KEYS.filter(key => key in patch), typed = edited.length ? new Set([...payerTyped, ...edited]) : payerTyped;
    if (edited.length) setPayerTyped(typed);
    setSetup(current => withParentPayer(nextSetup(current, patch, { nowMs: Date.now(), today }), leadExtras.parent, typed));
    // The answers' program follows the package, so the shared answer rules still hold (plan 0108).
    if (patch.package) update({ program: PACKAGE_PROGRAM[patch.package] ?? "" }); else setErrors(current => { const next = { ...current }; for (const key of Object.keys(patch)) delete next[key]; return next; });
  }
  /**
   * Issue #334: a value the form works out itself (route, pathway, letter opening, case study, a cleaned list). It never overwrites what the closer changed while
   * the lead loaded. `hard` always applies (an invalid case study replaced);
   * `fill` marks the keys as filled from the lead.
   */
  function deriveSetup(patch: Partial<SetupAnswers>, options: { hard?: Partial<SetupAnswers>; fill?: readonly string[] } = {}) {
    const kept = { ...lead.keep(patch), ...options.hard } as Partial<SetupAnswers>;
    setSetup(current => nextSetup(current, kept, { nowMs: Date.now(), today, protect: lead.edited }));
    // The keys written here are tagged when `fill` names them, and lose the tag otherwise (a case study the player's story no longer picks).
    if (options.fill) setFilled(current => {
      const next = new Set(current);
      for (const key of Object.keys(kept)) if (options.fill!.includes(key)) next.add(key); else next.delete(key);
      return next;
    });
  }

  /**
   * Issue #334: a lead pick. The form is cleared first (every lead field, the derived letter fields, the currency, the VAT answer, the expiry and the payer), so lead B never
   * keeps lead A's values, also after a restored draft. The answer of an earlier pick, or one after "Not this lead", changes nothing. Null when stale.
   */
  async function pickLead(contact: { id: string; firstName?: string; lastName?: string; email?: string }): Promise<{ filled: boolean; unmapped: LeadPrefill["unmapped"] } | null> {
    const turn = lead.pick();
    resetLead(contact.id);
    let prefill: LeadPrefill | undefined, application: LeadApplicationSection[] | undefined;
    try {
      const response = await fetch(`/api/onboarding/contacts/lead?id=${encodeURIComponent(contact.id)}&regions=target`, { headers: { accept: "application/json" } });
      if (response.ok) ({ lead: prefill, application } = (await response.json()) as { lead?: LeadPrefill; application?: LeadApplicationSection[] });
    } catch { prefill = undefined; }
    if (!lead.current(turn)) return null;
    const source = withFormPhone<Partial<LeadPrefill> & { id: string }>(prefill ?? { id: contact.id, firstName: contact.firstName, lastName: contact.lastName, email: contact.email }, current.current.answers, lead);
    const keys = leadFilled(source, lead), nowMs = Date.now();
    setAnswers(current => leadAnswers(current, source, lead));
    setSetup(current => withParentPayer(leadSetup(current, source, lead, { nowMs, today }), prefill?.parent, lead.edited));
    setFilled(new Set(keys));
    setLeadExtras({ callQuestion: prefill?.callQuestion ?? "", storyPicked: prefill?.storyPicked ?? "", purposes: prefill?.unmapped?.purposes ?? [], regions: prefill?.unmapped?.regions ?? [],
      parent: prefill?.parent, parentHints: { email: prefill?.unmapped?.parentEmail ?? [], phone: prefill?.unmapped?.parentPhone ?? [] }, billingHint: prefill?.billingHint ?? "", countrySource: source.countrySource });
    setLeadContext(application ? { state: "ready", sections: application } : { state: "failed" });
    // The payer fields edited while the lead loaded stay the closer's.
    setPayerTyped(new Set(PARENT_PAYER_KEYS.filter(key => lead.edited.has(key))));
    lead.finish(turn);
    return { filled: !!prefill, unmapped: { positions: prefill?.unmapped?.positions ?? [], passports: prefill?.unmapped?.passports ?? [] } };
  }
  /** Issue #334: "Not this lead": the lead and everything it filled is cleared; a pick still loading is dropped. */
  function clearLead() { lead.clear(); resetLead(""); }
  function resetLead(leadContactId: string) {
    setAnswers(resetLeadAnswers);
    setSetup(current => resetLeadSetup(current, today, leadContactId));
    setFilled(new Set()); setLeadExtras(NO_EXTRAS); setPayerTyped(new Set());
    setLeadContext(leadContactId ? { state: "loading" } : null); setPlayerTab("confirm");
    clearErrors([...Object.keys(LEAD_RESET_PATCH.answers), ...Object.keys(LEAD_RESET_PATCH.setup), "strategyCallOn", "leadContactId"]);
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
    const checked = validateAll(sentAnswers(answers, setup, newFlow)), checkedSetup = newFlow ? validateSetup(setup, businessToday ?? localIsoDate(), Date.now(), { firstName: answers.firstName, lastName: answers.lastName, email: answers.playerEmail.trim().toLowerCase(), phoneCountry: answers.phoneCountry, whatsappNational: answers.whatsappNational }, book, lines) : undefined;
    if (!checked.ok || (checkedSetup && !checkedSetup.ok)) {
      showErrors({ ...(checked.ok ? {} : checked.errors), ...(checkedSetup && !checkedSetup.ok ? checkedSetup.errors : {}) });
      setFormError("Some answers need attention. Check the highlighted fields.");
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
      const body = onboardingBody({ answers, setup, newFlow, replaces });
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
      if ((response.status === 400 || response.status === 413 || response.status === 415) && data.fields && Object.keys(data.fields).length) showErrors(data.fields);
      setFormError(response.status === 429 ? "Too many submissions this hour. Try again later."
        : response.status === 413 && !data.fields ? "The request is too large."
        : data.error || "The application could not be sent. Try again.");
    } finally {
      if (!saved.current) setBusy(false);
    }
  }

  type TextName = "parentName";
  const text = (name: TextName, label: string, options: { type?: string; placeholder?: string; maxLength?: number; autoComplete?: string; wide?: boolean; required?: boolean; inputMode?: "decimal"; max?: string }) => (
    <FormField label={label} required={options.required ?? true} wide={options.wide} error={err(name)} source={filled.has(name) ? "from application" : undefined}>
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
      <FormField label={label} required error={err(name)} wide={wide} source={filled.has(name) ? "from application" : undefined}>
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

  /** Reset every field on the form and clear any draft saved in localStorage (after user confirmation). */
  function clearForm() {
    lead.clear();
    skipNextSave.current = true;
    setAnswers(replaces ? emptyAnswers() : { ...emptyAnswers(), currency: DEFAULT_CURRENCY, paymentDate: localIsoDate() });
    setSetup({ ...emptySetup(), strategyCallOn: businessToday ?? "", payerIsPlayer: "yes", expiryPreset: "48h" });
    setErrors({});
    setFormError("");
    setFormLink("");
    setDraftStatus("");
    setFilled(new Set());
    setLeadExtras(NO_EXTRAS); setPayerTyped(new Set());
    setLeadContext(null); setPlayerTab("confirm");
    setTyping(null);
    snapshot.current = null; setEditing(null);
    setResetKey(value => value + 1);
    if (!replaces) {
      try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ }
    }
    setConfirmClear(false);
  }

  // The save row: under the payment details on a correction, below the last card in the closer setup.
  const actions = (
    <>
      <FormActions align="start" divided submitLabel={busy ? "Saving…" : "Save registration"} busy={busy || !restored}
        aside={<><DraftStatus>{draftStatus}</DraftStatus><Button type="button" variant="clear" size="small" disabled={busy} onClick={() => setConfirmClear(true)}>Clear form</Button></>} />
      {formError && <p className="notice" role="alert">{formError}{formLink && <> <a className="link" href={formLink}>Open it in Approvals</a></>}</p>}
    </>
  );

  return (
    <div ref={root} className="admin-grid onboarding-page">
      <DashboardHeader {...ONBOARDING_TITLE} />
      {journey}
      {replaces && <h2>Correct Player Onboarding</h2>}
      <form className="form-sections" noValidate onSubmit={submit} aria-label="Player Onboarding">
        {newFlow && <RegistrationPlayerSection key={`player-${resetKey}`} modal={modal} answers={answers} setup={setup} errors={errors} onAnswers={update} onSetup={changeSetup} onDerived={deriveSetup} today={today}
          filled={filled} countrySource={leadExtras.countrySource} onPickLead={pickLead} onClearLead={clearLead} leadContext={leadContext} tab={playerTab} onTab={setPlayerTab} />}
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
        {newFlow && <PaymentSetupSection modal={modal} setup={setup} errors={errors} onChange={changeSetup} book={book} minor={isMinor(setup.dateOfBirth, businessToday ?? localIsoDate())}
          payerSource={key => (parentPayerTagged(setup, leadExtras.parent, payerTyped, key) ? "from application" : undefined)} parentHints={leadExtras.parentHints} billingHint={leadExtras.billingHint} />}
        {newFlow && <PathwaySetupSection modal={modal} setup={setup} errors={errors} onChange={changeSetup} today={businessToday ?? localIsoDate()} book={book} fixedPrices={fixedPrices} />}
        {newFlow && <LetterSetupSection key={`letter-${resetKey}`} modal={modal} setup={setup} errors={errors} onChange={changeSetup} onDerived={deriveSetup} today={today} lines={lines} filled={filled}
          callQuestion={leadExtras.callQuestion} storyPicked={leadExtras.storyPicked} unrecognisedPurposes={leadExtras.purposes} unrecognisedRegions={leadExtras.regions} />}
        {newFlow ? <div>{actions}</div> : <FormSection id="payment" card {...PAYMENT_SECTION}>
          <div className="wizard-grid">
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
          </FormField>
          {actions}
        </FormSection>}
      </form>
      {confirmClear && (
        <LazyConfirmModal open tone="danger" title="Clear form?" confirmLabel="Clear form"
          description={replaces ? "This resets every field on this page." : "This resets every field on this page and removes any draft saved on this device."}
          onConfirm={clearForm} onClose={() => setConfirmClear(false)} />
      )}
    </div>
  );
}
