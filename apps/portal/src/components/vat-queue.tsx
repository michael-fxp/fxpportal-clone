"use client";
import { NavLink } from "./nav-link";
import { useCallback, useState } from "react";
import { useRouter } from "@/lib/router";
import { Alert, ButtonGroup, ButtonGroupItem, Card, RecordDataTable, StatusBadge, useConfirm } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { useLocalTable } from "@/hooks/use-local-table";
import { longDateTime } from "@/lib/dates";
import { failureMessage } from "@/lib/http";
import type { VatQueueRow } from "@/server/invoices";

const when = (iso: string) => longDateTime(iso, "UTC") + " UTC";

/**
 * The VAT tab of Approvals (issue #176): every Potential VAT offer still waiting for the tick, the ones with an invoice waiting first. The VAT reviewer ticks VAT or No VAT once per
 * offer; the price never changes, and the waiting invoices are issued after with or without the VAT split. Other admins see the list read only.
 */
export function VatQueue({ rows, canDecide, onChanged }: { rows: readonly VatQueueRow[]; canDecide: boolean; /** Issue #540: reloads the tab's rows after a decision. */ onChanged?: () => void }) {
  const router = useRouter(), [busy, setBusy] = useState(""), [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null), askConfirm = useConfirm();
  const text = useCallback((row: VatQueueRow) => `${row.playerName} ${row.playerEmail} ${row.country} ${row.billingCountry ?? ""}`, []);
  const table = useLocalTable(rows, { text });
  async function decide(row: VatQueueRow, decision: "vat" | "no_vat") {
    const label = decision === "vat" ? "VAT" : "No VAT";
    if (!await askConfirm({ title: `Tick ${label} for ${row.playerName || row.playerEmail}?`, body: "This is decided once for the offer. The price does not change.", confirmLabel: `Tick ${label}` })) return;
    setBusy(row.id); setNotice(null);
    try {
      const response = await fetch(`/api/approvals/${encodeURIComponent(row.id)}/vat`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ decision }) });
      if (response.ok) { setNotice({ tone: "success", text: `${label} saved for ${row.playerName || row.playerEmail}.` }); router.refresh(); onChanged?.(); }
      else setNotice({ tone: "error", text: await failureMessage(response, "The VAT decision could not be saved. Try again.") });
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(""); }
  }
  const columns: DataTableColumn<VatQueueRow>[] = [
    { key: "player", header: "Player", render: row => <><NavLink className="player-name-link" href={`/approvals/${encodeURIComponent(row.id)}`}>{row.playerName || row.playerEmail}</NavLink>{row.playerName && <><br /><span className="muted approval-email">{row.playerEmail}</span></>}</> },
    { key: "status", header: "Status", render: row => <span className="approval-status"><StatusBadge tone="info">{row.statusLabel}</StatusBadge>{row.waiting > 0 && <StatusBadge tone="warning">{row.waiting === 1 ? "Invoice waiting" : `${row.waiting} invoices waiting`}</StatusBadge>}</span> },
    { key: "country", header: "Offer country", render: row => row.country },
    { key: "billing", header: "Billing country", render: row => row.billingCountry ?? <span className="muted">Not sent yet</span> },
    { key: "created", header: "Offer saved", render: row => when(row.createdAt) },
    ...(canDecide ? [{ key: "decide", header: "VAT decision", render: (row: VatQueueRow) => (
      <ButtonGroup label={`VAT decision for ${row.playerName || row.playerEmail}`}>
        <ButtonGroupItem disabled={!!busy} onClick={() => void decide(row, "vat")}>VAT</ButtonGroupItem>
        <ButtonGroupItem disabled={!!busy} onClick={() => void decide(row, "no_vat")}>No VAT</ButtonGroupItem>
      </ButtonGroup>
    ) }] : []),
  ];
  return (
    <Card className="users-table-card">
      {!canDecide && <p className="muted">Only a VAT reviewer can tick VAT or No VAT.</p>}
      <RecordDataTable label="Potential VAT offers" columns={columns} rows={table.rows} rowKey={row => row.id}
        search={table.search} onSearchChange={table.onSearchChange} searchPlaceholder="Search name, email or country"
        page={table.page} pages={table.pages} total={table.total} onPageChange={table.onPageChange} pageSize={table.pageSize} pageSizeOptions={table.pageSizes} onPageSizeChange={table.onPageSizeChange}
        recordNoun={["offer", "offers"]} emptyMessage={table.search ? "No offers match. Clear the search." : "No Potential VAT offers wait for a decision."} />
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
    </Card>
  );
}
