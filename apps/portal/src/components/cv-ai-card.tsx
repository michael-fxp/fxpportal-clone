"use client";
import { useState } from "react";
import { ActionStack, Alert, SectionCard, StatusBadge, Switch } from "@fxp/design-system";
import type { CvAiState } from "@/server/cv-ai-setting";
import { activityTime } from "@/lib/activity-log";

/** "Off. CVs are read by fixed rules only." with who changed it last and when. */
export function cvAiStatus(state: CvAiState, zone?: string): string {
  const changed = state.since ? ` Changed ${activityTime(state.since, zone)}${state.byName ? ` by ${state.byName}` : ""}.` : "";
  return `${state.on ? "On. When the fixed rules miss a fact, the CV text is read by an AI model on Cloudflare." : "Off. CVs are read by fixed rules only."}${changed}`;
}

/** Issue #817: the AI reading switch in Settings, for admins (the page and the API check). Saved with PUT /api/settings/cv-ai. */
export function CvAiCard({ initial, sectionValue }: { initial: CvAiState; sectionValue: string }) {
  const [state, setState] = useState(initial), [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  async function save(enabled: boolean) {
    setBusy(true); setNotice(null);
    try {
      const response = await fetch("/api/settings/cv-ai", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled }) });
      const data = await response.json().catch(() => ({})) as { cvAi?: CvAiState; error?: string };
      if (!response.ok || !data.cvAi) { setNotice({ tone: "error", text: response.status < 500 && data.error || "AI reading could not be changed, so it is as it was. Try again." }); return; }
      setState(data.cvAi);
      setNotice({ tone: "success", text: data.cvAi.on ? "AI reading of CVs is on." : "AI reading of CVs is off." });
    } catch { setNotice({ tone: "error", text: "We could not reach the server, so AI reading is as it was. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <SectionCard
      id="settings-cv-ai"
      value={sectionValue}
      className="cv-ai-card"
      title="AI reading of CVs"
      badge={state.on ? <StatusBadge tone="success">ON</StatusBadge> : <StatusBadge tone="neutral">OFF</StatusBadge>}
      description="Fills in facts that the fixed rules miss when a player uploads a CV. The player checks and saves them."
    >
      <ActionStack notice={notice && <Alert tone={notice.tone}>{notice.text}</Alert>}>
        <div className="settings-inline-row">
          <div className="settings-inline-row__text">
            <strong className="settings-inline-row__label">Read CVs with AI</strong>
            <p className="muted" data-testid="cv-ai-status">{cvAiStatus(state)}</p>
            <p className="muted">Update the privacy policy before you turn this on. It must say that an AI model reads the CV.</p>
          </div>
          <Switch label="Read CVs with AI" checked={state.on} disabled={busy} onChange={next => void save(next)} />
        </div>
      </ActionStack>
    </SectionCard>
  );
}
