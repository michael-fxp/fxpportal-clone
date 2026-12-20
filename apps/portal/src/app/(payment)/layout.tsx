import "../globals.css";
import { FullIconMap } from "@fxp/design-system";
import type { ReactNode } from "react";

/** Issue #660: the full stylesheet and the full client icon map. The root layout loads neither, so the signed-out (auth) routes get only their own CSS bundle and the core icon set. */
export default function Layout({ children }: { children: ReactNode }) {
  return <FullIconMap>{children}</FullIconMap>;
}
