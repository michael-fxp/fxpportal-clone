// Sample data for the stories only. Names and figures are invented.
import type { ChartTone } from "../components/charts";
import type { MapMarker } from "../components/world-map";
import type { KanbanColumnData } from "../components/kanban";
import type { Person } from "../components/avatar";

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
  { id: "building", title: "Building", eyebrow: "In flight", tone: 4, cards: [
    { id: "t1", code: "DS-31", estimate: "8 pts", priority: "high", title: "Refresh component tokens", description: "Reconcile radius, shadow and neutral colour tokens across the portal.", labels: ["Design system"], people: [people[1]], due: "Aug 25" },
    { id: "t2", code: "UI-19", estimate: "5 pts", priority: "medium", title: "Dark mode polish", description: "Audit contrast, chart colours and empty states for the dark theme.", labels: ["Theme", "A11y"], people: [people[0]], due: "Aug 28" },
  ] },
  { id: "review", title: "QA Review", eyebrow: "Validate", tone: 2, cards: [
    { id: "t3", code: "QA-04", estimate: "3 pts", priority: "medium", title: "Invite flow regression", description: "Verify invites, role changes and expired links.", labels: ["QA"], people: [people[2]], due: "Sep 06" },
  ] },
  { id: "shipped", title: "Shipped", eyebrow: "Released", tone: 3, cards: [
    { id: "t4", code: "OPS-01", estimate: "5 pts", priority: "high", title: "Preview pipeline", description: "Isolated preview builds for every change.", labels: ["CI"], people: [people[3]], due: "Sep 25" },
    { id: "t5", code: "GIT-02", estimate: "1 pt", priority: "low", title: "Initial registry import", labels: ["Registry"], people: [people[1], people[2]], due: "Sep 20", comments: 2, attachments: 1 },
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
