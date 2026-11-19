import { BarList, Button, DashboardHeader, FormField, Input, Panel, PropertyList, PropertyRow, StatCard, StatGrid } from "@fxp/design-system";
import type { MonthlyReport } from "@/server/payment-flow-report";

const percent = (share: number | null) => share === null ? "No payments" : `${Math.round(share * 100)}%`;

/**
 * The monthly payment report (plan 0108, phase 3; PDF "Monthly report"): card requests by reason and by country, approved against declined, and the share of players who paid by
 * bank transfer. The month picker is a plain GET form, so the page works without JavaScript. Kept apart from the page so markup tests can render it.
 */
export function PaymentReportView({ report }: { report: MonthlyReport }) {
  return (
    <div className="admin-grid">
      <DashboardHeader eyebrow="Payments" title={`Monthly report: ${report.label}`} subtitle="Card requests and how players paid. Add local account details for a currency when one country often says its bank does not allow international transfers."
        aside={
          <form method="get" action="/approvals" className="report-month" aria-label="Choose a month">
            <input type="hidden" name="tab" value="report" />
            <FormField label="Month"><Input type="month" name="month" defaultValue={report.month} required /></FormField>
            <Button type="submit" variant="secondary">Show month</Button>
          </form>
        } />
      <StatGrid>
        <StatCard title="Card requests" value={report.requests} caption={`${report.open} still open`} />
        <StatCard title="Approved against declined" value={`${report.approved} / ${report.declined}`} caption="Approved: a Shopify link was sent" />
        <StatCard title="Paid by bank transfer" value={percent(report.bankTransferShare)} caption={`${report.paidByBankTransfer} of ${report.paid} players with Funds received this month`} />
      </StatGrid>
      <Panel title="Card requests by reason">
        {report.byReason.length ? <BarList label="Card requests by reason" items={report.byReason.map(item => ({ label: item.label, value: item.count }))} /> : <p className="muted">No card requests this month.</p>}
      </Panel>
      <Panel title="Card requests by country">
        {report.byCountry.length ? (
          <PropertyList aria-label="Card requests by country">
            {report.byCountry.map(row => (
              <PropertyRow key={row.country} label={`${row.name} (${row.count})`}>{row.reasons.map(reason => `${reason.label}: ${reason.count}`).join(" · ")}</PropertyRow>
            ))}
          </PropertyList>
        ) : <p className="muted">No card requests this month.</p>}
      </Panel>
    </div>
  );
}
