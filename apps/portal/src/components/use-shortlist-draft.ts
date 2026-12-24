"use client";
import { useEffect, useState } from "react";
import { createDraftSaver } from "@/lib/draft-saver";
import type { DraftStatus } from "@/lib/draft-saver";
import { failureMessage } from "@/lib/http";
import type { ShortlistAnswers } from "@/lib/shortlist-form";

export const DRAFT_LINE: Record<DraftStatus, string> = {
  idle: "Your answers are saved as you type.", saving: "Saving your draft…", saved: "Draft saved. It is not submitted yet.", failed: "Your draft is not saved yet. We will try again.",
};

/**
 * Issue #769 (Q5, Q10): the draft of a first fill-in (`url` missing: no draft). What is left unsent goes when the page is hidden, closed or left. `refusal`: the server takes no
 * more drafts (submitted elsewhere, or a new video was approved), with its reason.
 */
export function useShortlistDraft(url: string | undefined, videoKey: string | undefined) {
  const [state, setState] = useState<{ status: DraftStatus; refusal?: string }>({ status: "idle" });
  const [saver] = useState(() => (url ? createDraftSaver<ShortlistAnswers>({
    writer: Math.random().toString(36).slice(2, 14),
    onStatus: (status, refusal) => setState({ status, refusal }),
    send: async (answers, order, keepalive) => {
      const response = await fetch(url, { method: "PUT", keepalive, headers: { "content-type": "application/json" }, body: JSON.stringify({ videoKey, ...order, answers }) });
      if (response.ok) return { ok: true };
      return response.status === 409 ? { ok: false, final: await failureMessage(response) } : { ok: false };
    },
  }) : null));
  useEffect(() => {
    if (!saver) return;
    const hidden = () => { if (document.visibilityState === "hidden") saver.leave(); };
    document.addEventListener("visibilitychange", hidden); window.addEventListener("pagehide", saver.leave);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", saver.leave); saver.leave(); };
  }, [saver]);
  return { saver, refusal: state.refusal, line: saver && url && !state.refusal ? DRAFT_LINE[state.status] : "" };
}
