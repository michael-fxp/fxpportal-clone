import { CARD_REASONS, cardReasonLabel, countryName } from "@/lib/payment-plan";

/**
 * The monthly report (plan 0108, phase 3, acceptance criterion 19; PDF "Monthly report"). Read from the tables, nothing stored:
 * - card requests made in the month, by reason and by country (the player's country from the closer setup, To confirm item 17), and by country and reason together,
 *   so one country with many "My bank doesn't allow international transfers" requests stands out;
 * - of those requests, approved (a Shopify link was sent) against declined;
 * - of the new-flow players whose Funds received fell in the month, the share who paid by bank transfer.
 * Months are calendar months in UTC (the stored times are UTC).
 */
export type MonthlyReport = {
  month: string; label: string;
  requests: number;
  byReason: { reason: string; label: string; count: number }[];
  byCountry: { country: string; name: string; count: number; reasons: { reason: string; label: string; count: number }[] }[];
  approved: number; declined: number; open: number;
  paid: number; paidByBankTransfer: number; paidByCard: number; bankTransferShare: number | null;
};

export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
export const currentMonth = (nowMs: number) => new Date(nowMs).toISOString().slice(0, 7);
const nextMonth = (month: string) => { const [year, number] = month.split("-").map(Number); return new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7); };
export const monthLabel = (month: string) => { const [year, number] = month.split("-").map(Number); return new Date(Date.UTC(year, number - 1, 1)).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }); };

export async function monthlyReport(database: D1Database, month: string): Promise<MonthlyReport> {
  if (!MONTH.test(month)) throw new Error("month must be YYYY-MM");
  const from = `${month}-01T00:00:00`, to = `${nextMonth(month)}-01T00:00:00`;
  const [requests, paid] = await Promise.all([
    database.prepare(`SELECT c.reason, p.country, c.invoice_sent_at, c.action FROM card_requests c JOIN payment_plans p ON p.submission_id = c.submission_id
      WHERE c.requested_at >= ? AND c.requested_at < ?`).bind(from, to).all<{ reason: string; country: string; invoice_sent_at: string | null; action: string | null }>(),
    database.prepare(`SELECT (SELECT pp.method FROM plan_payments pp WHERE pp.submission_id = p.submission_id AND pp.seq = 1 AND pp.rejected_at IS NULL AND pp.recorded_at IS NOT NULL ORDER BY pp.recorded_at DESC LIMIT 1) AS method
      FROM payment_plans p WHERE p.funds_received_at >= ? AND p.funds_received_at < ?`).bind(from, to).all<{ method: string | null }>(),
  ]);
  const rows = requests.results;
  const reasonCounts = (list: typeof rows) => CARD_REASONS.map(item => ({ reason: item.value as string, label: item.label as string, count: list.filter(row => row.reason === item.value).length })).filter(item => item.count > 0);
  const countries = [...new Set(rows.map(row => row.country))];
  const byCountry = countries.map(country => { const list = rows.filter(row => row.country === country); return { country, name: countryName(country), count: list.length, reasons: reasonCounts(list) }; })
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  const approved = rows.filter(row => row.invoice_sent_at).length, declined = rows.filter(row => !row.invoice_sent_at && row.action === "declined").length;
  const paidByBankTransfer = paid.results.filter(row => row.method === "bank_transfer").length, paidByCard = paid.results.filter(row => row.method === "card").length;
  return {
    month, label: monthLabel(month), requests: rows.length,
    byReason: reasonCounts(rows).map(item => ({ ...item, label: cardReasonLabel(item.reason) || item.label })), byCountry,
    approved, declined, open: rows.length - approved - declined,
    paid: paid.results.length, paidByBankTransfer, paidByCard, bankTransferShare: paid.results.length ? paidByBankTransfer / paid.results.length : null,
  };
}
