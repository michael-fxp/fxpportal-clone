"use client";
import { useEffect, useState } from "react";
import { useAfterIdle } from "./use-after-idle";

/**
 * Revalidate when returning to the page, without background polling or a document reload: one catch-up per return (a focus and a visibility change together count once).
 * Issue #537: it listens only after hydration, once the browser is idle, so nothing it triggers runs in the first-paint path. While the tab is hidden nothing runs.
 */
export function usePageFocus() {
  const [revision, setRevision] = useState(0), ready = useAfterIdle();
  useEffect(() => {
    if (!ready) return;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      if (document.hidden) return;
      clearTimeout(timer);
      timer = setTimeout(() => setRevision(value => value + 1), 100);
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearTimeout(timer); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [ready]);
  return revision;
}
