import { DataTableDemo } from "./data-table-demo";
import { ShellDemo } from "./shell-demo";
import { SearchDemo } from "./search-demo";
import { ModalDemo } from "./modal-demo";
import { TooltipDemo } from "./tooltip-demo";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/index.css";
import "./page.css";
import {
  ThemeProvider, ThemeSelector, themePreference, THEME_COOKIE, Button, ButtonGroup, ChecklistRow, Checkbox, CompoundField, ContextCard, Dropdown, Field, FormField, GuideDialog, Logo, PhoneField, RepeatRow,
  ReviewCard, SelectionDropdown, StepHeading, TextareaField, UploadDropzone, WizardActions, WizardProgress, DraftStatus,
} from "@fxp/design-system";
import { FXP_POSITION_OPTIONS } from "./onboarding-fixtures";
import { KpiBrochure, ChartBrochure, MapBrochure, ProjectsBrochure, KanbanBrochure, TabsBrochure, ProfileBrochure } from "./brochure-dashboard";
import { RailBrochure, LayoutBrochure, DeliveryBrochure, ControlsBrochure, FilesBrochure, StatesBrochure } from "./brochure-dashboard-lists";

const palette = [
  ["Page background", "#F5F6F8"], ["Card surface", "#FFFFFF"], ["Primary text", "#17191C"], ["Border", "#D8DFEB"],
  ["Action gold", "#CDA249"], ["Accent text", "#916B1A"], ["Secondary text", "#667085"], ["Error", "#B42336"],
];
const stepNames = ["Payment", "Signup", "Player details", "Football profile", "Club history", "Playing profile", "CV / media", "Additional details", "Review"];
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
      <h2 id={id} className="section-title">{title}</h2>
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
        <span className="column-label">Text</span><span className="column-label">Filled</span><span className="column-label">Outline</span>
        {sizes.flatMap(size => (["text", "primary", "outline"] as const).map(variant => <Button key={size + variant} size={size} variant={variant}>Button</Button>))}
      </div>
      <div className="state-line">
        <span>Hover</span><Button className="is-hover">Button</Button>
        <span>Pressed</span><Button className="is-pressed">Button</Button>
        <span>Disabled</span><Button disabled>Button</Button>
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

function WizardExample() {
  const [birthError, setBirthError] = useState(""), [status, setStatus] = useState(""), [clubs, setClubs] = useState(2);
  return (
    <div>
      <StepHeading id="example-step-title" title="Player details" description="Tell us about the player." badge="STEP 3" />
      <div className="wizard-grid">
        <FormField label="Date of birth" required error={birthError}><input type="date" name="birth" /></FormField>
        <FormField label="Country" required><Dropdown name="country" options={["Spain", "France", "Germany"]} placeholder="Select a country" /></FormField>
      </div>
      <div style={{ marginTop: 16 }}><FormField label="Short bio" markOptional help="A line or two about your game."><textarea maxLength={2500} /></FormField></div>
      <div style={{ marginTop: 16 }}>
        {Array.from({ length: clubs }, (_, index) => (
          <RepeatRow key={index} title={"Club " + (index + 1)} onRemove={index > 0 ? () => setClubs(count => count - 1) : undefined}>
            <FormField label="Club name" markOptional><input name={"club" + index} /></FormField>
            <FormField label="Years played" markOptional><input name={"years" + index} placeholder="2022–2024" /></FormField>
          </RepeatRow>
        ))}
      </div>
      <form onSubmit={event => { event.preventDefault(); setBirthError("Enter the player’s date of birth."); }}>
        <WizardActions showBack onSaveDraft={() => setStatus("Draft saved on this device.")} />
        <DraftStatus>{status}</DraftStatus>
      </form>
    </div>
  );
}

function CardsExample() {
  const [guide, setGuide] = useState(false);
  return (
    <div>
      <ContextCard welcome title="Welcome to FUTXPERFORM" action={<button type="button" className="btn btn-outline" onClick={() => setGuide(true)}>View Guide</button>}>
        <p>Read the guide to learn what happens next.</p>
      </ContextCard>
      <ReviewCard title="Player details" rows={[["Birth date", "2008-04-02"], ["Country", "Spain"], ["Passport", ""]]} onEdit={() => {}} />
      <ChecklistRow number={1} title="Welcome PDF" description="Read the onboarding guide, then acknowledge it." status="Awaiting guide" />
      <ChecklistRow number={2} title="CV" description="Staff approve the final accessible file." status="Staff review" />
      <GuideDialog open={guide} onClose={() => setGuide(false)} />
    </div>
  );
}

function App() {
  const [channel, setChannel] = useState("");
  return (
    <div className="page">
      <header className="header"><div className="brand"><Logo /><div className="brand-name">FUTXPERFORM<small>Component brochure</small></div></div></header>
      <nav className="brochure-nav" aria-label="Brochure sections">
        <div className="brochure-nav__links">
          <a href="#app-shell">Shell</a><a href="#data-table">Tables</a><a href="#search">Search</a><a href="#modal">Modal</a><a href="#tooltip">Tooltip</a>
          <a href="#kpi">KPI</a><a href="#charts">Charts</a><a href="#map">Map</a><a href="#projects">Projects</a><a href="#kanban">Kanban</a><a href="#tabs">Tabs</a><a href="#profile">Profile</a>
          <a href="#rail">Rail</a><a href="#layout">Layout</a><a href="#delivery">Delivery</a><a href="#controls">Controls</a><a href="#files">Files</a><a href="#states">States</a>
          <a href="#panel-design">Onboarding</a><a href="#palette-title">Palette</a><a href="#button-title">Buttons</a><a href="#dropdown-title">Dropdowns</a><a href="#checkbox-title">Checkbox</a><a href="#dropzone-title">Upload</a><a href="#wizard-title">Wizard</a>
        </div>
        <div className="brochure-nav__theme"><ThemeSelector /></div>
      </nav>
      <main className="brochure-main">
        <section className="ds-section" id="data-table"><h2 className="section-title" id="data-table-title">Data table</h2><DataTableDemo /></section>
        <section className="ds-section" id="search"><h2 className="section-title" id="search-title">Search</h2><SearchDemo /></section>
        <section className="ds-section" id="modal"><h2 className="section-title" id="modal-title">Modal</h2><ModalDemo /></section>
        <section className="ds-section" id="tooltip"><h2 className="section-title" id="tooltip-title">Tooltip</h2><TooltipDemo /></section>
        <section className="ds-section" id="app-shell"><h2 className="section-title" id="app-shell-title">App shell: sidebar and dashboard</h2><ShellDemo /></section>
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
        <section id="panel-design">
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
              </div>
              <p className="palette-caption">Shared component for receipts, player photos and game photos. Try choosing or dropping images to see previews, file details, removal and validation. Single-image fields replace the current file; multiple-photo fields add up to three images. Samples are independent of your application.</p>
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
              <ButtonGroup id="channel-example" name="example_payment_channel" label="Payment channel" value={channel} onChange={setChannel} options={paymentChannels}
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

          <Section id="wizard-title" title="Wizard / Step heading, fields and actions" caption="Step heading, labelled fields with help and error text, repeatable rows, and the Back / Save draft / Continue footer. Samples are independent of your application; Continue shows an example error.">
            <div className="specimen"><WizardExample /></div>
          </Section>
          <Section id="review-title" title="Cards / Review, context and checklist" caption="Review summary card with Edit, context cards (including the welcome card that opens the guide dialog), status pills and checklist rows.">
            <div className="specimen"><CardsExample /></div>
          </Section>

          <div className="token-row">
            <span>Light surfaces · slate text · gold accents</span><span>Field radius 16 px</span><span>Button radius 999 px</span>
            <span>Inter body · Inter Tight headings</span><span>Gold focus ring · visible keyboard focus</span>
          </div>
        </section>
      </main>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><ThemeProvider initialPreference={themePreference(document.cookie.split("; ").find(value => value.startsWith(THEME_COOKIE + "="))?.split("=")[1])}><App /></ThemeProvider></StrictMode>);
