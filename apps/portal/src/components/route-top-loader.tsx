"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { TopLoader } from "@fxp/design-system";

/** Issue #372: the top loading bar, mounted once in the root layout. It ends when the path or the query changes (the next page is shown). */
export function RouteTopLoader() {
  const pathname = usePathname(), search = useSearchParams()?.toString() ?? "";
  return <TopLoader routeKey={`${pathname}?${search}`} />;
}
