import { Skeleton } from "@fxp/design-system";

/**
 * Issue #537 (PRD #535, decision 8): while an `(app)` page streams, the shell (nav, top bar) is already on screen and this holds the page's place: the title line, a line of
 * actions and the main section. Built from the design-system Skeleton; the label is announced once.
 */
export default function AppLoading() {
  return (
    <div className="app-loading" aria-busy="true">
      <Skeleton variant="line" height={32} width="40%" label="Loading the page" />
      <Skeleton variant="line" height={20} width="25%" />
      <Skeleton height={320} />
    </div>
  );
}
