import "../globals.css";
import type { ReactNode } from "react";

/** Issue #660: the full stylesheet. The root layout loads none, so the signed-out (auth) routes get only their own bundle. */
export default function Layout({ children }: { children: ReactNode }) {
  return children;
}
