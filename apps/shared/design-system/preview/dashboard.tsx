import { StrictMode, createContext, useContext, useEffect, useMemo, useState } from "react";
import type { AnchorHTMLAttributes, FormEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "../src/styles/index.css";
import "./page.css";
import {
  ActivityList, AppShell, Avatar, AvatarGroup, BarChart, Breadcrumbs, Button, CardGrid, ConnectedAccounts, ContactList, DashboardHeader, DashboardLayout,
  DatedActivity, DeliveryList, DonutChart, EmptyState, Field, FileList, FileUploadCard, JoinedButtonGroup, KanbanBoard, KpiCard, KpiRow, LineChart, Modal, ModalFooter, moveCard,
  Navbar, NotificationList, PromoArtwork, PromoCard, ProfileSummary, ProjectCard, RailSection, RecordDataTable, RightRail, SearchField, SegmentedControl, SidebarNav,
  SidebarToggle, SidebarUser, StatBand, StatusChip, Switch, Tabs, ThemeProvider, ThemeSelector, WorldMap,
} from "../src/components";
import type { DataTableColumn, IconName, KanbanColumnData, Person, SidebarGroupData, TableSort, Tone } from "../src/components";
import {
  accounts, activities, agentsSeries, dateDays, dateEvents, deliveries, deviceCategories, deviceSegments, files, kanbanColumns, locationMarkers, notifications, orders,
  people, products, projectStatusSegments, projects, projectionSeries, revenueSeries, salesSegments, stockRows, taskRows, tasksOverview, userSeries, months, weekdays,
  yearMonths,
} from "./dashboard-fixtures";

/** Sidebar and brand links. Hrefs are real URLs (no bare "#" links), and a click switches the screen in place. */
function ScreenLink({ href, onClick, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const id = href.replace(/^\/+/, "").replace(/^dashboard\.html#/, "");
  return (
    <a {...props} href={`dashboard.html#${id}`} onClick={event => {
      onClick?.(event);
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      window.location.hash = id;
    }} />
  );
}

type ScreenId = "overview" | "projects" | "board" | "orders" | "profile" | "components";
const screens: { id: ScreenId; label: string; group: "Dashboards" | "Pages" }[] = [
  { id: "overview", label: "Overview", group: "Dashboards" }, { id: "projects", label: "Projects", group: "Dashboards" },
  { id: "board", label: "Targets", group: "Dashboards" }, { id: "orders", label: "Order list", group: "Dashboards" },
  { id: "profile", label: "Profile", group: "Pages" }, { id: "components", label: "Component reference", group: "Pages" },
];

function currentScreen(): ScreenId {
  const hash = window.location.hash.replace("#", "") as ScreenId;
  return screens.some(screen => screen.id === hash) ? hash : "overview";
}

/** Gallery-only: every showcased action reports what it changed here, in a live region. Nothing is sent or saved. */
const NoticeContext = createContext<(message: string) => void>(() => undefined);
const useNotice = () => useContext(NoticeContext);

/** Sort, search and pagination for a `RecordDataTable`. Gallery-only helper: the consumer owns these in a real app. */
function useTableState<T extends object>(all: readonly T[], pageSize: number, searchable = true) {
  const [sort, setSort] = useState<TableSort | undefined>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(pageSize);
  const filtered = useMemo(() => (searchable && search ? all.filter(row => JSON.stringify(row).toLowerCase().includes(search.toLowerCase())) : [...all]), [all, search, searchable]);
  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const direction = sort.direction === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const x = (a as Record<string, unknown>)[sort.key], y = (b as Record<string, unknown>)[sort.key];
      return (typeof x === "number" && typeof y === "number" ? x - y : String(x ?? "").localeCompare(String(y ?? ""))) * direction;
    });
  }, [filtered, sort]);
  const pages = Math.max(1, Math.ceil(sorted.length / size)), current = Math.min(page, pages);
  return {
    rows: sorted.slice((current - 1) * size, current * size), total: sorted.length, pages, page: current, size, sort, search,
    setSort: (value: TableSort) => setSort(value), setSearch: (value: string) => { setSearch(value); setPage(1); },
    setPage, setSize: (value: number) => { setSize(value); setPage(1); },
  };
}

/** Small modal form used by the gallery's Add and Edit actions. Submit runs `onSubmit`; Cancel and Escape close it. */
function FormModal({ open, title, description, submitLabel, onClose, onSubmit, children }: {
  open: boolean; title: string; description: string; submitLabel: string; onClose: () => void; onSubmit: (form: FormData) => string | null; children: ReactNode;
}) {
  const [error, setError] = useState("");
  return (
    <Modal open={open} onClose={onClose} title={title} description={description} icon="user-plus">
      <form onSubmit={(event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const problem = onSubmit(new FormData(event.currentTarget));
        if (problem) setError(problem); else { setError(""); onClose(); }
      }}>
        <div className="ds-form-stack">
          {children}
          {error && <p className="ds-form-error" role="alert">{error}</p>}
        </div>
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit">{submitLabel}</Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

function Screen({ title, eyebrow, aside, children, rail }: { title: string; eyebrow: string; aside?: ReactNode; children: ReactNode; rail: ReactNode }) {
  return (
    <>
      <DashboardHeader eyebrow={eyebrow} title={title} aside={aside} />
      <DashboardLayout main={children} rail={rail} />
    </>
  );
}

const sampleNote = <span className="ds-sample-note">Sample data</span>;

function OverviewScreen({ rail }: { rail: ReactNode }) {
  const notify = useNotice();
  const [place, setPlace] = useState<string | undefined>();
  const productTable = useTableState(products, 5, false);
  const productColumns: DataTableColumn<(typeof products)[number]>[] = [
    { key: "name", header: "Name", sortable: true, render: row => row.name },
    { key: "price", header: "Price", render: row => row.price },
    { key: "quantity", header: "Quantity", sortable: true, render: row => row.quantity },
    { key: "amount", header: "Amount", render: row => row.amount },
  ];
  return (
    <Screen title="eCommerce" eyebrow="Dashboards · Overview" aside={sampleNote} rail={rail}>
      <KpiRow>
        <KpiCard label="Views" value="3,781" icon="eye" delta={{ value: "+11.0%", direction: "up" }} tone="accent" />
        <KpiCard label="Customers" value="1,219" icon="users" delta={{ value: "−0.03%", direction: "down" }} />
        <KpiCard label="Orders" value="316" icon="cart" delta={{ value: "+6.0%", direction: "up" }} />
        <KpiCard label="Revenue" value="$695" icon="currency" delta={{ value: "+15.03%", direction: "up" }} tone="accent" />
      </KpiRow>
      <CardGrid min={420}>
        <LineChart title="Revenue" description="Current period against the previous period, in US dollars." categories={months} series={revenueSeries} valueFormat={value => `$${Math.round(value / 1000)}K`} tooltipValue={value => `$${value.toLocaleString("en-US")}`} />
        <BarChart title="Projections vs actuals" description="Monthly projection and actual, in US dollars." categories={months} series={projectionSeries} valueFormat={value => `$${Math.round(value / 1000)}K`} tooltipValue={value => `$${value.toLocaleString("en-US")}`} />
      </CardGrid>
      <CardGrid min={300}>
        <WorldMap title="Revenue by location" description="Bubble size follows revenue. Select a bubble to highlight it." markers={locationMarkers} selectedId={place}
          valueFormat={value => `$${value}K`} tooltipValue={value => `$${value}K`}
          onSelect={marker => { setPlace(marker.id); notify(`${marker.label} selected: $${marker.value}K revenue.`); }} />
        <DonutChart title="Total sales" description="Share of sales by channel." segments={salesSegments} centerValue="30.8%" centerLabel="Direct" valueFormat={value => `$${value.toFixed(2)}`} />
        <BarChart title="Traffic by device" description="Sessions per device this week (sample)." categories={deviceCategories} series={[{ label: "Sessions", values: deviceSegments.map(item => item.value), tone: 2 }]} valueFormat={value => `${Math.round(value / 1000)}K`} tooltipValue={value => `${value.toLocaleString("en-US")} sessions`} />
      </CardGrid>
      <RecordDataTable label="Top selling products" columns={productColumns} rows={productTable.rows} rowKey={row => row.id} pageSize={productTable.size} onPageSizeChange={productTable.setSize}
        page={productTable.page} pages={productTable.pages} total={productTable.total} onPageChange={productTable.setPage} sort={productTable.sort} onSortChange={productTable.setSort} recordNoun={["product", "products"]} />
    </Screen>
  );
}

function ProjectsScreen({ rail }: { rail: ReactNode }) {
  const tasks = useTableState(taskRows, 5);
  const columns: DataTableColumn<(typeof taskRows)[number]>[] = [
    { key: "title", header: "Title", sortable: true, render: row => row.title },
    { key: "assigned", header: "Assigned to", render: row => <AvatarGroup people={row.assigned} max={3} /> },
    { key: "time", header: "Time spent", render: row => row.time },
    { key: "status", header: "Status", render: row => <StatusChip tone={row.status.tone}>{row.status.label}</StatusChip> },
  ];
  return (
    <Screen title="Projects" eyebrow="Dashboards · Projects" aside={sampleNote} rail={rail}>
      <KpiRow>
        <KpiCard label="Total projects" value="29" icon="folder" delta={{ value: "+10.52%", direction: "up" }} tone="accent" />
        <KpiCard label="Total tasks" value="715" icon="table" delta={{ value: "−0.03%", direction: "down" }} />
        <KpiCard label="Members" value="31" icon="users" delta={{ value: "+15.03%", direction: "up" }} />
        <KpiCard label="Productivity" value="93.8%" icon="bolt" delta={{ value: "+4.08%", direction: "up" }} />
      </KpiRow>
      <CardGrid min={340}>
        <DonutChart title="Project status" description="Tasks by status, with share of all 715 tasks." segments={projectStatusSegments} centerValue="67.6%" centerLabel="Completed" />
        <BarChart title="Tasks overview" description="Tasks completed per month, in thousands. August is highlighted." categories={yearMonths} series={[{ label: "Tasks", values: tasksOverview, tone: 1 }]} highlight={7} valueFormat={value => `${value}K`} tooltipValue={value => `${value}K tasks`} />
      </CardGrid>
      <CardGrid min={250}>
        {projects.map(project => (
          <ProjectCard key={project.id} title={project.title} icon={project.icon} dueDate={project.due} team={project.team} progress={project.progress}
            completed={project.completed} total={project.total} status={project.status} />
        ))}
      </CardGrid>
      <RecordDataTable label="Tasks" columns={columns} rows={tasks.rows} rowKey={row => row.id} search={tasks.search} onSearchChange={tasks.setSearch} searchPlaceholder="Search tasks"
        pageSize={tasks.size} onPageSizeChange={tasks.setSize} page={tasks.page} pages={tasks.pages} total={tasks.total} onPageChange={tasks.setPage}
        sort={tasks.sort} onSortChange={tasks.setSort} recordNoun={["task", "tasks"]} emptyMessage="No tasks match this search." />
    </Screen>
  );
}

const tabsForBoard = [
  { label: "Overview", value: "overview" }, { label: "Targets", value: "targets" }, { label: "Budget", value: "budget" },
  { label: "Users", value: "users" }, { label: "Files", value: "files" }, { label: "Activity", value: "activity" }, { label: "Settings", value: "settings" },
];

function BoardScreen({ rail }: { rail: ReactNode }) {
  const notify = useNotice();
  const [tab, setTab] = useState("targets");
  const [columns, setColumns] = useState<KanbanColumnData[]>(kanbanColumns);
  const [team, setTeam] = useState<Person[]>(people.slice(0, 4));
  const [addingUser, setAddingUser] = useState(false);
  const [addingTarget, setAddingTarget] = useState(false);
  const addTarget = (form: FormData) => {
    const title = String(form.get("title") ?? "").trim();
    if (!title) return "Enter a title for the target.";
    setColumns(current => current.map(column => column.id === "todo"
      ? { ...column, cards: [...column.cards, { id: `new-${Date.now()}`, title, tag: "Planning", tagTone: 1, description: String(form.get("description") ?? ""), people: [], comments: 0, attachments: 0 }] }
      : column));
    notify(`Target "${title}" added to Yet to start.`);
    return null;
  };
  const addUser = (form: FormData) => {
    const name = String(form.get("name") ?? "").trim();
    if (!name) return "Enter the person's name.";
    if (team.some(member => member.name.toLowerCase() === name.toLowerCase())) return `${name} is already on the team.`;
    setTeam(current => [...current, { name, tone: ((current.length % 4) + 1) as Person["tone"] }]);
    notify(`${name} added to the team in this demo.`);
    return null;
  };
  return (
    <Screen title="Projects · Targets" eyebrow="Dashboards · Targets" aside={sampleNote} rail={rail}>
      <section className="ds-board-panel" aria-label="Project views">
        <div className="ds-board-panel__bar">
          <Tabs tabs={tabsForBoard} active={tab} onChange={setTab} id="board-tabs" panelId="board-panel" label="Project views" />
          <div className="fxp-row">
            <Button variant="secondary" size="small" onClick={() => setAddingTarget(true)}>Add target</Button>
            <Button size="small" onClick={() => setAddingUser(true)}>Add user</Button>
          </div>
        </div>
        <div className="ds-team-row">
          <AvatarGroup people={team} max={5} size="md" />
          <span className="ds-meta">{team.length} people on this project</span>
        </div>
        <div id="board-panel" role="tabpanel" aria-labelledby={`board-tabs-tab-${tab}`}>
          {tab === "targets"
            ? <KanbanBoard label="Targets board" columns={columns} onMove={(cardId, columnId, index) => setColumns(current => moveCard(current, cardId, columnId, index))} />
            : <EmptyState>{tabsForBoard.find(item => item.value === tab)?.label} is a placeholder in this gallery. Targets is the working board.</EmptyState>}
        </div>
      </section>
      <FormModal open={addingUser} title="Add user" description="Adds a person to this project's team in the gallery. No invitation is sent." submitLabel="Add user" onClose={() => setAddingUser(false)} onSubmit={addUser}>
        <Field label="Name" name="name" required autoComplete="off" />
      </FormModal>
      <FormModal open={addingTarget} title="Add target" description="Creates a card in Yet to start. Drag it or use the arrows to move it." submitLabel="Add target" onClose={() => setAddingTarget(false)} onSubmit={addTarget}>
        <Field label="Title" name="title" required autoComplete="off" />
        <Field label="Description" name="description" autoComplete="off" />
      </FormModal>
    </Screen>
  );
}

function ProfileScreen({ rail }: { rail: ReactNode }) {
  const notify = useNotice();
  const [connected, setConnected] = useState(() => Object.fromEntries(accounts.map(account => [account.id, account.connected])));
  const [profile, setProfile] = useState({ name: "Jordan Ellis", role: "Developer", location: "Rochester, NY", email: "jordan@example.com", completion: 75 });
  const [editing, setEditing] = useState(false);
  const [promoRequested, setPromoRequested] = useState(false);
  const [deliveryItems, setDeliveryItems] = useState<{ id: string; name: string; recipient: string; status: { label: string; tone: Tone } }[]>(deliveries);
  const stockTable = useTableState(stockRows, 5);
  const stockColumns: DataTableColumn<(typeof stockRows)[number]>[] = [
    { key: "item", header: "Item", sortable: true, render: row => row.item },
    { key: "price", header: "Price", render: row => row.price },
    { key: "quantity", header: "Quantity", sortable: true, render: row => row.quantity },
    { key: "status", header: "Status", render: row => <StatusChip tone={row.status.tone}>{row.status.label}</StatusChip> },
  ];
  const setDelivery = (id: string, status: { label: string; tone: Tone }, message: string) => {
    setDeliveryItems(current => current.map(item => item.id === id ? { ...item, status } : item));
    notify(message);
  };
  return (
    <Screen title="Profile" eyebrow="Pages · Profile" aside={sampleNote} rail={rail}>
      <ProfileSummary name={profile.name} role={profile.role} location={profile.location} email={profile.email} completion={profile.completion}
        stats={[{ label: "Earnings", value: "$4,500" }, { label: "Projects", value: "75" }, { label: "Success rate", value: "60%" }]}
        actions={<Button variant="secondary" size="small" onClick={() => setEditing(true)}>Edit profile</Button>} />
      <CardGrid min={340}>
        <BarChart title="Top selling products" description="Units sold this period." categories={["Phones", "Laptops", "Headphones", "Cameras", "Tablets", "Monitors"]} series={[{ label: "Units", values: [72, 98, 45, 84, 58, 68], tone: 1 }]} valueFormat={value => String(value)} tooltipValue={value => `${value} units`} />
        <PromoCard title="Have you tried the new mobile application?" text="Check your projects and targets on the go. Your data stays in sync." illustration={<PromoArtwork />}
          actions={<>
            <Button variant="secondary" size="small" onClick={() => notify("Learn more: this link would open the app page. Demo only.")}>Learn more</Button>
            <Button size="small" disabled={promoRequested} onClick={() => { setPromoRequested(true); notify("Request recorded in this demo. No invitation was sent."); }}>{promoRequested ? "Requested" : "Try now"}</Button>
          </>} />
      </CardGrid>
      <CardGrid min={340}>
        <DeliveryList items={deliveryItems} label="Product delivery"
          menu={item => [
            { label: `View ${item.name}`, onSelect: () => notify(`Showing ${item.name} (demo: no detail page).`) },
            { label: "Mark as delivered", onSelect: () => setDelivery(item.id, { label: "Approved", tone: "green" }, `${item.name} marked as delivered.`) },
            { label: "Cancel delivery", tone: "danger", onSelect: () => setDelivery(item.id, { label: "Cancelled", tone: "red" }, `${item.name} cancelled in this demo.`) },
          ]} />
        <ConnectedAccounts accounts={accounts.map(account => ({ ...account, connected: connected[account.id] ?? false }))}
          notice="Two-factor authentication adds an extra layer of security. Turn it on in account settings."
          onChange={(id, next) => {
            setConnected(current => ({ ...current, [id]: next }));
            notify(`${accounts.find(account => account.id === id)?.name} ${next ? "connected" : "disconnected"} (demo only).`);
          }} />
      </CardGrid>
      <RecordDataTable label="Stock report" columns={stockColumns} rows={stockTable.rows} rowKey={row => row.id} search={stockTable.search} onSearchChange={stockTable.setSearch}
        pageSize={stockTable.size} onPageSizeChange={stockTable.setSize} page={stockTable.page} pages={stockTable.pages} total={stockTable.total} onPageChange={stockTable.setPage}
        sort={stockTable.sort} onSortChange={stockTable.setSort} recordNoun={["item", "items"]} />
      <FormModal open={editing} title="Edit profile" description="Changes apply to this gallery only." submitLabel="Save profile" onClose={() => setEditing(false)}
        onSubmit={form => {
          const name = String(form.get("name") ?? "").trim();
          if (!name) return "Enter a name.";
          setProfile({ ...profile, name, role: String(form.get("role") ?? "").trim() || profile.role, location: String(form.get("location") ?? "").trim() });
          notify(`Profile updated to ${name}.`);
          return null;
        }}>
        <Field label="Name" name="name" required defaultValue={profile.name} autoComplete="off" />
        <Field label="Role" name="role" defaultValue={profile.role} autoComplete="off" />
        <Field label="Location" name="location" defaultValue={profile.location} autoComplete="off" />
      </FormModal>
    </Screen>
  );
}

function OrdersScreen({ rail }: { rail: ReactNode }) {
  const notify = useNotice();
  const [rows, setRows] = useState(orders);
  const table = useTableState(rows, 5);
  const [selected, setSelected] = useState<Set<string>>(new Set(["#CM9804"]));
  const [range, setRange] = useState<"12h" | "day" | "week">("week");
  const [day, setDay] = useState(dateDays[1].key);
  const [adding, setAdding] = useState(false);
  const columns: DataTableColumn<(typeof orders)[number]>[] = [
    { key: "id", header: "Order ID", sortable: true, render: row => row.id },
    { key: "user", header: "User", sortable: true, render: row => <span className="ds-inline-person"><Avatar name={row.user} size="sm" />{row.user}</span> },
    { key: "project", header: "Project", sortable: true, render: row => row.project },
    { key: "address", header: "Address", render: row => row.address },
    { key: "date", header: "Date", render: row => row.date },
    { key: "status", header: "Status", render: row => <StatusChip tone={row.status.tone}>{row.status.label}</StatusChip> },
  ];
  const addOrder = (form: FormData) => {
    const user = String(form.get("user") ?? "").trim();
    if (!user) return "Enter the customer's name.";
    const id = `#CM${9808 + rows.length}`;
    setRows(current => [{ id, user, project: String(form.get("project") ?? "").trim() || "Client Project", address: "Demo address", date: "Just now", status: { label: "Pending", tone: "amber" as const } }, ...current]);
    notify(`Order ${id} added for ${user}.`);
    return null;
  };
  return (
    <Screen title="Order list" eyebrow="Dashboards · Orders" aside={sampleNote} rail={rail}>
      <RecordDataTable label="Order list" columns={columns} rows={table.rows} rowKey={row => row.id} search={table.search} onSearchChange={table.setSearch} searchPlaceholder="Search orders"
        onAdd={() => setAdding(true)} addLabel="Add order" pageSize={table.size} onPageSizeChange={table.setSize} page={table.page} pages={table.pages} total={table.total}
        onPageChange={table.setPage} sort={table.sort} onSortChange={table.setSort} selectable selectedKeys={selected} onSelectionChange={setSelected} recordNoun={["order", "orders"]}
        emptyMessage="No orders match this search." />
      <CardGrid min={340}>
        <section className="ds-panel-card" aria-label="Top selling categories">
          <header className="ds-panel-card__head">
            <h2>Top selling categories</h2>
            <SegmentedControl label="Period" value={range} clearable={false} onChange={value => value && setRange(value)} options={[{ value: "12h", label: "12 hours" }, { value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
          </header>
          <StatBand items={[{ label: "User sign-in", value: "36,899", tone: 1 }, { label: "Admin sign-in", value: "75", tone: 2 }, { label: "Failed attempts", value: "291", tone: 4 }]} />
          <BarChart title="Agents and clients" description="Stacked by role, per month." categories={yearMonths} series={agentsSeries} stacked />
        </section>
        <LineChart title="Total users" description="Users per day, current week against previous week, in thousands." categories={weekdays} series={userSeries} valueFormat={value => `${value}M`} tooltipValue={value => `${value}M users`} />
      </CardGrid>
      <CardGrid min={340}>
        <DatedActivity days={dateDays} selected={day} onSelect={setDay} events={dateEvents} />
        <UploadAndFiles />
      </CardGrid>
      <FormModal open={adding} title="Add order" description="Adds a pending order to the top of this table. Nothing is saved." submitLabel="Add order" onClose={() => setAdding(false)} onSubmit={addOrder}>
        <Field label="Customer" name="user" required autoComplete="off" />
        <Field label="Project" name="project" autoComplete="off" />
      </FormModal>
    </Screen>
  );
}

/** Files list plus upload. Uploaded files are added to the list as pending demo entries; nothing leaves the page. */
function UploadAndFiles() {
  const notify = useNotice();
  const [queued, setQueued] = useState<{ id: string; name: string; size: string; date: string; owner: string; href: string; kind?: IconName }[]>([]);
  return (
    <>
      <FileList files={[...queued, ...files]} />
      <FileUploadCard label="Upload files" onUpload={chosen => {
        const entries = chosen.map((file, index) => ({
          id: `queued-${Date.now()}-${index}`, name: file.name, size: `${Math.max(1, Math.round(file.size / 1024))} KB`, date: "Just now", owner: "You (pending)", href: "#", kind: "requests" as const,
        }));
        setQueued(current => [...entries, ...current]);
        notify(`${chosen.length} file${chosen.length === 1 ? "" : "s"} listed as pending. Nothing was uploaded.`);
      }} />
    </>
  );
}

function ComponentReference() {
  return (
    <>
      <DashboardHeader eyebrow="Pages · Component reference" title="Component reference" subtitle="Each widget with its typical props. Full props and usage are in docs/6-delivery-planning/SNOW_UI_PROGRESS.md." />
      <CardGrid min={300}>
        <figure className="ds-specimen"><figcaption>Avatar and AvatarGroup</figcaption><div className="fxp-row"><Avatar name="Sizes Small" size="sm" tone={1} /><Avatar name="Sizes Medium" size="md" tone={2} /><Avatar name="Sizes Large" size="lg" tone={3} /></div><AvatarGroup people={people.slice(0, 5)} max={3} /></figure>
        <figure className="ds-specimen"><figcaption>StatusChip</figcaption><div className="fxp-row"><StatusChip tone="green">Completed</StatusChip><StatusChip tone="blue">In progress</StatusChip><StatusChip tone="amber">Pending</StatusChip><StatusChip tone="red">Rejected</StatusChip><StatusChip>Draft</StatusChip></div></figure>
        <figure className="ds-specimen"><figcaption>Switch</figcaption><SwitchDemo /></figure>
        <figure className="ds-specimen"><figcaption>SegmentedControl</figcaption><SegmentedDemo /></figure>
        <figure className="ds-specimen"><figcaption>JoinedButtonGroup</figcaption><JoinedButtonGroup label="Export" items={[{ label: "PDF" }, { label: "CSV" }, { label: "Excel" }]} /></figure>
        <figure className="ds-specimen"><figcaption>JoinedButtonGroup with icons</figcaption><div style={{ display: "grid", justifyItems: "start", gap: 12 }}>
          <JoinedButtonGroup label="Icon before the text" items={[{ label: "Copy", iconBefore: "copy" }, { label: "Upload", iconBefore: "upload" }]} />
          <JoinedButtonGroup label="Icon after the text" items={[{ label: "Copy", iconAfter: "copy" }, { label: "Upload", iconAfter: "upload" }]} />
          <JoinedButtonGroup label="Icons on both sides" items={[{ label: "Report", iconBefore: "file-pdf", iconAfter: "download" }, { label: "Table", iconBefore: "table", iconAfter: "download" }]} />
        </div></figure>
        <figure className="ds-specimen"><figcaption>NotificationList</figcaption><NotificationList items={notifications} /></figure>
        <figure className="ds-specimen"><figcaption>ActivityList</figcaption><ActivityList items={activities.slice(0, 3)} /></figure>
        <figure className="ds-specimen"><figcaption>ContactList</figcaption><ContactList items={people.slice(0, 4).map((person, index) => ({ ...person, online: index % 2 === 0 }))} /></figure>
        <figure className="ds-specimen"><figcaption>PromoArtwork</figcaption><PromoArtwork primary="Targets" secondary="Synced" /></figure>
      </CardGrid>
      <CardGrid min={340}>
        <figure className="ds-specimen"><figcaption>WorldMap</figcaption><WorldMap title="WorldMap, four markers" markers={locationMarkers.slice(0, 4)} valueFormat={value => `$${value}K`} tooltipValue={value => `$${value}K`} /></figure>
        <DonutChart title="DonutChart, three segments" segments={deviceSegments.slice(0, 3)} centerValue="Total" valueFormat={value => value.toLocaleString("en-US")} />
        <BarChart title="BarChart, single series" categories={deviceCategories} series={[{ label: "Sessions", values: deviceSegments.map(item => item.value), tone: 2 }]} />
      </CardGrid>
    </>
  );
}

function SwitchDemo() {
  const [on, setOn] = useState(true);
  return <Switch checked={on} onChange={setOn} label="Demo notifications" />;
}
function SegmentedDemo() {
  const [value, setValue] = useState<"12h" | "day" | "week">("day");
  return <SegmentedControl label="Period demo" value={value} clearable={false} onChange={next => next && setValue(next)} options={[{ value: "12h", label: "12 hours" }, { value: "day", label: "Day" }, { value: "week", label: "Week" }]} />;
}

function Gallery() {
  const [screen, setScreen] = useState<ScreenId>(currentScreen);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const update = () => setScreen(currentScreen());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const groups: SidebarGroupData[] = [
    { title: "Favorites", items: [{ label: "Overview", icon: "star", href: "/overview" }, { label: "Targets", icon: "star", href: "/board" }] },
    { title: "Dashboards", items: screens.filter(item => item.group === "Dashboards").map(item => ({ label: item.label, icon: item.id === "overview" ? "dashboard" : item.id === "projects" ? "folder" : item.id === "board" ? "board" : "receipt", href: `/${item.id}` })) },
    { title: "Pages", items: screens.filter(item => item.group === "Pages").map(item => ({ label: item.label, icon: item.id === "profile" ? "users" : "settings", href: `/${item.id}` })) },
  ];
  const current = screens.find(item => item.id === screen) ?? screens[0];
  const results = query.trim() ? screens.filter(item => item.label.toLowerCase().includes(query.trim().toLowerCase())).map(item => ({ id: item.id, label: item.label, hint: item.group })) : [];
  const rail = (
    <RightRail>
      <RailSection title="Notifications"><NotificationList items={notifications} /></RailSection>
      <RailSection title="Activities"><ActivityList items={activities} /></RailSection>
      <RailSection title="Contacts"><ContactList items={people.slice(0, 6).map((person, index) => ({ ...person, online: index % 3 !== 2 }))} /></RailSection>
    </RightRail>
  );
  const content: Record<ScreenId, ReactNode> = {
    overview: <OverviewScreen rail={rail} />, projects: <ProjectsScreen rail={rail} />, board: <BoardScreen rail={rail} />,
    orders: <OrdersScreen rail={rail} />, profile: <ProfileScreen rail={rail} />, components: <ComponentReference />,
  };
  return (
    <NoticeContext.Provider value={setNotice}>
      <AppShell brand="FUTXPERFORM" pathname={`/${screen}`} brandHref="/overview" Link={ScreenLink} sidebar={<SidebarNav groups={groups} />}
        sidebarFooter={<SidebarUser name="Jordan Ellis" role="Developer" menu={[{ label: "Account settings (demo)", onSelect: () => setNotice("Account settings are outside this gallery.") }, { label: "Sign out (demo)", onSelect: () => setNotice("Sign out is not wired in this gallery.") }]} />}
        navbar={<Navbar start={<><SidebarToggle /><Breadcrumbs items={[{ label: "Dashboards", href: "dashboard.html#overview" }, { label: current.label }]} /></>}
          search={<SearchField className="navbar__search" value={query} onChange={setQuery} label="Search screens" placeholder="Search screens" results={results}
            emptyText="No screens match." onSelectResult={id => { window.location.hash = `#${id}`; setQuery(""); }} />}
          actions={<ThemeSelector />} />}>
        <p className="ds-demo-status" role="status" aria-live="polite">{notice}</p>
        <div id={screen} tabIndex={-1} className="ds-screen">{content[screen]}</div>
      </AppShell>
    </NoticeContext.Provider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <Gallery />
    </ThemeProvider>
  </StrictMode>,
);
