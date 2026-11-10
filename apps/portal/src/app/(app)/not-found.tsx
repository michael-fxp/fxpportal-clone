import { NotFoundPanel } from "@fxp/design-system";

/** `notFound()` in a signed-in page (an unknown player or CV, say) renders here, inside the portal shell (plan 0087, decision 3). */
export default function NotFound() {
  return <NotFoundPanel>The address may be mistyped, or the record it points to is not in the portal. A player only appears once they are in the Players list.</NotFoundPanel>;
}
