"use client";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { useRouter as useNextRouter } from "next/navigation";
import { startTopLoader } from "@fxp/design-system";

/**
 * Issue #372: Next's router, with `push` and `replace` starting the top loading bar first. Use it in place of `useRouter` from `next/navigation`.
 * Issue #898: `refreshed()` is `refresh()` with a promise that resolves once the refreshed page is drawn, so a button can stay off until then (`useBusyAction`). It also
 * resolves when the component that asked is removed, which is what a refresh does to a step that moved on.
 */
/** Whether `href` is another page than this one (a different path or query), so a push or replace to the same address does not start the bar. */
const elsewhere = (href: string) => {
  try { const to = new URL(href, location.href); return to.pathname + to.search !== location.pathname + location.search; } catch { return true; }
};

const resolveAll = (asked: (() => void)[]) => { for (const resolve of asked.splice(0)) resolve(); };

export function useRouter() {
  const router = useNextRouter();
  const [drawn, setDrawn] = useState(0), waiting = useRef<(() => void)[]>([]);
  useEffect(() => resolveAll(waiting.current), [drawn]);
  useEffect(() => { const asked = waiting.current; return () => resolveAll(asked); }, []);
  return useMemo(() => ({
    ...router,
    // Next refreshes in a transition, and `setDrawn` joins it: the count changes in the same draw as the refreshed page.
    refreshed: () => new Promise<void>(resolve => { waiting.current.push(resolve); startTransition(() => { router.refresh(); setDrawn(count => count + 1); }); }),
    push: (...args: Parameters<typeof router.push>) => { if (elsewhere(args[0])) startTopLoader(); router.push(...args); },
    replace: (...args: Parameters<typeof router.replace>) => { if (elsewhere(args[0])) startTopLoader(); router.replace(...args); },
  }), [router]);
}
