import { FullIconMap } from "@fxp/design-system";

/** Issue #660: these signed-in player pages keep every client icon drawn from the full map, as before (the sign-in pages load only the core set). */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <FullIconMap>{children}</FullIconMap>;
}
