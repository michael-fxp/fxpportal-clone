import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, DatePicker, Dropdown, FactGrid, FormField, LockedRates, MoneyInput, PaymentRow, RecordSummary, ReviewBlock, ReviewColumns, ReviewFormFoot, SectionNav, StatusBadge, StatusLine } from "@fxp/design-system";

/** Issue #690: the pieces of a record's review page (Approvals, Player Review). Sample data only (invented names); the portal page shows real data. */
const meta = {
  title: "Detail page/Review",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

const noop = () => undefined;
const RATES = [{ currency: "GBP", value: "0.84" }, { currency: "USD", value: "1.08" }, { currency: "CAD", value: "1.55" }, { currency: "AUD", value: "1.66" }, { currency: "NZD", value: "2.01" }, { currency: "AED", value: "3.98" }];

export const ProofAndFunds: Story = {
  name: "ReviewBlock: Proof & Funds Received",
  render: () => (
    <ReviewBlock id="review-proofs" title="Proof & Funds Received" status={{ label: "Needs action", tone: "warning" }}>
      <ReviewColumns
        start={<PaymentRow title="First payment" meta="Proof uploaded Dec 21, 6:42 PM" method="Bank transfer"
          facts={[{ label: "Declared", value: "€2,500.00", figure: true }, { label: "Channel", value: "Airwallex" }]}
          actions={<><Button variant="secondary" size="small" icon="file-text">Open proof</Button><Button variant="clear" size="small">Reject / void</Button></>} />}
        end={
          <form className="fxp-stack" aria-label="Funds Received" onSubmit={event => event.preventDefault()}>
            <div className="wizard-grid">
              <FormField label="Method"><Dropdown name="method" options={[{ value: "bank_transfer", label: "Bank transfer" }, { value: "card", label: "Card (Shopify)" }]} value="bank_transfer" onChange={noop} /></FormField>
              <FormField label="Received in"><Dropdown name="receivedIn" options={[{ value: "airwallex", label: "Airwallex" }, { value: "revolut", label: "Revolut" }]} value="airwallex" onChange={noop} /></FormField>
              <FormField label="Amount received"><MoneyInput name="amount" currency="EUR" currencies={["EUR", "GBP"]} value="2500.00" onChange={noop} /></FormField>
              <FormField label="Date received"><DatePicker name="receivedOn" value="2026-12-21" onChange={noop} /></FormField>
            </div>
            <ReviewFormFoot note={<>Locked quote for what is due now: <strong className="fxp-figure">€2,500.00</strong>.</>}><Button type="submit">Funds Received</Button></ReviewFormFoot>
          </form>
        } />
    </ReviewBlock>
  ),
};

export const ReadOnly: Story = {
  name: "ReviewBlock: Proofs & Payments (funds received)",
  render: () => (
    <ReviewBlock title="Proofs & Payments" status={{ label: "Funds received", tone: "success" }}>
      <div className="fxp-stack">
        <PaymentRow title="First payment" meta="Proof uploaded Dec 21, 6:42 PM · Checked Dec 21, 7:05 PM" method="Bank transfer"
          facts={[{ label: "Declared", value: "€2,500.00", figure: true }, { label: "Received", value: <>€2,500.00<span className="muted"> · Dec 21, 2026</span></>, figure: true }, { label: "Channel", value: "Airwallex" }]}
          actions={<Button variant="secondary" size="small" icon="file-text">Open proof</Button>} />
        <PaymentRow tone="muted" title="First payment" meta="Proof uploaded Dec 20, 9:10 AM · Rejected: the screenshot is cropped" method="Bank transfer" />
        <StatusLine>Saved · Funds received. The player is in.</StatusLine>
      </div>
    </ReviewBlock>
  ),
};

export const PlanTerms: Story = {
  name: "ReviewBlock: Plan Terms & Locked Rates",
  render: () => (
    <ReviewBlock title="Plan Terms & Locked Rates" status={{ label: "Terms accepted Dec 21", tone: "success" }}>
      <div className="fxp-stack">
        <FactGrid aria-label="Plan terms" fields={[
          { label: "Payment option", value: "Full" }, { label: "Price list", value: "Main" }, { label: "Country", value: "Cyprus" },
          { label: "Settlement currency", value: "EUR" }, { label: "Fully paid", value: "Dec 21, 7:06 PM" }, { label: "Terms accepted", value: "Dec 21, 6:42 PM (v2.0)" },
        ]} />
        <LockedRates rates={RATES} meta="Dec 21, 2026, 6:38 PM · Airwallex" />
      </div>
    </ReviewBlock>
  ),
};

export const InvoicesAndLetter: Story = {
  name: "ReviewBlock: with actions and a notice",
  render: () => (
    <ReviewBlock title="Invoices & Letter" status={{ label: "Potential VAT · Not decided", tone: "warning" }}
      actions={<Button variant="secondary" size="small">Open PDF</Button>}
      notice={<StatusLine tone="neutral" icon="info">The notice sits under the buttons, never beside them.</StatusLine>}>
      <FactGrid columns={2} fields={[
        { label: "Invoice details", value: "Lore Abaquita, Lingay Street, 6045 Cebu, Philippines", hint: "lore@example.test" },
        { label: "VAT & billing status", value: "Invoicing off · Potential VAT · Not decided", hint: "Its invoices wait for the VAT reviewer's tick." },
      ]} />
    </ReviewBlock>
  ),
};

export const LockedRatesEmpty: Story = {
  name: "LockedRates: EUR only",
  render: () => <LockedRates rates={[]} />,
};

export const HeaderTiles: Story = {
  name: "RecordSummary: key facts and the next action",
  render: () => (
    <div className="fxp-stack">
      {([["act", "Verify proof & confirm deposit", "Review"], ["wait", "Waiting for the player to pay.", ""], ["done", "Paid in full. Nothing left to do here.", ""]] as const).map(([tone, text, button]) => (
        <RecordSummary key={tone} title="Lore Abaquita" titleAs="h2" stickyActions={false} badge={<StatusBadge tone={tone === "done" ? "success" : "warning"}>{tone === "done" ? "Funds received" : "Proof uploaded"}</StatusBadge>}
          lead={<FactGrid variant="stats" columns={3} fields={[{ label: tone === "done" ? "Paid in full" : "Amount due now", value: "€2,500.00" }, { label: "Offer expiry", value: "Wed, Dec 23, 2026 · 23:59", hint: "Asia/Nicosia" }]}
            action={{ label: "Next action", tone, content: <><span>{text}</span>{button && <Button size="small">{button}</Button>}</> }} />}
          details={[{ label: "Registration ID", value: "FXP-B4E3XG", figure: true }, { label: "Package", value: "Two Window · Sum 27 & 28" }, { label: "Email", value: "lore@example.test" }, { label: "WhatsApp", value: "+639670000000" }]} />
      ))}
    </div>
  ),
};

export const Navigation: Story = {
  name: "SectionNav with a count",
  render: () => <SectionNav label="Sections" items={[{ id: "review-payment", label: "Payment" }, { id: "review-player", label: "Player" }, { id: "review-activity", label: "Activity", count: 14 }]} />,
};
