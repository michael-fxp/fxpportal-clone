import { useMemo, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, fn, userEvent, within } from "storybook/test";
import { ActivityTable, ColumnPicker, DataTable, Icon, IconButton, PositionChips, RecordDataTable, SelectableCardList, StatusBadge, TablePagination } from "@fxp/design-system";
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

function TableDemo({ empty = false, loading = false, error = "", skeleton = 0 }: { empty?: boolean; loading?: boolean; error?: string; skeleton?: number }) {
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
      rowName={row => row.name}
      loading={loading}
      skeletonRows={skeleton}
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
/** Issue #153: placeholder rows shaped like the columns while the page loads; the status text stays for screen readers. */
export const Skeleton: Story = {
  name: "Record table (skeleton rows)",
  render: () => <TableDemo loading skeleton={5} />,
  play: async ({ canvasElement }) => { await expect(within(canvasElement).getAllByText("Loading records…").length).toBeGreaterThan(0); },
};

/** Issue #153: main positions solid, secondary muted; an unknown split shows every chip muted. */
export const Positions: Story = {
  name: "PositionChips",
  render: () => <div style={{ display: "grid", gap: 12 }}>
    <PositionChips primary={["CM"]} secondary={["CDM", "CAM"]} names={{ CM: "Central midfielder", CDM: "Defensive midfielder", CAM: "Attacking midfielder" }} />
    <PositionChips primary={[]} secondary={["GK"]} />
    <PositionChips primary={["ST", "RW"]} unknown />
  </div>,
};

const pickerColumns = [{ key: "name", label: "Player", fixed: true }, { key: "age", label: "Age" }, { key: "level", label: "Level" }, { key: "window", label: "Window" }, { key: "actions", label: "Actions", fixed: true }];
/** Issue #153: the Columns menu. The player and the actions cannot be hidden. */
export const Columns: Story = {
  name: "ColumnPicker",
  render: () => {
    function Demo() {
      const [value, setValue] = useState(["name", "age", "level", "actions"]);
      return <div style={{ display: "flex", justifyContent: "flex-end" }}><ColumnPicker options={pickerColumns} value={value} onChange={setValue} onReset={() => setValue(["name", "age", "level", "actions"])} /></div>;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: /Columns/ }));
    const list = within(canvasElement.ownerDocument.body);
    await expect(list.getByRole("checkbox", { name: "Player" })).toBeDisabled();
    await userEvent.click(list.getByRole("checkbox", { name: "Window" }));
    await expect(list.getByRole("checkbox", { name: "Window" })).toBeChecked();
  },
};

/** Issue #153: the Players cards, each with a checkbox named by the player. */
export const Cards: Story = {
  name: "SelectableCardList",
  render: () => {
    function Demo() {
      const [selected, setSelected] = useState(new Set<string>());
      return <SelectableCardList label="Players" items={rows.slice(0, 4)} itemKey={row => row.id} itemName={row => row.name} renderCard={row => <strong>{row.name}</strong>}
        selected={selected} onToggle={key => setSelected(current => { const next = new Set(current); if (next.has(key)) next.delete(key); else next.add(key); return next; })} />;
    }
    return <Demo />;
  },
  play: async ({ canvasElement }) => {
    const box = within(canvasElement).getByRole("checkbox", { name: `Select ${rows[0].name}` });
    await userEvent.click(box);
    await expect(box).toBeChecked();
  },
};
export const CardsLoading: Story = { name: "SelectableCardList (skeleton)", render: () => <SelectableCardList label="Players" items={[]} itemKey={() => ""} itemName={() => ""} renderCard={() => null} loading skeleton={3} /> };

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

export const BorderedTableWithCompactPagination: Story = {
  name: "Bordered DataTable with compact TablePagination",
  render: () => {
    function Demo() {
      const [page, setPage] = useState(1);
      const [pageSize, setPageSize] = useState(10);
      const pages = Math.max(1, Math.ceil(rows.length / pageSize));
      const slice = rows.slice((page - 1) * pageSize, page * pageSize);
      return (
        <div className="story-stack">
          <DataTable bordered>
            <thead><tr><th>Player</th><th>Position</th><th>Status</th></tr></thead>
            <tbody>
              {slice.map(row => <tr key={row.id}><td>{row.name}</td><td>{row.position}</td><td>{row.status}</td></tr>)}
            </tbody>
          </DataTable>
          <TablePagination variant="compact" label="Players" page={page} pages={pages} total={rows.length} shown={slice.length}
            pageSize={pageSize} pageSizeOptions={[10, 20, 50]} recordNoun={["row", "rows"]}
            onPageChange={setPage} onPageSizeChange={size => { setPageSize(size); setPage(1); }} />
        </div>
      );
    }
    return <Demo />;
  },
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
