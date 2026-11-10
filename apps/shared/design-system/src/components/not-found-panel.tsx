import type { ReactNode } from "react";
import { buttonClass } from "./button";
import { Icon } from "./icons";

/**
 * The branded "not found" page body: a centre-circle mark (the halfway line of a pitch), a heading, a short reason and one way back.
 * Server-safe (no hooks), so a Next `not-found.tsx` can render it inside or outside the signed-in shell.
 */
export function NotFoundPanel({ title = "Page not found", children, backHref = "/", backLabel = "Back to the dashboard" }: { title?: string; children?: ReactNode; backHref?: string; backLabel?: string }) {
  return (
    <section className="ds-not-found" aria-labelledby="ds-not-found-title">
      <div className="ds-not-found__mark" aria-hidden="true"><Icon name="map" size={28} /></div>
      <p className="ds-not-found__code">404</p>
      <h1 id="ds-not-found-title" className="ds-not-found__title">{title}</h1>
      <p className="ds-not-found__text">{children ?? "The address may be mistyped, or the record it points to is not in the portal."}</p>
      <a className={buttonClass({ variant: "primary" })} href={backHref}><Icon name="arrow-left" size={16} /> {backLabel}</a>
    </section>
  );
}
