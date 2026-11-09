import { useState } from "react";
import { Avatar, AvatarGroup, BarChart, Button, CardGrid, ChartLegend, DonutChart, EmptyState, KanbanBoard, KpiCard, KpiRow, LineChart, moveCard, orderColumns, PromoArtwork, PromoCard, ProfileSummary, ProjectCard, Tabs, WorldMap } from "../src/components";
import type { KanbanColumnData } from "../src/components";
import { BrochureSection, chartStateFor, DataState, Example, ExampleGrid, StateChooser } from "./brochure-kit";
import { kanbanColumns, locationMarkers, months, people, projectionSeries, projects, projectStatusSegments, revenueSeries, salesSegments, tasksOverview, yearMonths, agentsSeries } from "./dashboard-fixtures";

/** Headline figures: neutral and accent tints, deltas, and a linked card. */
export function KpiBrochure() {
  return (
    <BrochureSection id="kpi" title="KPI cards" summary="Headline figure with an optional change. Use the accent tint for the figure to read first. A card becomes a link when it opens a page; hover and keyboard focus show it." components={["KpiCard", "KpiRow"]}>
      <ExampleGrid>
        <Example title="Row of four" note="Neutral and accent tints; upward and downward deltas, announced as increase or decrease.">
          <KpiRow>
            <KpiCard label="Views" value="3,781" icon="eye" delta={{ value: "+11.0%", direction: "up" }} tone="accent" />
            <KpiCard label="Customers" value="1,219" icon="users" delta={{ value: "−0.03%", direction: "down" }} />
            <KpiCard label="Orders" value="316" icon="cart" delta={{ value: "+6.0%", direction: "up" }} />
            <KpiCard label="Revenue" value="$695" icon="currency" delta={{ value: "+15.03%", direction: "up" }} tone="accent" />
          </KpiRow>
        </Example>
        <Example title="Linked card" note="The whole card is one link. Tab to it to see the focus ring; hover lifts the tint.">
          <KpiRow>
            <KpiCard label="Open projects" value="29" icon="folder" href="#projects" delta={{ value: "+10.52%", direction: "up" }} />
          </KpiRow>
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Line, grouped and stacked bar, highlighted bar, and donut charts, each with a legend, tooltips and a table view. */
export function ChartBrochure() {
  const [state, setState] = useState<DataState>("ready");
  const chartState = chartStateFor(state, () => setState("ready"));
  return (
    <BrochureSection id="charts" title="Charts" summary="Plots with a colour key for two or more series, hover and keyboard tooltips (arrow keys, Home, End, Escape), and a table of the same figures. Choose a data state to see the loading, empty and error panels." components={["LineChart", "BarChart", "DonutChart", "ChartFigure", "ChartLegend"]}>
      <StateChooser value={state} onChange={setState} />
      <ExampleGrid>
        <Example title="Line, two series" note="Dashed line is the comparison series. Hover or use the arrow keys on the plot.">
          <LineChart title="Revenue" description="Current period against the previous period, in US dollars." categories={months} series={revenueSeries}
            valueFormat={value => `$${Math.round(value / 1000)}K`} tooltipValue={value => `$${value.toLocaleString("en-US")}`} state={chartState} />
        </Example>
        <Example title="Grouped bars" note="Two series side by side; the legend names each one.">
          <BarChart title="Projections vs actuals" description="Monthly projection and actual, in US dollars." categories={months} series={projectionSeries}
            valueFormat={value => `$${Math.round(value / 1000)}K`} tooltipValue={value => `$${value.toLocaleString("en-US")}`} state={chartState} />
        </Example>
        <Example title="Stacked bars" note="Parts of one total, stacked with a 2 px gap between segments.">
          <BarChart title="Agents and clients" description="Stacked by role, per month." categories={yearMonths} series={agentsSeries} stacked state={chartState} />
        </Example>
        <Example title="Highlighted bar" note="A single series; the highlight pre-selects one bar and needs no legend.">
          <BarChart title="Tasks overview" description="Tasks completed per month, in thousands. August is highlighted." categories={yearMonths} series={[{ label: "Tasks", values: tasksOverview, tone: 1 }]}
            highlight={7} valueFormat={value => `${value}K`} tooltipValue={value => `${value}K tasks`} state={chartState} />
        </Example>
        <Example title="Donut with legend" note="Hover or focus a legend row to highlight its segment.">
          <DonutChart title="Total sales" description="Share of sales by channel." segments={salesSegments} centerValue="30.8%" centerLabel="Direct" valueFormat={value => `$${value.toFixed(2)}`} state={chartState} />
        </Example>
        <Example title="Colour key on its own" note="The legend used by every multi-series chart.">
          <ChartLegend items={[{ label: "Current period", tone: 1 }, { label: "Previous period", tone: "muted", dashed: true }, { label: "Projections", tone: 2 }]} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Land map with value bubbles. Bubbles are buttons: hover or focus shows the value, and a click selects one. */
export function MapBrochure() {
  const [place, setPlace] = useState<string | undefined>("nyc");
  const [state, setState] = useState<DataState>("ready");
  const chartState = chartStateFor(state, () => setState("ready"));
  return (
    <BrochureSection id="map" title="Location map" summary="Land outline with a bubble per location, sized by value. Select a bubble to highlight it; the list below the map and the table view give the same figures." components={["WorldMap", "markerPosition"]}>
      <StateChooser value={state} onChange={setState} />
      <ExampleGrid>
        <Example title="Selectable bubbles" note="Choose a bubble. Focus and hover show its name and value." wide>
          <WorldMap title="Revenue by location" description="Bubble size follows revenue." markers={locationMarkers} selectedId={place} onSelect={marker => setPlace(marker.id)}
            valueFormat={value => `$${value}K`} tooltipValue={value => `$${value}K`} state={chartState} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Project cards with progress and team, plus avatars and the avatar group. */
export function ProjectsBrochure() {
  return (
    <BrochureSection id="projects" title="Project cards and avatars" summary="A project with its due date, team, progress and task count. Avatars show initials on a tone; the group collapses extra people into a count and names everyone for screen readers." components={["ProjectCard", "Avatar", "AvatarGroup", "CardGrid"]}>
      <Example title="Project cards" note="Four statuses: pending, completed, in progress, and pending with a long title." wide>
        <CardGrid min={240}>
          {projects.map(project => (
            <ProjectCard key={project.id} title={project.title} icon={project.icon} dueDate={project.due} team={project.team} progress={project.progress}
              completed={project.completed} total={project.total} status={project.status} />
          ))}
        </CardGrid>
      </Example>
      <ExampleGrid>
        <Example title="Avatar sizes and tones" note="Small, medium and large. Tones keep the initials legible on each tint.">
          <div className="brochure-row">
            <Avatar name="Small Tone" size="sm" tone={1} />
            <Avatar name="Medium Tone" size="md" tone={2} />
            <Avatar name="Large Tone" size="lg" tone={3} />
            <Avatar name="Fourth Tone" size="md" tone={4} />
          </div>
        </Example>
        <Example title="Avatar group" note="Three shown and a count for the rest. The accessible name lists everyone.">
          <AvatarGroup people={people.slice(0, 6)} max={3} size="md" />
        </Example>
        <Example title="Nobody assigned" note="Empty group: the accessible name says nobody is assigned.">
          <AvatarGroup people={[]} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}

/** Kanban board: drag cards within and across columns, drag columns by their handle, keyboard moves on the handles, and an empty column. */
export function KanbanBrochure() {
  const [columns, setColumns] = useState<KanbanColumnData[]>(kanbanColumns);
  const [reviewColumns, setReviewColumns] = useState<KanbanColumnData[]>([
    { id: "backlog", title: "Backlog", tone: 1, cards: [{ id: "r1", title: "Wire up notifications", tag: "Feature", tagTone: 2, description: "Connect the activity feed.", people: [people[0]], comments: 1, attachments: 0 }] },
    { id: "blocked", title: "Blocked", tone: 4, cards: [] },
  ]);
  return (
    <BrochureSection id="kanban" title="Kanban board" summary="Columns of task cards. Drag a card within its column or to another; drag a column by the handle in its head. From the keyboard, focus a handle, press Space, move with the arrow keys and press Space again; Escape puts it back. Each move is announced." components={["KanbanBoard", "KanbanColumn", "TaskCard", "moveCard", "orderColumns", "useBoardArrangement"]}>
      <Example title="Targets board" note="Drag a card or a column, or use the handles with the keyboard. Reset restores the sample tasks." wide>
        <KanbanBoard label="Targets board" columns={columns} onMove={(cardId, columnId, index) => setColumns(current => moveCard(current, cardId, columnId, index))}
          onColumnsReorder={ids => setColumns(current => orderColumns(current, ids))}
          toolbar={<div className="brochure-row"><Button variant="secondary" size="small" onClick={() => setColumns(kanbanColumns)}>Reset board</Button></div>} />
      </Example>
      <Example title="Empty column" note="Blocked has no tasks yet. Drag a card onto it to see the drop hint." wide>
        <KanbanBoard label="Review board" columns={reviewColumns} onMove={(cardId, columnId, index) => setReviewColumns(current => moveCard(current, cardId, columnId, index))} />
      </Example>
    </BrochureSection>
  );
}

/** Tabs with arrow, Home and End keys and linked panels. Panels without content use the empty state. */
export function TabsBrochure() {
  const [tab, setTab] = useState("overview");
  const tabs = [{ label: "Overview", value: "overview" }, { label: "Targets", value: "targets" }, { label: "Budget", value: "budget" }];
  return (
    <BrochureSection id="tabs" title="Tabs" summary="Switch between related views. Arrow keys move between tabs and the selection follows focus. The panel is linked to its tab for assistive technology." components={["Tabs"]}>
      <Example title="Project views" note="Use the arrow keys after focusing a tab." wide>
        <Tabs tabs={tabs} active={tab} onChange={setTab} id="brochure-tabs" panelId="brochure-tabs-panel" label="Project views" />
        <div id="brochure-tabs-panel" role="tabpanel" aria-labelledby={`brochure-tabs-tab-${tab}`} className="brochure-tabpanel">
          {tab === "overview" && <p>Totals, recent changes and the team for this project.</p>}
          {tab === "targets" && <p>Targets and their progress, grouped by status.</p>}
          {tab === "budget" && <EmptyState>No budget lines yet. Add a line to start tracking spend.</EmptyState>}
        </div>
      </Example>
    </BrochureSection>
  );
}

/** Profile summary with a completion meter, headline figures and actions; promo card with its artwork and request state. */
export function ProfileBrochure() {
  const [requested, setRequested] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <BrochureSection id="profile" title="Profile and promo" summary="Identity, completion and headline figures in one card, and a promotion card with artwork and actions. The request button is disabled once the request is sent." components={["ProfileSummary", "PromoCard", "PromoArtwork"]}>
      <ExampleGrid>
        <Example title="Profile summary" note={saved ? "Saved in this example only." : "Edit profile is a focusable action."} wide>
          <ProfileSummary name="Jordan Ellis" role="Developer" location="Rochester, NY" email="jordan@example.com" completion={75}
            stats={[{ label: "Earnings", value: "$4,500" }, { label: "Projects", value: "75" }, { label: "Success rate", value: "60%" }]}
            actions={<Button variant="secondary" size="small" onClick={() => setSaved(true)}>Edit profile</Button>} />
        </Example>
        <Example title="Promo with artwork" note="Learn more is an outline action; Try now changes to Requested and is disabled.">
          <PromoCard title="Have you tried the new mobile application?" text="Check your projects and targets on the go. Your data stays in sync." illustration={<PromoArtwork />}
            actions={<>
              <Button variant="secondary" size="small">Learn more</Button>
              <Button size="small" disabled={requested} onClick={() => setRequested(true)}>{requested ? "Requested" : "Try now"}</Button>
            </>} />
        </Example>
        <Example title="Promo without artwork" note="The illustration slot is optional.">
          <PromoCard title="Invite your team" text="Add teammates to this project to share targets and files." actions={<Button size="small">Invite team</Button>} />
        </Example>
      </ExampleGrid>
    </BrochureSection>
  );
}
