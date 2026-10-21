import { useState } from "react";
import { RecordDataTable } from "@fxp/design-system";
import type { DataTableColumn, TableSort } from "@fxp/design-system";

type Order = { id: string; name: string; project: string; address: string; date: string; status: string };
const names = ["Natali Craig", "Kate Morrison", "Drew Cano", "Orlando Diggs", "Andi Lane"];
const projects = ["Landing Page", "CRM Admin pages", "Client Project", "Admin Dashboard", "App Landing Page"];
const statuses = ["In Progress", "Complete", "Pending", "Approved", "Rejected"];
const initialRows: Order[] = Array.from({ length: 50 }, (_, index) => ({ id: `CM${9801 + index}`, name: names[index % 5], project: projects[index % 5], address: ["Meadow Lane Oakland", "Larry San Francisco", "Bagwell Avenue Ocala", "Washburn Baton Rouge", "Nest Lane Olivette"][index % 5], date: ["Just now", "1 minute ago", "1 hour ago", "Yesterday", "Feb 2, 2026"][index % 5], status: statuses[index % 5] }));
const colors: Record<string, string> = { "In Progress": "#a782d9", Complete: "#399962", Pending: "#229bbf", Approved: "#c38320", Rejected: "#929398" };
const columns: DataTableColumn<Order>[] = [
  { key: "id", header: "Order ID", sortable: true, render: row => `#${row.id}` },
  { key: "name", header: "User", sortable: true, render: row => <span className="ds-table-person"><span className="ds-table-avatar">{row.name.split(" ").map(n => n[0]).join("")}</span>{row.name}</span> },
  { key: "project", header: "Project", render: row => row.project },
  { key: "address", header: "Address", render: row => row.address },
  { key: "date", header: "Date", render: row => row.date },
  { key: "status", header: "Status", render: row => <span className="ds-table-status" style={{ color: colors[row.status] }}>{row.status}</span> },
];
export function DataTableDemo() {
  const [rows, setRows] = useState(initialRows), [search, setSearch] = useState(""), [status, setStatus] = useState(""), [page, setPage] = useState(1), [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState<TableSort>({ key: "id", direction: "asc" });
  const filtered = rows.filter(row => Object.values(row).some(value => value.toLowerCase().includes(search.toLowerCase())) && (!status || status === row.status));
  filtered.sort((a, b) => String(a[sort.key as keyof Order]).localeCompare(String(b[sort.key as keyof Order])) * (sort.direction === "asc" ? 1 : -1));
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  return <div style={{ background: "var(--surface)", padding: 24, borderRadius: 20 }}><h3 style={{ margin: "0 0 24px" }}>Order List</h3><RecordDataTable label="Orders" columns={columns} rows={filtered.slice((page - 1) * pageSize, page * pageSize)} rowKey={row => row.id} selectable
    search={search} onSearchChange={value => { setSearch(value); setPage(1); }}
    onAdd={() => { setRows(previous => [{ ...initialRows[0], id: `CM${9901 + previous.length}`, name: "New demo user", status: "Pending" }, ...previous]); setPage(1); }} addLabel="Add demo order"
    filters={<label>Status <select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="">All statuses</option>{statuses.map(value => <option key={value}>{value}</option>)}</select></label>}
    sort={sort} onSortChange={value => { setSort(value); setPage(1); }}
    pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} page={page} pages={pages} total={filtered.length} onPageChange={setPage} /></div>;
}
