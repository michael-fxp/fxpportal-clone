/**
 * SAMPLE DATA for the dashboard home page. Shapes match what a future API would return,
 * so the real response can replace this module without touching the components.
 */
import type { IconName, Tone } from "@fxp/design-system";

export type StatSample = { title: string; value: number; icon: IconName; rows: { value: number; label: string; tone: Tone }[] };
export type AttentionSample = { id: string; priority: { tone: Tone; label: string }; item: string; type: string; status: { tone: Tone; label: string }; action: string };

export const stats: StatSample[] = [
  { title: "Players", value: 248, icon: "players", rows: [{ value: 182, label: "Active", tone: "green" }, { value: 21, label: "Paused", tone: "amber" }, { value: 32, label: "Completed", tone: "blue" }, { value: 13, label: "Extended", tone: "gray" }] },
  { title: "Assets", value: 17, icon: "assets", rows: [{ value: 9, label: "CV Review", tone: "green" }, { value: 8, label: "Highlights Review", tone: "amber" }] },
  { title: "Requests", value: 12, icon: "requests", rows: [{ value: 7, label: "New", tone: "red" }, { value: 3, label: "In Review", tone: "amber" }, { value: 2, label: "Awaiting Response", tone: "blue" }] },
  { title: "Partners", value: 9, icon: "partners", rows: [{ value: 4, label: "Requests", tone: "red" }, { value: 3, label: "Feedback", tone: "amber" }, { value: 2, label: "Data Updates", tone: "green" }] },
  { title: "Messages", value: 7, icon: "messages", rows: [{ value: 3, label: "Urgent", tone: "red" }, { value: 4, label: "Unread", tone: "amber" }] },
  { title: "Opportunities", value: 36, icon: "opportunities", rows: [{ value: 24, label: "Posted", tone: "green" }, { value: 8, label: "In Review", tone: "amber" }, { value: 4, label: "Closed", tone: "gray" }] },
];

export const pathway: { label: string; value: number; tone: "dark" | "gold" }[] = [
  { label: "Asset Creation", value: 52, tone: "dark" },
  { label: "Profile Live", value: 76, tone: "dark" },
  { label: "Presenting", value: 63, tone: "dark" },
  { label: "In Discussions", value: 38, tone: "gold" },
  { label: "Offer Awaiting", value: 8, tone: "gold" },
  { label: "Signed", value: 20, tone: "gold" },
];

export const activity = {
  range: "Last 30 days",
  opportunitiesPosted: { value: 128, change: { value: "12%", direction: "up" as const } },
  playerRequests: { value: 64, change: { value: "9%", direction: "up" as const } },
};

export const needsAttention: AttentionSample[] = [
  { id: "1", priority: { tone: "red", label: "High" }, item: "James T. – Highlights", type: "Asset", status: { tone: "amber", label: "Review" }, action: "Review" },
  { id: "2", priority: { tone: "red", label: "High" }, item: "Daniel R. – Club Request", type: "Request", status: { tone: "red", label: "New" }, action: "Match" },
  { id: "3", priority: { tone: "red", label: "High" }, item: "Michael P. – CV", type: "Asset", status: { tone: "green", label: "Approval" }, action: "Approve" },
  { id: "4", priority: { tone: "amber", label: "Medium" }, item: "Partner Feedback", type: "Partner", status: { tone: "red", label: "Unread" }, action: "Open" },
  { id: "5", priority: { tone: "amber", label: "Medium" }, item: "3 player updates", type: "Players", status: { tone: "amber", label: "Pending" }, action: "View" },
];
