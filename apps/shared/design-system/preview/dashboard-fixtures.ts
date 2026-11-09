// SAMPLE DATA for the dashboard gallery only. Names, figures and files are invented for demonstration and are not real users or records.
import type { ChartTone } from "../src/components";
import type { Person } from "../src/components";

export const people: Person[] = [
  { name: "Natali Craig", tone: 1 }, { name: "Drew Cano", tone: 2 }, { name: "Andi Lane", tone: 3 },
  { name: "Koray Okumus", tone: 4 }, { name: "Kate Morrison", tone: 1 }, { name: "Melody Ross", tone: 2 },
  { name: "Jason Bourne", tone: 3 }, { name: "Marie Durant", tone: 4 }, { name: "Dan Wilson", tone: 1 },
];

export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
export const yearMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const revenueSeries = [
  { label: "Current period", values: [9800, 12200, 10400, 14700, 11900, 16300], tone: 1 as ChartTone },
  { label: "Previous period", values: [8600, 10100, 12900, 9800, 13400, 11200], tone: "muted" as ChartTone },
];
export const projectionSeries = [
  { label: "Projections", values: [4200, 5600, 3900, 6800, 5100, 7400], tone: 2 as ChartTone },
  { label: "Actuals", values: [3800, 6100, 4500, 5900, 6300, 6900], tone: 1 as ChartTone },
];
export const userSeries = [
  { label: "Current week", values: [3.2, 4.1, 3.6, 5.2, 4.4, 5.6, 4.9], tone: 2 as ChartTone },
  { label: "Previous week", values: [2.6, 3.4, 4.0, 3.1, 4.8, 3.9, 4.2], tone: "muted" as ChartTone },
];

export const salesSegments = [
  { label: "Direct", value: 300.56, tone: 1 as ChartTone }, { label: "Affiliate", value: 135.18, tone: 2 as ChartTone },
  { label: "Sponsored", value: 48.96, tone: 4 as ChartTone }, { label: "E-mail", value: 154.02, tone: 3 as ChartTone },
];
export const projectStatusSegments = [
  { label: "Completed", value: 484, tone: 3 as ChartTone }, { label: "In progress", value: 189, tone: 2 as ChartTone }, { label: "Behind", value: 42, tone: 4 as ChartTone },
];
export const deviceSegments = [
  { label: "Linux", value: 4200, tone: 2 as ChartTone }, { label: "Android", value: 3100, tone: 3 as ChartTone }, { label: "iOS", value: 1800, tone: 1 as ChartTone },
  { label: "Windows", value: 5600, tone: 2 as ChartTone }, { label: "Mac", value: 2100, tone: 4 as ChartTone }, { label: "Other", value: 3400, tone: 3 as ChartTone },
];
export const deviceCategories = ["Linux", "Android", "iOS", "Windows", "Mac", "Other"];

export const tasksOverview = [14, 19, 11, 22, 9, 17, 13, 21.5, 12, 16, 8, 20];
export const agentsSeries = [
  { label: "Agents", values: [42, 61, 35, 58, 46, 72, 40, 66, 52, 49, 38, 60], tone: 1 as ChartTone },
  { label: "Clients", values: [18, 24, 30, 21, 33, 27, 19, 35, 22, 29, 31, 26], tone: 2 as ChartTone },
];

/** Revenue by city, in thousands of dollars (sample). Coordinates are approximate city centres. */
export const locationMarkers = [
  { id: "nyc", label: "New York", latitude: 40.7, longitude: -74.0, value: 72, tone: 1 as ChartTone },
  { id: "sfo", label: "San Francisco", latitude: 37.8, longitude: -122.4, value: 39, tone: 2 as ChartTone },
  { id: "syd", label: "Sydney", latitude: -33.9, longitude: 151.2, value: 25, tone: 3 as ChartTone },
  { id: "sin", label: "Singapore", latitude: 1.35, longitude: 103.8, value: 61, tone: 4 as ChartTone },
  { id: "lon", label: "London", latitude: 51.5, longitude: -0.1, value: 48, tone: 1 as ChartTone },
];

export const products = [
  { id: "p1", name: "ASUS Ridley High Waist", price: "$79.49", quantity: 82, amount: "$6,518.18" },
  { id: "p2", name: "Marco Lightweight Shirt", price: "$128.50", quantity: 37, amount: "$4,754.50" },
  { id: "p3", name: "Half Sleeve Shirt", price: "$39.99", quantity: 64, amount: "$2,559.36" },
  { id: "p4", name: "Lightweight Jacket", price: "$20.00", quantity: 184, amount: "$3,680.00" },
  { id: "p5", name: "Marco Shoes", price: "$28.49", quantity: 64, amount: "$1,823.36" },
];

export const orders = [
  { id: "#CM9801", user: "Natali Craig", project: "Landing Page", address: "Meadow Lane Oakland", date: "Just now", status: { label: "In progress", tone: "blue" as const } },
  { id: "#CM9802", user: "Kate Morrison", project: "CRM Admin pages", address: "Larry San Francisco", date: "2 minutes ago", status: { label: "Complete", tone: "green" as const } },
  { id: "#CM9803", user: "Drew Cano", project: "Client Project", address: "Bagwell Avenue Ocala", date: "1 hour ago", status: { label: "Pending", tone: "amber" as const } },
  { id: "#CM9804", user: "Orlando Diggs", project: "Admin Dashboard", address: "Washburn Baton Rouge", date: "Yesterday", status: { label: "Approved", tone: "green" as const } },
  { id: "#CM9805", user: "Andi Lane", project: "Landing Page", address: "Nest Lane Olivette", date: "Feb 2, 2026", status: { label: "Rejected", tone: "red" as const } },
  { id: "#CM9806", user: "Natali Craig", project: "Landing Page", address: "Meadow Lane Oakland", date: "Just now", status: { label: "In progress", tone: "blue" as const } },
  { id: "#CM9807", user: "Koray Okumus", project: "Client Project", address: "Larry San Francisco", date: "3 days ago", status: { label: "Complete", tone: "green" as const } },
];

export const taskRows = [
  { id: "t1", title: "Coffee detail page", assigned: [people[0], people[1]], time: "3h 20min", status: { label: "In progress", tone: "blue" as const } },
  { id: "t2", title: "Drinking bottle graphics", assigned: [people[2]], time: "12h 21min", status: { label: "Completed", tone: "green" as const } },
  { id: "t3", title: "App design and development", assigned: [people[3], people[4], people[5], people[6]], time: "76h 05min", status: { label: "Pending", tone: "amber" as const } },
  { id: "t4", title: "Poster illustration design", assigned: [people[7]], time: "26h 58min", status: { label: "Approved", tone: "green" as const } },
  { id: "t5", title: "App UI design", assigned: [people[8]], time: "17h 22min", status: { label: "Rejected", tone: "red" as const } },
];

export const stockRows = [
  { id: "s1", item: "ASUS Ridley High Waist", price: "$79.49", quantity: 82, status: { label: "In progress", tone: "blue" as const } },
  { id: "s2", item: "Marco Lightweight Shirt", price: "$128.50", quantity: 37, status: { label: "Completed", tone: "green" as const } },
  { id: "s3", item: "Half Sleeve Shirt", price: "$39.99", quantity: 64, status: { label: "Pending", tone: "amber" as const } },
  { id: "s4", item: "Lightweight Jacket", price: "$20.00", quantity: 184, status: { label: "Completed", tone: "green" as const } },
  { id: "s5", item: "Marco Shoes", price: "$28.49", quantity: 64, status: { label: "In progress", tone: "blue" as const } },
];

export const deliveries = [
  { id: "d1", name: "Hanes Women's Perfect-T Long Sleeve Tee", recipient: "Jason Bourne", status: { label: "In progress", tone: "blue" as const } },
  { id: "d2", name: "Timeson Women's V Neck Short Sleeve Blouse", recipient: "Marie Durant", status: { label: "Pending", tone: "amber" as const } },
  { id: "d3", name: "Timeson Women's V Neck Short Sleeve Blouse, curved hem", recipient: "Dan Wilson", status: { label: "Approved", tone: "green" as const } },
];

export const projects = [
  { id: "pr1", title: "SnowUI", icon: "bolt" as const, due: "Jan 12, 2026", team: people.slice(0, 3), progress: 75, completed: 36, total: 49, status: { label: "Pending", tone: "amber" as const } },
  { id: "pr2", title: "Coffee detail page", icon: "cart" as const, due: "Nov 26, 2026", team: people.slice(3, 6), progress: 100, completed: 36, total: 36, status: { label: "Completed", tone: "green" as const } },
  { id: "pr3", title: "Drinking bottle graphics", icon: "star" as const, due: "Oct 12, 2026", team: people.slice(2, 4), progress: 43, completed: 9, total: 21, status: { label: "In progress", tone: "blue" as const } },
  { id: "pr4", title: "Landing page design", icon: "globe" as const, due: "Jun 20, 2022", team: people.slice(0, 4), progress: 36, completed: 5, total: 23, status: { label: "Pending", tone: "amber" as const } },
];

export const kanbanColumns = [
  { id: "todo", title: "Yet to start", eyebrow: "Backlog", tone: 1 as ChartTone, cards: [
    { id: "k1", code: "CS-12", priority: "high" as const, due: "Jun 14", title: "Meeting with customer", tag: "Technical discussion", tagTone: 1 as ChartTone, description: "Discuss project scope, tasks and team roles with the client.", people: [people[0]], comments: 6, attachments: 13 },
    { id: "k2", title: "User Testing", tag: "User experience", tagTone: 2 as ChartTone, description: "Gather feedback from real users on the new checkout flow.", people: [people[1], people[2]], comments: 9, attachments: 19 },
    { id: "k3", title: "Sales report page", tag: "Collaboration", tagTone: 3 as ChartTone, description: "Show weekly and monthly sales with filters and export.", people: [people[3]], comments: 8, attachments: 27 },
  ] },
  { id: "doing", title: "In progress", eyebrow: "In flight", tone: 2 as ChartTone, cards: [
    { id: "k4", code: "RP-07", priority: "medium" as const, due: "Jun 18", title: "Sales report page", tag: "Code quality", tagTone: 4 as ChartTone, description: "Refactor the report query and add tests for edge cases.", people: [people[4], people[5]], comments: 1, attachments: 4 },
    { id: "k5", title: "Meeting with customer", tag: "Feature development", tagTone: 2 as ChartTone, description: "Confirm release dates and sign off the second milestone.", people: [people[6], people[7], people[8]], comments: 4, attachments: 4 },
  ] },
  { id: "done", title: "Completed", eyebrow: "Released", tone: 3 as ChartTone, cards: [
    { id: "k6", code: "BR-02", priority: "low" as const, title: "Branding Logo", tag: "Performance optimization", tagTone: 3 as ChartTone, description: "Final logo files delivered in all sizes and colour variants.", people: [people[0]], comments: 3, attachments: 8 },
    { id: "k7", title: "To check User Management", tag: "Bug fixing", tagTone: 1 as ChartTone, description: "Check the admin user list after the permissions update.", people: [people[1], people[2]], comments: 2, attachments: 6 },
  ] },
];

export const notifications = [
  { id: "n1", title: "You fixed a bug.", time: "Just now", unread: true },
  { id: "n2", title: "New user registered.", time: "59 minutes ago", unread: true },
  { id: "n3", title: "You fixed a bug.", time: "12 hours ago", unread: true },
  { id: "n4", title: "Andi Lane subscribed to you.", time: "Today, 11:59 AM" },
];

export const activities = [
  { id: "a1", person: people[0], text: "Changed the style.", time: "Just now" },
  { id: "a2", person: people[1], text: "Released a new version.", time: "59 minutes ago" },
  { id: "a3", person: people[2], text: "Submitted a bug.", time: "12 hours ago" },
  { id: "a4", person: people[3], text: "Modified A data in Page X.", time: "Today, 11:59 AM" },
  { id: "a5", person: people[4], text: "Deleted a page in Project X.", time: "Feb 2, 2026" },
];

export const dateDays = [
  { key: "2026-08-22", weekday: "Su", day: 22 }, { key: "2026-08-23", weekday: "Mo", day: 23, hasEvents: true },
  { key: "2026-08-24", weekday: "Tu", day: 24, hasEvents: true }, { key: "2026-08-25", weekday: "We", day: 25 },
  { key: "2026-08-26", weekday: "Th", day: 26 }, { key: "2026-08-27", weekday: "Fr", day: 27, hasEvents: true }, { key: "2026-08-28", weekday: "Sa", day: 28 },
];
export const dateEvents = [
  { id: "e1", dayKey: "2026-08-23", title: "Edited the details of Project X", time: "5m ago", person: people[0] },
  { id: "e2", dayKey: "2026-08-23", title: "Changed the status of Project X", time: "1:12 AM", person: people[1] },
  { id: "e3", dayKey: "2026-08-24", title: "Submitted a bug", time: "Yesterday, 12:39 AM", person: people[2] },
  { id: "e4", dayKey: "2026-08-27", title: "Modified A data in Page X", time: "Last Thursday, 3:34 AM", person: people[3] },
];

export const files = [
  { id: "f1", name: "Project tech requirements.pdf", size: "5.6 MB", date: "2 days ago", owner: "Carla Kim", href: "#", kind: "file-pdf" as const },
  { id: "f2", name: "Dashboard-design.jpg", size: "2.3 MB", date: "1 day ago", owner: "Marcus Blake", href: "#", kind: "file-image" as const },
  { id: "f3", name: "Completed FurStibe branding proposal.zip", size: "4.0 MB", date: "1 day ago", owner: "Terry Berry", href: "#", kind: "file-archive" as const },
  { id: "f4", name: "Create Project Wireframes.xls", size: "2.5 MB", date: "2 days ago", owner: "Ruth Bloom", href: "#", kind: "file-doc" as const },
];

export const accounts = [
  { id: "google", name: "Google", description: "Plan properly your workflow", monogram: "G", connected: true },
  { id: "github", name: "GitHub", description: "Keep eye on your repositories", monogram: "GH", connected: true },
  { id: "slack", name: "Slack", description: "Integrate project discussions", monogram: "S", connected: false },
];
