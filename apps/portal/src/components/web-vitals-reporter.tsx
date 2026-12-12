"use client";

import { useReportWebVitals } from "next/web-vitals";
import { VITALS_METRICS, vitalsRoute } from "@/lib/web-vitals";
import type { VitalsMetric, VitalsRoute, VitalsSample } from "@/lib/web-vitals";

/**
 * Issue #536 (PRD #535, decision 12): sends this page load's FCP, LCP, CLS, TTFB and INP to POST /api/web-vitals, for the 10 in-scope pages only.
 * The values belong to the page the browser loaded (a hard load), so the route comes from the navigation entry, not from the current path after in-app
 * navigation. Values wait in memory and go in one beacon when the tab is hidden or closed (LCP, CLS and INP are final only then). No user or page details are sent.
 */
let route: VitalsRoute | null | undefined;
const pending = new Map<VitalsMetric, number>(), sent = new Set<VitalsMetric>();
let listening = false;

const landingRoute = () => {
  const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
  try { return vitalsRoute(new URL(entry?.name ?? location.href).pathname); } catch { return null; }
};

function flush() {
  if (!route || !pending.size) return;
  const samples: VitalsSample[] = [...pending].map(([metric, value]) => ({ metric, value }));
  for (const sample of samples) sent.add(sample.metric);
  pending.clear();
  const body = new Blob([JSON.stringify({ route, samples })], { type: "application/json" });
  try { if (!navigator.sendBeacon?.("/api/web-vitals", body)) void fetch("/api/web-vitals", { method: "POST", body, keepalive: true, credentials: "same-origin" }).catch(() => undefined); } catch { /* reporting never breaks the page */ }
}

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", flush);
}

export function WebVitalsReporter() {
  useReportWebVitals(metric => {
    if (route === undefined) route = landingRoute();
    // One value per metric per page load: a later report of a metric already sent (CLS again after the tab comes back) is not counted twice.
    if (!route || !(VITALS_METRICS as readonly string[]).includes(metric.name) || sent.has(metric.name as VitalsMetric)) return;
    pending.set(metric.name as VitalsMetric, metric.value);
    listen();
  });
  return null;
}
