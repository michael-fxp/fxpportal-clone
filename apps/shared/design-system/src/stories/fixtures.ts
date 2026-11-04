// Sample data for the stories only. Names and figures are invented.
import type { ChartTone } from "../components/charts";
import type { MapMarker } from "../components/world-map";
import type { KanbanColumnData } from "../components/kanban";
import type { Person } from "../components/people";

export const people: Person[] = [
  { name: "Jordan Ellis", tone: 1, online: true },
  { name: "Maya Chen", tone: 2 },
  { name: "Sam Okafor", tone: 3, online: true },
  { name: "Lena Ruiz", tone: 4 },
];

export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];

export const revenueSeries = [
  { label: "Revenue", values: [42, 48, 45, 58, 63, 71], tone: 1 as ChartTone },
  { label: "Target", values: [40, 44, 50, 52, 58, 65], tone: 2 as ChartTone },
];

export const mapMarkers: MapMarker[] = [
  { id: "ph", label: "Philippines", latitude: 12.9, longitude: 121.8, value: 1280, tone: 1 },
  { id: "uk", label: "United Kingdom", latitude: 54, longitude: -2, value: 860, tone: 2 },
  { id: "us", label: "United States", latitude: 39.8, longitude: -98.6, value: 1540, tone: 3 },
  { id: "br", label: "Brazil", latitude: -14.2, longitude: -51.9, value: 420, tone: 4 },
];

export const kanbanColumns: KanbanColumnData[] = [
  { id: "todo", title: "To do", tone: 4, cards: [
    { id: "t1", title: "Collect club references", tag: "Admin", tagTone: 2, people: [people[1]] },
    { id: "t2", title: "Check CV upload", tag: "Review", tagTone: 3 },
  ] },
  { id: "doing", title: "In progress", tone: 1, cards: [
    { id: "t3", title: "Verify payment receipt", tag: "Finance", tagTone: 1, people: [people[0], people[2]] },
  ] },
  { id: "done", title: "Done", tone: 3, cards: [
    { id: "t4", title: "Approve player profile", tag: "Approved", tagTone: 3, people: [people[3]] },
  ] },
];

/** Detail page (plan 0068): a player's recent activity, newest first. */
export const detailActivity = [
  { id: "a1", date: "Sep 14, 2026", title: "Highlights uploaded (v3)", time: "2h ago", tone: "success" as const },
  { id: "a2", date: "Sep 12, 2026", title: "Player data received", time: "2 days ago", tone: "success" as const },
  { id: "a3", date: "Sep 10, 2026", title: "CV sent for review", time: "4 days ago", tone: "info" as const },
  { id: "a4", date: "Sep 08, 2026", title: "Payment confirmed", time: "6 days ago", tone: "success" as const },
  { id: "a5", date: "Sep 05, 2026", title: "Onboarding completed", time: "9 days ago", tone: "success" as const },
];
