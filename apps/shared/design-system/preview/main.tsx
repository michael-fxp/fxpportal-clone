/// <reference types="vite/client" />
import { DataTableDemo } from "./data-table-demo";
import { ShellDemo } from "./shell-demo";
import { SearchDemo } from "./search-demo";
import { ModalDemo } from "./modal-demo";
import { TooltipDemo } from "./tooltip-demo";
import { ReviewDemo } from "./review-demo";
import { AccordionDemo } from "./accordion-demo";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/index.css";
import "./page.css";
import {
  ThemeProvider, ThemeSelector, ThemeToggle, themePreference, THEME_COOKIE, Button, buttonClass, ChoiceGroup, ChecklistRow, Checkbox, CompoundField, ConfirmationPanel, ContextCard, Dropdown, Field, FormActions, FormField, FormSection, GuideDialog, Icon, PaymentChannelField, PhoneField, RepeatableRows,
  ReviewCard, SelectionDropdown, TextareaField, UploadDropzone, Wizard, WizardProgress,
} from "@fxp/design-system";
import { FXP_POSITION_OPTIONS } from "./onboarding-fixtures";
import { KpiBrochure, ChartBrochure, MapBrochure, ProjectsBrochure, KanbanBrochure, TabsBrochure, ProfileBrochure } from "./brochure-dashboard";
import { BrochureToc } from "./brochure-toc";
import { RailBrochure, LayoutBrochure, DeliveryBrochure, ControlsBrochure, FilesBrochure, StatesBrochure } from "./brochure-dashboard-lists";

const palette = [
  ["Page background", "#F5F6F8"], ["Card surface", "#FFFFFF"], ["Primary text", "#17191C"], ["Border", "#D8DFEB"],
  ["Action gold", "#CDA249"], ["Accent text", "#916B1A"], ["Secondary text", "#667085"], ["Error", "#B42336"],
];
const stepNames = ["Onboarding", "Signup", "Player details", "Football profile", "Club history", "Playing profile", "CV / media", "Additional details", "Review"];
const paymentChannels = [
  { value: "zoho", label: "Zoho", icon: "zoho", url: "https://www.zoho.com/" }, { value: "shopify", label: "Shopify", icon: "shopify", url: "https://www.shopify.com/" },
  { value: "wise", label: "Wise", icon: "wise", url: "https://wise.com/" }, { value: "revolut", label: "Revolut", icon: "revolut", url: "https://www.revolut.com/" },
  { value: "airwallex", label: "Airwallex", icon: "airwallex", url: "https://www.airwallex.com/" }, { value: "bank_transfer", label: "Bank transfer", icon: "bank" },
];
const dropdownExamples: { name: string; label: string; options: string[]; value?: string; required?: boolean; placeholder?: string; help?: string; disabled?: boolean }[] = [
  { name: "example_language", label: "Language", options: ["English", "French", "Spanish", "Tagalog / Filipino"], value: "English", required: true },
  { name: "example_proficiency", label: "Proficiency", options: ["Native", "Fluent", "Conversational", "Basic"], value: "Fluent", required: true },
  { name: "example_empty", label: "Playing level", options: ["Professional", "Semi-professional", "Amateur", "Academy / youth"], placeholder: "Choose your level" },
  { name: "example_disabled", label: "Unavailable", options: ["Staff review pending"], value: "Staff review pending", help: "Disabled until the previous step is complete.", disabled: true },
];
const checkboxExamples = [
  { name: "example-unattached", label: "Currently unattached", description: "You are not registered with a club.", defaultChecked: true },
  { name: "example-no-clubs", label: "No previous clubs", description: "Skip club history if you have none to add." },
  { name: "example-reference", label: "Permission to share references", description: "Your references have agreed to be contacted.", defaultChecked: true },
  { name: "example-accuracy", label: "Details confirmed", description: "You have checked that your information is accurate." },
  { name: "example-disabled-checked", label: "Selected · disabled", description: "This selection cannot be changed.", defaultChecked: true, disabled: true },
  { name: "example-disabled-empty", label: "Unselected · disabled", description: "This option is currently unavailable.", disabled: true },
];

function Section({ title, id, children, caption }: { title: string; id: string; children: React.ReactNode; caption?: string }) {
  return (
    <section className="ds-section" aria-labelledby={id}>
      <h2 id={id} className="section-title" tabIndex={-1}>{title}</h2>
      {children}
      {caption && <p className="palette-caption">{caption}</p>}
    </section>
  );
}

function ButtonSpecimen() {
  const sizes: ("small" | "medium" | "large")[] = ["small", "medium", "large"];
  return (
    <div className="specimen">
      <div className="button-grid">
        <span className="column-label">Primary</span><span className="column-label">Secondary</span><span className="column-label">Destructive</span><span className="column-label">Clear</span>
        {sizes.flatMap(size => (["primary", "secondary", "destructive", "clear"] as const).map(variant => <Button key={size + variant} size={size} variant={variant}>Button</Button>))}
        {(["primary", "secondary", "destructive", "clear"] as const).map(variant => <Button key={variant + "-icon"} variant={variant} icon="check">With icon</Button>)}
      </div>
      <div className="state-line">
        <span>Hover</span><Button className="is-hover">Button</Button>
        <span>Pressed</span><Button className="is-pressed">Button</Button>
        <span>Disabled</span><Button disabled>Button</Button>
        <span>Loading</span><Button loading>Button</Button>
        <span>Theme switch</span><ThemeToggle />
      </div>
    </div>
  );
}

function PositionExamples() {
  const [primary, setPrimary] = useState("CM"), [secondary, setSecondary] = useState<string[]>(["CDM"]);
  return (
    <div className="dropdown-examples">
      <SelectionDropdown id="example-primary" label="Primary Position" options={FXP_POSITION_OPTIONS} required help="Choose one primary position."
        value={primary} onChange={value => { setPrimary(value as string); setSecondary(list => list.filter(item => item !== value)); }} />
      <SelectionDropdown id="example-secondary" label="Secondary Position" options={FXP_POSITION_OPTIONS} multiple maxSelections={3} help="Choose up to 3 other positions (optional)."
        disabledValues={[primary]} value={secondary} onChange={value => setSecondary(value as string[])} />
    </div>
  );
}

type ClubRow = { name: string; years: string };
const wizardSteps = [
  { title: "Player details", description: "Tell us about the player." },
  { title: "Club history", description: "Your journey so far. No experience to add? That is fine." },
  { title: "Review", description: "Check your information before sending it for review." },
];

/** Interactive Wizard: Continue validates the step (the date is required on step 1), Back and the stops navigate, and the last step shows the submit label. */
function WizardExample() {
  const [step, setStep] = useState(0), [completed, setCompleted] = useState(-1);
  const [birth, setBirth] = useState(""), [birthError, setBirthError] = useState(""), [status, setStatus] = useState(""), [message, setMessage] = useState("");
  const [clubs, setClubs] = useState<ClubRow[]>([{ name: "", years: "" }, { name: "Example FC", years: "2022–2024" }]);
  function next() {
    if (step === 0 && !birth) { setBirthError("Enter the player’s date of birth."); setMessage("Enter the player’s date of birth."); return; }
    setMessage(""); setBirthError("");
    if (step === wizardSteps.length - 1) { setMessage("Submitted (example only: nothing is sent)."); return; }
    setCompleted(value => Math.max(value, step)); setStep(step + 1);
  }
  return (
    <Wizard steps={wizardSteps} step={step} completed={completed} onNavigate={setStep} onBack={() => { setMessage(""); setStep(step - 1); }} onContinue={next}
      onSaveDraft={() => setStatus("Draft saved on this device.")} draftStatus={status} error={message} submitLabel="Submit application">
      {step === 0 && (
        <div className="wizard-grid">
          <FormField label="Date of birth" required error={birthError}><input type="date" name="birth" value={birth} onChange={event => { setBirth(event.target.value); setBirthError(""); }} /></FormField>
          <FormField label="Country" required><Dropdown name="country" options={["Spain", "France", "Germany"]} placeholder="Select a country" /></FormField>
          <FormField label="Short bio" markOptional wide help="A line or two about your game."><TextareaField maxLength={2500} /></FormField>
        </div>
      )}
      {step === 1 && (
        <RepeatableRows label="Club" items={clubs} onChange={setClubs} max={4} createItem={() => ({ name: "", years: "" })}
          renderFields={(club, index, update) => (<>
            <FormField label="Club name" markOptional><input name={"club" + index} value={club.name} onChange={event => update({ name: event.target.value })} /></FormField>
            <FormField label="Years played" markOptional><input name={"years" + index} value={club.years} placeholder="2022–2024" onChange={event => update({ years: event.target.value })} /></FormField>
          </>)} />
      )}
      {step === 2 && <ReviewCard title="Player details" rows={[["Birth date", birth], ["Clubs", clubs.map(club => club.name).filter(Boolean).join(", ")]]} onEdit={() => setStep(0)} />}
    </Wizard>
  );
}

/** Single-page form: titled sections in one card and one submit button. Submitting with an empty name shows the inline error; nothing is sent. */
function FormSectionExample() {
  const [name, setName] = useState(""), [error, setError] = useState(""), [message, setMessage] = useState("");
  return (
    <form className="form-card" noValidate onSubmit={event => { event.preventDefault(); if (!name.trim()) { setError("Enter the player’s name."); setMessage(""); return; } setError(""); setMessage("Submitted (example only: nothing is sent)."); }}>
      <FormSection id="example-contact" title="Contact" description="Who is applying and how the team can reach you.">
        <div className="wizard-grid">
          <FormField label="Player name" required error={error}><input name="example_name" value={name} onChange={event => { setName(event.target.value); setError(""); }} /></FormField>
          <FormField label="Country" required><Dropdown name="example_country" options={["Spain", "France", "Germany"]} placeholder="Select a country" /></FormField>
        </div>
      </FormSection>
      <FormSection id="example-profile" title="Playing profile" description="Describe your game in your own words.">
        <FormField label="Strongest qualities" markOptional wide><TextareaField maxLength={2500} /></FormField>
      </FormSection>
      <FormSection id="example-confirm" title="Confirm and submit" description="Check that everything is right, then send your application.">
        <Checkbox name="example_accuracy" label="I have checked my details and believe they are accurate." />
        {message && <p className="notice" role="status">{message}</p>}
        <FormActions submitLabel="Submit application" onSaveDraft={() => setMessage("Draft saved on this device.")} />
      </FormSection>
    </form>
  );
}

/** Payment channel picker: provider logos in the dropdown and an Open button that stays disabled until a provider with a website is chosen. */
function PaymentChannelExample() {
  const [value, setValue] = useState("");
  return <PaymentChannelField id="example-payment-channel" name="example_payment_channel" channels={paymentChannels} value={value} onChange={setValue} help="Pick Wise to enable the button; Bank transfer has no website." wide={false} />;
}

function CardsExample() {
  const [guide, setGuide] = useState(false);
  return (
    <div>
      <ContextCard welcome title="Welcome to FUTXPERFORM" action={<Button type="button" variant="secondary" onClick={() => setGuide(true)}>View Guide</Button>}>
        <p>Read the guide to learn what happens next.</p>
      </ContextCard>
      <ReviewCard title="Player details" rows={[["Birth date", "2008-04-02"], ["Country", "Spain"], ["Passport", ""]]} onEdit={() => {}} />
      <ChecklistRow number={1} title="Welcome PDF" description="Read the onboarding guide, then acknowledge it." status="Awaiting guide" />
      <ChecklistRow number={2} title="CV" description="Staff approve the final accessible file." status="Staff review" />
      <ConfirmationPanel title="Application received" reference="FXP-1A2B3C4D" referenceLabel="Your reference" description="Your application is pending review. Keep this reference if you need to contact the team." />
      <GuideDialog open={guide} onClose={() => setGuide(false)} />
    </div>
  );
}

/** Storybook builds into preview/dist/storybook, so the static page links to it relatively. In `pnpm run preview` it is the Storybook dev server on port 6006. */
function StorybookSection() {
  const href = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:6006/` : "storybook/index.html";
  return (
    <section className="ds-section" id="storybook" tabIndex={-1}>
      <h2 className="section-title" id="storybook-title" tabIndex={-1}>Storybook</h2>
      <p className="palette-caption">Every component on this page, and the dashboard set, as isolated stories. Each story has its controls, Light, Dark and System themes from the toolbar, an accessibility panel and interaction checks where a story has them.</p>
      <p><a className={buttonClass({ variant: "secondary" })} href={href}>Open Storybook</a></p>
    </section>
  );
}

function App() {
  const [channel, setChannel] = useState("");
  return (
    <div className="page brochure-page">
      <div className="brochure-layout">
        <BrochureToc />
      <main className="brochure-main">
        <StorybookSection />
        <section className="ds-section" id="data-table" tabIndex={-1}><h2 className="section-title" id="data-table-title" tabIndex={-1}>Data table</h2><DataTableDemo /></section>
        <section className="ds-section" id="search" tabIndex={-1}><h2 className="section-title" id="search-title" tabIndex={-1}>Search</h2><SearchDemo /></section>
        <section className="ds-section" id="modal" tabIndex={-1}><h2 className="section-title" id="modal-title" tabIndex={-1}>Modal</h2><ModalDemo /></section>
        <section className="ds-section" id="tooltip" tabIndex={-1}><h2 className="section-title" id="tooltip-title" tabIndex={-1}>Tooltip</h2><TooltipDemo /></section>
        <section className="ds-section" id="accordion" tabIndex={-1}><h2 className="section-title" id="accordion-title" tabIndex={-1}>Accordion</h2><AccordionDemo /></section>
        <section className="ds-section" id="app-shell" tabIndex={-1}><h2 className="section-title" id="app-shell-title" tabIndex={-1}>App shell: sidebar and dashboard</h2><ShellDemo /></section>
        <section className="ds-section" id="review-approvals" tabIndex={-1}><h2 className="section-title" id="review-approvals-title" tabIndex={-1}>Review and approvals</h2><ReviewDemo /></section>
        <KpiBrochure />
        <ChartBrochure />
        <MapBrochure />
        <ProjectsBrochure />
        <KanbanBrochure />
        <TabsBrochure />
        <ProfileBrochure />
        <RailBrochure />
        <LayoutBrochure />
        <DeliveryBrochure />
        <ControlsBrochure />
        <FilesBrochure />
        <StatesBrochure />
        <section id="panel-design" tabIndex={-1}>
          <div className="intro ds-header">
            <div style={{ maxWidth: 200 }}><ThemeSelector /></div>
            <div><div className="eyebrow">Component library</div><h1>Design system</h1></div>
            <p>Light surfaces, slate text and warm gold accents. The onboarding wizard uses these same tokens and components.</p>
          </div>

          <Section id="palette-title" title="Light color palette" caption="Shared light-mode tokens for forms, menus, review cards and progress. Gold action buttons use dark text for readability.">
            <div className="palette-grid">
              {palette.map(([name, hex]) => (
                <div className="palette-card" key={name}><div className="palette-color" style={{ background: hex }} /><div className="palette-info"><strong>{name}</strong><code>{hex}</code></div></div>
              ))}
            </div>
          </Section>

          <Section id="progress-title" title="Wizard / Progress counter" caption="Progress title and step count above a bar; numbered circles with labels below. Completed, current and upcoming states. Scroll horizontally on small screens.">
            <div className="specimen ds-progress-sample"><WizardProgress steps={stepNames} step={2} completed={1} readOnly /></div>
            <div className="specimen ds-progress-sample"><WizardProgress steps={stepNames} step={2} completed={1} readOnly showHeader={false} id="wizard-progress-stops" /></div>
            <p className="palette-caption">Second specimen: <code>showHeader=false</code> (on Wizard: <code>showProgressHeader=false</code>) leaves only the numbered stops. The current step stays available to assistive technology through aria-current and a visually hidden “Step 3 of 9” line.</p>
          </Section>

          <Section id="button-title" title="Button"><ButtonSpecimen /></Section>

          <Section id="dropdown-title" title="Dropdown / Single select">
            <div className="specimen">
              <div className="dropdown-examples">
                {dropdownExamples.map(({ name, label, options, value, required, placeholder, help, disabled }) => (
                  <FormField key={name} label={label} required={required} markOptional help={help}>
                    <Dropdown id={"onboard-" + name} name={name} options={options} defaultValue={value} disabled={disabled} required={required} placeholder={placeholder || "Select an option"} />
                  </FormField>
                ))}
              </div>
              <div className="dropdown-examples">
                <FormField label="With option icons" markOptional help="An option can carry an icon (any node): left of the label in the list and in the trigger.">
                  <Dropdown id="onboard-icons" name="example_icons" defaultValue="mail" placeholder="Select a channel" options={[
                    { value: "mail", label: "Email", icon: <Icon name="mail" size={18} /> }, { value: "chat", label: "Messages", icon: <Icon name="messages" size={18} /> }, { value: "globe", label: "Website", icon: <Icon name="globe" size={18} /> },
                  ]} />
                </FormField>
                <PaymentChannelExample />
              </div>
              <p className="palette-caption">Shared with every onboarding dropdown, including Language and Proficiency. The chevron stays vertically centered, 16 px from the right edge, with space reserved for long values. Rounded custom menus support arrow keys, type-to-select, Enter and Escape on desktop and mobile.</p>
            </div>
          </Section>

          <Section id="selection-dropdown-title" title="Dropdown / Radio & checkbox selection">
            <div className="specimen">
              <PositionExamples />
              <p className="palette-caption">Single-choice radio menu and multiple-choice checkbox menu, shared with onboarding. Select one primary position and up to three secondary positions. The primary position cannot also be secondary. Remove chips to change selections; press Escape to close a menu.</p>
            </div>
          </Section>

          <Section id="checkbox-title" title="Checkbox">
            <div className="specimen">
              <div className="checkbox-examples">{checkboxExamples.map(({ name, ...props }) => <Checkbox key={name} name={name} {...props} />)}</div>
              <p className="palette-caption">Rounded checkboxes with optional supporting text. Click the label or press Space to toggle; Tab shows the focus ring. Shared with onboarding acknowledgements and position choices. These examples do not change your application.</p>
            </div>
          </Section>

          <Section id="dropzone-title" title="Upload / Dropzone">
            <div className="specimen">
              <div className="dropzone-examples">
                <UploadDropzone id="dropzone-example" label="Single image" prompt="Drag your image here, or choose a file" />
                <UploadDropzone id="dropzone-multiple-example" label="Multiple photos" maxFiles={3} help="JPG, PNG or WebP · Up to 3 photos · 10 MB each" />
                <UploadDropzone id="dropzone-document-example" label="Document (PDF or Word)" accept=".pdf,.doc,.docx" typeLabel="PDF or Word file" help="PDF or Word · Up to 10 MB" prompt="Drag your CV here, or choose a file" />
              </div>
              <p className="palette-caption">Shared component for receipts, player photos, game photos and documents. `accept` takes MIME types and extensions, so the same field handles images and PDF or Word files. Try choosing or dropping files to see previews, file details, removal and validation. Single-image fields replace the current file; multiple-photo fields add up to three images. Samples are independent of your application.</p>
            </div>
          </Section>

          <Section id="phone-title" title="Phone number / Country picker">
            <div className="specimen">
              <PhoneField id="example-phone" name="example_phone" label="Phone" defaultCountry="ph" />
              <p className="palette-caption">Reusable phone field with flags, searchable country codes and keyboard navigation. Used for WhatsApp on Main.</p>
            </div>
          </Section>

          <Section id="choice-title" title="Button group / Single choice">
            <div className="specimen">
              <ChoiceGroup id="channel-example" name="example_payment_channel" label="Payment channel" value={channel} onChange={setChannel} options={paymentChannels}
                helper="Choose how you will pay. Click the link icon to open the payment provider’s website in a new tab." />
              <p className="palette-caption">Choose one option. Use Tab to enter the group and arrow keys to change the selection. The same component is used on Main. Arrow icons open provider homepages in a new tab; they do not select a channel. Bank transfer has no external link because no bank is specified.</p>
            </div>
          </Section>

          <div className="ds-layout">
            <div>
              <section className="ds-section">
                <h2 className="section-title">Input</h2>
                <div className="specimen">
                  <div className="state-labels"><span>Default</span><span>Hover</span><span>Focus</span><span>Disabled</span></div>
                  <div className="field-grid">
                    {(["stacked", "inline", "plain"] as const).flatMap(variant => (["default", "hover", "focus", "disabled"] as const).map(state => (
                      <Field key={variant + state} variant={variant} label={variant === "plain" ? `${state} ${variant} field` : "Title"} defaultValue="Text"
                        state={state === "disabled" ? "default" : state} disabled={state === "disabled"} aria-label={`${state} ${variant} field`} />
                    )))}
                  </div>
                </div>
              </section>
              <section className="ds-section">
                <h2 className="section-title">Textarea</h2>
                <div className="specimen"><div className="field-grid">
                  {(["Default", "Hover", "Focus", "Disabled"] as const).map(state => (
                    <TextareaField key={state} placeholder="Text" maxLength={200} aria-label={state + " textarea"} state={state === "Hover" ? "hover" : state === "Focus" ? "focus" : "default"} disabled={state === "Disabled"} />
                  ))}
                </div></div>
              </section>
            </div>
            <div>
              {([2, 3] as const).map(count => (
                <section className="ds-section" key={count}>
                  <h2 className="section-title">{count === 2 ? "Field / Two inputs" : "Field / Three inputs"}</h2>
                  <div className="specimen compound-set">
                    {[false, true].flatMap(vertical => [false, true].map(checked => (
                      <CompoundField key={`${vertical}${checked}`} vertical={vertical}
                        checkbox={checked ? { "aria-label": `Select ${count} ${vertical ? "vertical" : "horizontal"} grouped fields` } : undefined}>
                        {Array.from({ length: count }, (_, i) => <input key={i} defaultValue="Text" aria-label={`${count} grouped fields, ${vertical ? "vertical" : "horizontal"}, ${checked ? "with checkbox" : "plain"}, field ${i + 1}`} />)}
                      </CompoundField>
                    )))}
                  </div>
                </section>
              ))}
            </div>
          </div>

          <Section id="wizard-title" title="Wizard / Step heading, fields and actions" caption="The Wizard frame: progress bar and stops, step heading, fields with help and error text, repeatable rows (RepeatableRows adds and removes rows and focuses the new one), and the Back / Save draft / Continue footer. Leave the date empty and press Continue to see the example error. Samples are independent of your application.">
            <div className="specimen"><WizardExample /></div>
          </Section>
          <Section id="form-section-title" title="Form / Sections on one page" caption="FormSection: a heading, short description and the fields, stacked inside one form card and separated by a rule, with FormActions (quiet Save draft and one submit button) at the end. This is the public onboarding layout: one page, no steps. Leave the name empty and submit to see the inline error. Samples are independent of your application.">
            <div className="specimen"><FormSectionExample /></div>
          </Section>
          <Section id="review-title" title="Cards / Review, context and checklist" caption="Review summary card with Edit, context cards (including the welcome card that opens the guide dialog), status pills and checklist rows.">
            <div className="specimen"><CardsExample /></div>
          </Section>

          <div className="token-row">
            <span>Light surfaces · slate text · gold accents</span><span>Field radius 16 px</span><span>Button radius 999 px</span>
            <span>Geist body · Geist Mono figures</span><span>Gold focus ring · visible keyboard focus</span>
          </div>
        </section>
      </main>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><ThemeProvider initialPreference={themePreference(document.cookie.split("; ").find(value => value.startsWith(THEME_COOKIE + "="))?.split("=")[1])}><App /></ThemeProvider></StrictMode>);
