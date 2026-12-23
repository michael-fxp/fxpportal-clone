import { z } from "zod";
import { COUNTRIES, PAYMENT_ONLY } from "./payment-plan";
import { emailOk } from "./onboarding";
import { countryCode } from "./field-lists";
import type { PrefillSlot } from "./prefill-sources";
import { ADDRESS_LIMITS } from "./billing";
import type { BillingDetails } from "./billing";

/**
 * Invoice details, the VAT state and the invoice statuses of the new payment flow (issue #176). Pure: no database, no clock, no React. Shared by the screen, the API, the
 * invoice job and the tests.
 */

/* ---------- VAT state per offer ---------- */

/** The 27 EU member states (ISO 3166-1 alpha-2). Outermost regions with their own ISO code are not in it; the accountant confirms the rule (JAY). */
export const EU_COUNTRIES = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"] as const;
export const isEuCountry = (iso: string | null | undefined) => !!iso && (EU_COUNTRIES as readonly string[]).includes(iso.trim().toUpperCase());
/** SQL list of the EU codes, for `upper(country) IN ${EU_SQL}`. */
export const EU_SQL = `(${EU_COUNTRIES.map(code => `'${code}'`).join(", ")})`;

export type VatState = "none" | "potential";
/** The closer's answer about the player's permanent home (issue #194, `payment_plans.eu_home`). */
export type EuHome = "yes" | "no" | "not_sure";
/**
 * The VAT state of an offer. Potential VAT when the permanent home is in the EU, the answer is "Not sure", or the billing country is in the EU; else No VAT (automatic).
 * The system never applies VAT on its own: a Potential VAT offer waits for the VAT reviewer's tick, and the price never changes.
 *
 * `euHome` is the closer's "Is the permanent home in the EU?" answer. With an answer, "no" ignores the offer's country and only an EU billing country moves the offer to
 * Potential VAT. Older plans without an answer (NULL) fall back to the offer's country.
 */
export function vatState(input: { country: string | null | undefined; billingCountry?: string | null; euHome?: EuHome | null }): VatState {
  if (isEuCountry(input.billingCountry)) return "potential";
  if (input.euHome === "yes" || input.euHome === "not_sure") return "potential";
  if (input.euHome === "no") return "none";
  return isEuCountry(input.country) ? "potential" : "none";
}
export const VAT_STATE_LABEL: Record<VatState, string> = { none: "No VAT", potential: "Potential VAT" };
export const VAT_DECISIONS = [{ value: "vat", label: "VAT" }, { value: "no_vat", label: "No VAT" }] as const;
export type VatDecision = typeof VAT_DECISIONS[number]["value"];
export const vatDecisionLabel = (value: string | null) => VAT_DECISIONS.find(item => item.value === value)?.label ?? "Not decided";
export const vatDecisionSchema = z.strictObject({ decision: z.enum(["vat", "no_vat"], { message: "Choose VAT or No VAT." }) });

/* ---------- Invoice details (the compulsory screen) ---------- */

export const INVOICE_SCREEN_TITLE = "Generate your Confirmed Payment Invoice";
/** The required tick, verbatim (issue #176). */
export const INVOICE_CONFIRM_TEXT = "I confirm these details are accurate and can be used on my invoice and for legal and tax records.";
export const INVOICE_SUBMIT_LABEL = "Generate my invoice";
export const INVOICE_INTRO = "Your invoice goes to the email below once we confirm your payment. Use the details of the person or company paying. They cannot be changed here after you send them.";
/**
 * Issue #285: the copy while ZOHO_BOOKS_ENABLED is off. The details are still collected, but no invoice is made now, so nothing promises an invoice now or by email.
 * With the switch on, the copy above is unchanged.
 */
export const INVOICE_OFF_SCREEN_TITLE = "Your invoice details";
export const INVOICE_OFF_SUBMIT_LABEL = "Save my invoice details";
export const INVOICE_OFF_INTRO = "FXP will send your invoice. Use the details of the person or company paying. They cannot be changed here after you send them.";
/** The invoice screen copy for the switch state. */
export const invoiceScreenCopy = (invoicing: boolean) => invoicing
  ? { title: INVOICE_SCREEN_TITLE, intro: INVOICE_INTRO, submit: INVOICE_SUBMIT_LABEL }
  : { title: INVOICE_OFF_SCREEN_TITLE, intro: INVOICE_OFF_INTRO, submit: INVOICE_OFF_SUBMIT_LABEL };
/** Issue #285: the staff Invoices card with no invoice yet, for the switch state. */
export const STAFF_NO_INVOICE_ON = "No invoice yet. One is made for each confirmed receipt: the first payment at Funds received, a second payment when it is recorded.";
/**
 * Issue #285: the staff Invite parent line (issue #270) for the switch state: with invoicing off it does not promise the parent invoices. Issue #605: a linked parent uses the portal for
 * their child as the player does, named as the guardian on what they do; group chats, the player's password and account deletion stay with the player.
 */
export const parentInviteLine = (invoicing: boolean) =>
  `The parent gets their own login and uses the portal for their child, as the player does: payments, profile, CV, footage, opportunities, check-ins and messages, with the Acceptance Letter${invoicing ? " and invoices" : ""}. What they do is logged under their own name as Guardian. Group chats, the player password and account deletion stay with the player.`;
export const STAFF_NO_INVOICE_OFF = "Invoicing is off. No invoice is made for a receipt; the player's invoice details are still collected.";
/** The gate's marker: the layout shows the screen in place of any page (there is no page at this address). */
export const INVOICE_DETAILS_GATE = "/player/invoice-details";

const required = (label: string, max: number) => z.string({ message: `Enter your ${label}.` }).trim().min(1, `Enter your ${label}.`).max(max, `Keep this under ${max} characters.`);
export const invoiceDetailsSchema = z.strictObject({
  legalName: required("full legal name", 200),
  street: required("street address", 300),
  city: required("city", 120),
  postcode: required("postcode", 30),
  country: z.string({ message: "Choose your country." }).trim().transform(value => value.toUpperCase()).refine(value => COUNTRIES.some(country => country.value === value), "Choose your country."),
  email: z.string({ message: "Enter the email for your invoice." }).trim().toLowerCase().refine(emailOk, "Enter a valid email for your invoice."),
  confirm: z.literal(true, { message: "Tick the box to confirm your details." }),
  /** Issue #442: the Terms of Service version ticked on this screen. Sent only when the terms are not accepted yet (a payment matched before any proof was sent). */
  terms: z.string().max(100).optional(),
});
export type InvoiceDetailsInput = z.input<typeof invoiceDetailsSchema>;
export type InvoiceDetails = z.output<typeof invoiceDetailsSchema>;
/** The address fields the portal can fill on the invoice screen, and where a filled value came from (issue #686). */
export type InvoiceField = "street" | "city" | "postcode" | "country";
/** `call`: the closer's Billing details (issue #686). `application`: the player's GHL contact (issue #455). */
export type InvoiceSource = "call" | "application";
/** The label each filled field shows until the payer edits it. */
export const INVOICE_SOURCE_LABEL: Readonly<Record<InvoiceSource, string>> = { call: "from your call", application: "from application" };
/**
 * What the screen shows first: the legal name and email from the registration and payer data (Q14), the offer's country. The tick is never prefilled.
 * Issue #455 PR 4 and #686: `street`, `city`, `postcode` and `country` filled by `invoiceFill`; `sources` names the source of each filled field (its label), `countryHint` is set when
 * Parent Country of Residence was not a country on the list.
 */
export type InvoicePrefill = {
  legalName: string; email: string; country: string; termsNeeded?: boolean; street?: string; city?: string; postcode?: string;
  sources?: Partial<Record<InvoiceField, InvoiceSource>>; countryHint?: boolean;
};
/** Issue #686: the line above the short summary, shown when every field is already filled. */
export const INVOICE_SUMMARY_NOTE = "We filled in your details. Check them, then tick the box. Click Edit to change any of them.";
/** The note under Country when Parent Country of Residence could not be read as a country. */
export const INVOICE_COUNTRY_HINT = "Unrecognised: pick from the list";

/** The GHL values the invoice screen can use, as read (trimmed text): the contact's standard address and Parent Country of Residence. */
export type InvoiceGhlValues = { street: string; city: string; postcode: string; parentCountry: string };
type InvoiceAddressField = keyof typeof ADDRESS_LIMITS;
const INVOICE_ADDRESS_FIELDS = Object.keys(ADDRESS_LIMITS) as InvoiceAddressField[];
const INVOICE_GHL_SLOTS = { street: "invoiceStreet", city: "invoiceCity", postcode: "invoicePostcode" } as const satisfies Record<InvoiceAddressField, PrefillSlot>;

/**
 * Issue #686 (with #455 PR 4), pure: the D1 prefill with the address and country filled in source order, and the GHL slots whose value broke the screen's rules (`prefill_invalid`, names only).
 * - Country: the closer's billing country, else (parent payer) Parent Country of Residence when it is a country on the list, else the offer's country. An unreadable Parent Country of
 *   Residence keeps the offer's country and sets the hint.
 * - Street, city, postcode, each on its own: the closer's entry wins; else the player's GHL address when the payer lives there. The payer's country is the closer's billing country,
 *   else (parent) Parent Country of Residence. Known: the player's address only when it is the offer's country, for a player or a parent payer. Not known: a player payer gets it; a
 *   parent payer only when the player is under 18 (O1). Someone else, or an unreadable parent country, gets no GHL address.
 * - `ghl` is null when GHL and its D1 copy could not be read: the closer's entry still fills. Only empty fields fill; a GHL value over the field's limit is left out (and logged), never cut.
 */
export function invoiceFill(prefill: InvoicePrefill, input: { payerKind: string | null; billing: BillingDetails | null; ghl: InvoiceGhlValues | null; playerMinor: boolean }): { prefill: InvoicePrefill; invalid: PrefillSlot[] } {
  const { payerKind, billing, ghl } = input, playerCountry = prefill.country;
  const next: InvoicePrefill = { ...prefill }, sources: Partial<Record<InvoiceField, InvoiceSource>> = { ...prefill.sources }, invalid: PrefillSlot[] = [];
  // The payer's country as far as it is known: an ISO code, "" (not known), or null (Parent Country of Residence could not be read).
  let payerCountry: string | null = "";
  if (billing?.country) { next.country = billing.country; sources.country = "call"; payerCountry = billing.country; }
  else if (payerKind === "parent" && ghl?.parentCountry.trim()) {
    const iso = countryCode(ghl.parentCountry).toUpperCase();
    if (COUNTRIES.some(country => country.value === iso)) { next.country = iso; sources.country = "application"; payerCountry = iso; }
    else { next.countryHint = true; invalid.push("parentCountry"); payerCountry = null; }
  }
  // A known payer country other than the player's means another address, for a player payer too (the closer typed only a country abroad).
  const livesAtPlayerAddress = (payerKind === "player" || payerKind === "parent") && payerCountry !== null
    && (payerCountry ? payerCountry === playerCountry : payerKind === "player" || input.playerMinor);
  for (const field of INVOICE_ADDRESS_FIELDS) {
    if (next[field]) continue;
    if (billing?.[field]) { next[field] = billing[field]; sources[field] = "call"; continue; }
    const value = livesAtPlayerAddress && ghl ? ghl[field].replace(/\s+/g, " ").trim() : "";
    if (!value) continue;
    if (value.length > ADDRESS_LIMITS[field]) { invalid.push(INVOICE_GHL_SLOTS[field]); continue; }
    next[field] = value; sources[field] = "application";
  }
  return { prefill: Object.keys(sources).length ? { ...next, sources } : next, invalid };
}

const knownDetailsSchema = invoiceDetailsSchema.omit({ confirm: true, terms: true });
/** Issue #686: every field is filled and passes the screen's rules, so the payer sees the short summary (still with the confirm tick) instead of the full form. */
export const invoiceComplete = (prefill: InvoicePrefill) => !prefill.countryHint
  && knownDetailsSchema.safeParse({ legalName: prefill.legalName, street: prefill.street ?? "", city: prefill.city ?? "", postcode: prefill.postcode ?? "", country: prefill.country, email: prefill.email }).success;
/** Issue #442: the extra tick when the payment arrived before any proof (an Airwallex deposit matched by its reference), so the Terms of Service were never accepted. */
export const INVOICE_TERMS_TEXT = "I agree to the Terms of Service.";
export const INVOICE_TERMS_REQUIRED = "Tick the box to agree to the Terms of Service.";

/**
 * The gate after the payment (issue #176): a new-flow registration at Proof uploaded or Funds received without invoice details sees only the invoice screen.
 * Card players reach Funds received without Proof uploaded, so they meet the screen at their next sign-in after staff record the funds.
 */
export const INVOICE_GATE_STATUSES: readonly string[] = ["proof_uploaded", "funds_received"];
export const needsInvoiceDetails = (record: { flowVersion: number; status: string; invoiceDetails: boolean }) =>
  record.flowVersion === 2 && INVOICE_GATE_STATUSES.includes(record.status) && !record.invoiceDetails;
/**
 * Issue #366 (R2 §6.4, replacing the #176 rule): the CV and footage steps open at Proof uploaded once the invoice details are in (Funds received with the details opens them too),
 * so the player works on both while the payment is checked. Staff still wait for the funds to approve the CV or send the footage to an editor (`server/held-players.ts`).
 * Before the payment is sent (Awaiting payment, card requested or card link sent), including after a rejected proof, the steps are closed: what the player saved stays, nothing new is
 * sent. Old-flow records are never locked here.
 */
export const workOpen = (record: { flowVersion: number; status: string; invoiceDetails: boolean }) =>
  record.flowVersion !== 2 || (INVOICE_GATE_STATUSES.includes(record.status) ? record.invoiceDetails : !(PAYMENT_ONLY as readonly string[]).includes(record.status));
/** Issue #366: the label of a staff action (CV Review Approve, footage Send to editor) that waits for the first funds to be confirmed. */
export const WAITING_FOR_FUNDS = "Waiting for funds";
export const WORK_LOCKED_MESSAGE = "This step opens once your payment proof and your invoice details are sent.";

/* ---------- Invoice statuses ---------- */

export const INVOICE_STATUSES = ["waiting_details", "waiting_vat", "ready", "issuing", "issued", "failed", "void_pending"] as const;
export type InvoiceStatus = typeof INVOICE_STATUSES[number];
export const INVOICE_STATUS_LABEL: Record<InvoiceStatus, string> = {
  waiting_details: "Waiting for invoice details", waiting_vat: "Waiting for the VAT decision", ready: "Ready to issue", issuing: "Issuing", issued: "Issued", failed: "Failed, retrying",
  void_pending: "Void in Zoho Books",
};
export const invoiceStatusLabel = (value: string) => (INVOICE_STATUSES as readonly string[]).includes(value) ? INVOICE_STATUS_LABEL[value as InvoiceStatus] : value;
/** The stored PDF of one invoice in PORTAL_FILES. */
export const invoicePdfKey = (submissionId: string, paymentId: string) => `invoices/${submissionId}/${paymentId}.pdf`;
export const invoiceFileName = (invoiceNumber: string | null) => `FUTXPERFORM-Invoice${invoiceNumber ? `-${invoiceNumber.replace(/[^A-Za-z0-9-]/g, "")}` : ""}.pdf`;
