"use client";
import { useMemo } from "react";
import { useRouter as useNextRouter } from "next/navigation";
import { startTopLoader } from "@fxp/design-system";

/** Issue #372: Next's router, with `push` and `replace` starting the top loading bar first. Use it in place of `useRouter` from `next/navigation`. */
/** Whether `href` is another page than this one (a different path or query), so a push or replace to the same address does not start the bar. */
const elsewhere = (href: string) => {
  try { const to = new URL(href, location.href); return to.pathname + to.search !== location.pathname + location.search; } catch { return true; }
};

export function useRouter() {
  const router = useNextRouter();
  return useMemo(() => ({
    ...router,
    push: (...args: Parameters<typeof router.push>) => { if (elsewhere(args[0])) startTopLoader(); router.push(...args); },
    replace: (...args: Parameters<typeof router.replace>) => { if (elsewhere(args[0])) startTopLoader(); router.replace(...args); },
  }), [router]);
}
