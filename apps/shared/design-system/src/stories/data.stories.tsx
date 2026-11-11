import { useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ActivityTable, DataTable, Icon, IconButton, RecordDataTable, StatusBadge } from "@fxp/design-system";
import type { DataTableColumn, TableSort } from "@fxp/design-system";

type Row = { id: string; name: string; position: string; status: "Active" | "Paused" | "Pending"; joined: number };

const rows: Row[] = Array.from({ length: 23 }, (_, index) => ({
  id: `p${index + 1}`,
  name: ["Jordan Ellis", "Maya Chen", "Sam Okafor", "Lena Ruiz", "Noah Patel"][index % 5] + ` ${index + 1}`,
  position: ["CM", "ST", "CB", "LW", "GK"][index % 5],
  status: (["Active", "Paused", "Pending"] as const)[index % 3],
  joined: 2020 + (index % 6),
}));

const columns: DataTableColumn<Row>[] = [
  { key: "name", header: "Player", render: row => row.name, sortable: true },
  { key: "position", header: "Position", render: row => row.position },
  { key: "status", header: "Status", render: row => <StatusBadge tone={row.status === "Active" ? "success" : row.status === "Paused" ? "warning" : "info"}>{row.status}</StatusBadge> },
  { key: "joined", header: "Joined", render: row => row.joined, sortable: true },
];

const meta = {
  title: "Data/Tables",
  tags: ["autodocs"],
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

function TableDemo({ empty = false, loading = false, error = "" }: { empty?: boolean; loading?: boolean; error?: string }) {
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<TableSort>({ key: "name", direction: "asc" });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matching = (empty ? [] : rows).filter(row => !term || row.name.toLowerCase().includes(term));
    const sorted = [...matching].sort((a, b) => {
      const direction = sort.direction === "asc" ? 1 : -1;
      const left = a[sort.key as keyof Row], right = b[sort.key as keyof Row];
      return (left > right ? 1 : left < right ? -1 : 0) * direction;
    });
    return sorted;
  }, [search, sort, empty]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  const visible = filtered.slice((current - 1) * pageSize, current * pageSize);
  return (
    <RecordDataTable<Row>
      label="Players"
      columns={columns}
      rows={visible}
      rowKey={row => row.id}
      search={search}
      onSearchChange={value => { setSearch(value); setPage(1); }}
      searchPlaceholder="Search players"
      onAdd={fn()}
      addLabel="Add player"
      filters={undefined}
      pageSize={pageSize}
      onPageSizeChange={size => { setPageSize(size); setPage(1); }}
      sort={sort}
      onSortChange={next => { setSort(next); setPage(1); }}
      page={current}
      pages={pages}
      total={filtered.length}
      onPageChange={setPage}
      selectable
      selectedKeys={selected}
      onSelectionChange={setSelected}
      rowActions={row => (
        <IconButton aria-label={`Open ${row.name}`}><Icon name="chevron" /></IconButton>
      )}
      loading={loading}
      error={error}
      emptyMessage="No players yet. Add the first player to start."
    />
  );
}

export const Default: Story = {
  name: "Record table",
  render: () => <TableDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(canvas.getByRole("searchbox", { name: "Search players" }), "Maya");
    await expect(canvas.getAllByText(/Maya Chen/).length).toBeGreaterThan(0);
  },
};

export const Empty: Story = { name: "Record table (empty)", render: () => <TableDemo empty /> };
export const Loading: Story = { name: "Record table (loading)", render: () => <TableDemo loading /> };
export const ErrorState: Story = { name: "Record table (error)", render: () => <TableDemo error="Players could not be loaded." /> };

export const PlainTable: Story = {
  name: "Plain DataTable",
  render: () => (
    <DataTable>
      <thead><tr><th>Player</th><th>Position</th><th>Status</th></tr></thead>
      <tbody>
        {rows.slice(0, 3).map(row => <tr key={row.id}><td>{row.name}</td><td>{row.position}</td><td>{row.status}</td></tr>)}
      </tbody>
    </DataTable>
  ),
};

export const Activity: Story = {
  name: "ActivityTable",
  render: () => (
    <div style={{ maxWidth: 420 }}>
      <ActivityTable label="Video activity" rows={[
        { id: "2", time: "10 Nov 2026, 2:30 AM PHT", dateTime: "2026-11-09T18:30:00.000Z", activity: "Grace: Returned to editor", detail: "Trim the intro." },
        { id: "1", time: "9 Nov 2026, 9:05 AM PHT", dateTime: "2026-11-09T01:05:00.000Z", activity: "Grace: Editor assigned" },
      ]} />
    </div>
  ),
};

export const ActivityEmpty: Story = { name: "ActivityTable (empty)", render: () => <ActivityTable rows={[]} emptyText="Nothing has happened yet." /> };
