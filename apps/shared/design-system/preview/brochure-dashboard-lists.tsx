import { useState } from "react";
import { ActionMenu, ActivityList, Alert, Breadcrumbs, Button, CardGrid, ConnectedAccounts, ContactList, DashboardLayout, DatedActivity, DeliveryList, EmptyState, ErrorState, FileList, FileUploadCard, KpiCard, LoadingState, NotificationList, RailSection, RecordDataTable, RightRail, SegmentedControl, StatBand, StatusChip, Switch } from "../src/components";
import type { DataTableColumn, Tone } from "../src/components";
import { BrochureSection, Example, ExampleGrid } from "./brochure-kit";
import { accounts, activities, dateDays, dateEvents, deliveries, files, notifications, people, orders } from "./dashboard-fixtures";

/** Right rail with notifications, activity and contacts, including unread markers and empty lists. */
export function RailBrochure() {
  const [picked, setPicked] = useState("");
  return (
    <BrochureSection id="rail" title="Right rail: notifications, activity, contacts" summary="Lists for a side column. Unread notifications carry a marker and a screen-reader label. Each list has its own empty message. Choosing a contact reports the choice." components={["RightRail", "RailSection", "NotificationList", "ActivityList", "ContactList"]}>
      <ExampleGrid>
        <Example title="Rail with three lists" note="Presence reads as Online or Offline; the dot is not the only cue." wide>
          <RightRail label="Rail with three lists">
            <RailSection title="Notifications"><NotificationList items={notifications} /></RailSection>
            <RailSection title="Activities"><ActivityList items={activities.slice(0, 3)} /></RailSection>
            <RailSection title="Contacts">
              <ContactList items={people.slice(0, 4).map((person, index) => ({ ...person, online: index % 2 === 0 }))} onSelect={person => setPicked(person.name)} />
              <p className="brochure-note" role="status" aria-live="polite">{picked ? `Selected ${picked}.` : "Choose a contact to select it."}</p>
            </RailSection>
          </RightRail>
        </Example>
        <Example title="Empty lists" note="Each list shows its own message when it has no items.">
          <RightRail label="Empty rail">
            <RailSection title="Notifications"><NotificationList items={[]} /></RailSection>
            <RailSection title="Activities"><ActivityList items={[]} empty="Activity appears here as people work." /></RailSection>
            <RailSection title="Contacts"><ContactList items={[]} empty="Invite people to see them here." /></RailSection>
          </RightRail>
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Dashboard page layout: main column with a rail beside it on wide screens and below it on narrow ones, and the card grid. */
export function LayoutBrochure() {
  return (
    <BrochureSection id="layout" title="Dashboard layout and breadcrumbs" summary="A main column with a rail, and a responsive grid of cards. Breadcrumbs show the path; the last crumb is the current page. Resize the window to see the rail move under the main column." components={["DashboardLayout", "CardGrid", "Breadcrumbs"]}>
      <Example title="Layout" note="Main column with cards, and the right rail." wide>
        <DashboardLayout
          main={<>
            <Breadcrumbs label="Dashboard path" items={[{ label: "Dashboards", href: "#layout" }, { label: "Overview", href: "#layout" }, { label: "Revenue" }]} />
            <CardGrid min={180}>
              <KpiCard label="Views" value="3,781" icon="eye" delta={{ value: "+11.0%", direction: "up" }} />
              <KpiCard label="Orders" value="316" icon="cart" delta={{ value: "+6.0%", direction: "up" }} />
              <KpiCard label="Customers" value="1,219" icon="users" delta={{ value: "−0.03%", direction: "down" }} />
            </CardGrid>
          </>}
          rail={<RightRail label="Layout rail"><RailSection title="Activities"><ActivityList items={activities.slice(0, 2)} /></RailSection></RightRail>} />
      </Example>
      <Example title="Breadcrumbs" note="Earlier crumbs with an href are links; the last is the current page.">
        <Breadcrumbs label="Settings path" items={[{ label: "Settings", href: "#layout" }, { label: "Users", href: "#layout" }, { label: "Invite" }]} />
      </Example>
    </BrochureSection>
  );
}

/** Product delivery list with status chips, row menus that change the status, and an empty list. */
export function DeliveryBrochure() {
  const [items, setItems] = useState<{ id: string; name: string; recipient: string; status: { label: string; tone: Tone } }[]>(deliveries);
  const [last, setLast] = useState("");
  const set = (id: string, status: { label: string; tone: Tone }, message: string) => {
    setItems(current => current.map(item => item.id === id ? { ...item, status } : item));
    setLast(message);
  };
  return (
    <BrochureSection id="delivery" title="Delivery list and row menu" summary="Items with a status chip and a menu. Each menu command changes the status here; the message line reports it. Actions are disabled when they do not apply." components={["DeliveryList", "ActionMenu", "StatusChip"]}>
      <ExampleGrid>
        <Example title="With row menus" note="Open a row menu and choose a command." wide>
          <DeliveryList items={items} label="Product delivery"
            menu={item => [
              { label: `View ${item.name}`, onSelect: () => setLast(`Showing ${item.name}.`) },
              { label: "Mark as delivered", onSelect: () => set(item.id, { label: "Approved", tone: "green" }, `${item.name} marked as delivered.`) },
              { label: "Cancel delivery", tone: "danger", onSelect: () => set(item.id, { label: "Cancelled", tone: "red" }, `${item.name} cancelled.`) },
            ]} />
          <p className="brochure-note" role="status" aria-live="polite">{last || "No action yet."}</p>
        </Example>
        <Example title="Empty list" note="The message says what to do next.">
          <DeliveryList items={[]} label="Empty deliveries" empty="No deliveries scheduled this week." />
        </Example>
        <Example title="Action menu alone" note="Trigger opens a menu; Escape or an outside click closes it. The disabled item cannot be chosen.">
          <ActionMenu label="Open menu for example row" items={[{ label: "Edit", onSelect: () => setLast("Edit chosen.") }, { label: "Archive", disabled: true, onSelect: () => undefined }, { label: "Delete", tone: "danger", onSelect: () => setLast("Delete chosen.") }]}>
            <span className="brochure-chip">Open menu</span>
          </ActionMenu>
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Connected service rows with switches; the switch, segmented choice and stat band cover the settings-style controls. */
export function ControlsBrochure() {
  const [state, setState] = useState(() => Object.fromEntries(accounts.map(account => [account.id, account.connected])));
  const [on, setOn] = useState(true);
  const [period, setPeriod] = useState<"12h" | "day" | "week">("day");
  const [selected, setSelected] = useState("");
  return (
    <BrochureSection id="controls" title="Switches, segmented choice and connected accounts" summary="Settings-style controls. A switch turns one thing on or off and announces its state; a segmented control chooses one of a few options; connected accounts pair a switch with a description." components={["Switch", "SegmentedControl", "ConnectedAccounts", "StatBand"]}>
      <ExampleGrid>
        <Example title="Switch" note="On, off and disabled. Tab to a switch and press Space to change it.">
          <div className="brochure-row">
            <Switch checked={on} onChange={setOn} label="Email digests" />
            <Switch checked={false} onChange={() => undefined} label="Off example" />
            <Switch checked disabled onChange={() => undefined} label="Locked on" />
          </div>
          <p className="brochure-note">Email digests is {on ? "on" : "off"}.</p>
        </Example>
        <Example title="Segmented choice" note="Tab moves between the options; Enter or Space chooses one.">
          <SegmentedControl label="Period" value={period} clearable={false} onChange={next => next && setPeriod(next)}
            options={[{ value: "12h", label: "12 hours" }, { value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
          <SegmentedControl label="Locked period" value="day" disabled onChange={() => undefined} options={[{ value: "day", label: "Day" }, { value: "week", label: "Week" }]} />
        </Example>
        <Example title="Connected accounts" note="Each row has a description and a switch. The notice explains a security step." wide>
          <ConnectedAccounts accounts={accounts.map(account => ({ ...account, connected: state[account.id] ?? false }))}
            notice="Two-factor authentication adds an extra layer of security. Turn it on in account settings."
            onChange={(id, next) => { setState(current => ({ ...current, [id]: next })); setSelected(`${accounts.find(account => account.id === id)?.name} ${next ? "connected" : "disconnected"}.`); }} />
          <p className="brochure-note" role="status" aria-live="polite">{selected || "No change yet."}</p>
        </Example>
        <Example title="Stat band" note="Counts in tinted cells. Tones separate the figures without colour alone.">
          <StatBand items={[{ label: "User sign-in", value: "36,899", tone: 1 }, { label: "Admin sign-in", value: "75", tone: 2 }, { label: "Failed attempts", value: "291", tone: 4 }]} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Files: list with download links and an empty list, upload card with success and error messages, and the dated activity strip. */
export function FilesBrochure() {
  const [day, setDay] = useState(dateDays[1].key);
  const [uploaded, setUploaded] = useState("");
  return (
    <BrochureSection id="files" title="Files, upload and dated activity" summary="A list of files with size, date and owner; an upload card that reports what was chosen; and a week strip that shows the day's events. Nothing is sent or stored by these examples." components={["FileList", "FileUploadCard", "DatedActivity", "UploadDropzone"]}>
      <ExampleGrid>
        <Example title="File list" note="Each file has a download link with its name in the label.">
          <FileList files={files} />
        </Example>
        <Example title="Empty file list" note="Shown before the first upload.">
          <FileList files={[]} label="Empty file list" />
        </Example>
        <Example title="Upload card" note="Choose files, then press Upload. The success message lists what was chosen; the dropzone refuses a second file here." wide>
          <FileUploadCard label="Upload files" maxFiles={3} onUpload={chosen => setUploaded(`${chosen.length} file${chosen.length === 1 ? "" : "s"} ready. Nothing was sent.`)} />
          {uploaded && <div role="status"><Alert tone="success">{uploaded}</Alert></div>}
        </Example>
        <Example title="Dated activity" note="Choose a day. Days with events have a dot; a day without events says so." wide>
          <DatedActivity days={dateDays} selected={day} onSelect={setDay} events={dateEvents} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Alerts, empty, loading and error panels, button loading, and a record table in its loading, empty and error states. */
export function StatesBrochure() {
  const [retries, setRetries] = useState(0);
  const columns: DataTableColumn<(typeof orders)[number]>[] = [
    { key: "id", header: "Order ID", sortable: true, render: row => row.id },
    { key: "user", header: "User", render: row => row.user },
    { key: "status", header: "Status", render: row => <StatusChip tone={row.status.tone}>{row.status.label}</StatusChip> },
  ];
  return (
    <BrochureSection id="states" title="Feedback and data states" summary="How a region tells the reader what is happening: a status message while loading, an empty message when there is nothing, an alert when something went wrong, and a success note when it worked. Each state is announced with the right role." components={["Alert", "EmptyState", "LoadingState", "ErrorState", "Button", "RecordDataTable"]}>
      <ExampleGrid>
        <Example title="Alerts" note="Info is a status message; success is a status with a green tint; error is announced as an alert.">
          <div className="brochure-stack">
            <Alert>Info: your changes apply after the next sync.</Alert>
            <Alert tone="success">Success: the invitation was sent.</Alert>
            <Alert tone="error">Error: the password must be 8 characters or more.</Alert>
          </div>
        </Example>
        <Example title="Empty, loading and error panels" note="Three panels for a region that has no data yet.">
          <div className="brochure-stack">
            <EmptyState>No players match these filters. Clear a filter to see more.</EmptyState>
            <LoadingState />
            <ErrorState>Players could not be loaded. Check the connection and try again.</ErrorState>
          </div>
        </Example>
        <Example title="Button loading" note="Loading disables the button and marks it busy until the request finishes.">
          <div className="brochure-row">
            <Button loading>Saving</Button>
            <Button variant="secondary" disabled>Disabled</Button>
          </div>
        </Example>
        <Example title="Table: loading, empty and error" note="The same table shows each state in place of its rows." wide>
          <div className="brochure-table-states">
            <RecordDataTable label="Loading orders" columns={columns} rows={[]} rowKey={row => row.id} pageSize={10} onPageSizeChange={() => undefined} loading recordNoun={["order", "orders"]} />
            <RecordDataTable label="Empty orders" columns={columns} rows={[]} rowKey={row => row.id} pageSize={10} onPageSizeChange={() => undefined} emptyMessage="No orders in this period." recordNoun={["order", "orders"]} />
            <RecordDataTable label="Error orders" columns={columns} rows={[]} rowKey={row => row.id} pageSize={10} onPageSizeChange={() => undefined} error="Orders could not be loaded." onRetry={() => setRetries(count => count + 1)} recordNoun={["order", "orders"]} />
          </div>
          <p className="brochure-note" role="status">{retries ? `Retry pressed ${retries} time${retries === 1 ? "" : "s"}.` : "Press Try again in the error table to see the retry."}</p>
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}
