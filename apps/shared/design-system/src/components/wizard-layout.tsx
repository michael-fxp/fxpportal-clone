import type { ReactNode } from "react";
import { Icon } from "./icons";
import { Logo } from "./logo";
import { cx } from "./utils";
import type { ShellLink } from "./app-shell";

/** The brand illustration, a static asset of this package (as the logo). */
const art = new URL("../assets/wizard-illustration.svg", import.meta.url).href;

/**
 * Full-screen wizard frame (issue #143, after the reference image): one wide card with a top bar (logo left; `actions` and a close link right),
 * a left column with the step list (`steps`) above a brand illustration on a soft gradient, and the content area (`children`). No sidebar or navbar.
 * Below 760px the left column becomes a bar above the content and the illustration is hidden. Usable for any multi-step flow (the admin onboarding later).
 * `embedded`: inside a page of the app shell (the player's Home): no top bar, no full-screen frame, no card around the content, and no `main` landmark (the shell has one).
 */
export function WizardLayout({ steps, children, closeHref = "", closeLabel = "Close", logoHref, actions, Link = "a", className, embedded = false }: {
  /** The step list. Leave it out when the steps are somewhere else (the player's Home has them in the sidebar); the content then takes the full width. */
  steps?: ReactNode;
  children: ReactNode;
  /** Where the X button goes. Not used when `embedded`. */
  closeHref?: string;
  closeLabel?: string;
  /** Where the logo goes; defaults to `closeHref`. */
  logoHref?: string;
  /** Extra top bar controls, left of the X button (for example, a notifications bell). */
  actions?: ReactNode;
  Link?: ShellLink;
  className?: string;
  /** Inside the app shell: no top bar, full-screen frame or card. */
  embedded?: boolean;
}) {
  const Anchor = Link, Main = embedded ? "div" : "main";
  return (
    <div className={cx("ds-wizard-screen", embedded && "ds-wizard-screen--embedded", className)}>
      <div className="ds-wizard">
        {!embedded && <header className="ds-wizard__top">
          <Anchor className="ds-wizard__brand" href={logoHref ?? closeHref}><Logo width={40} alt="FutXPerform" /></Anchor>
          <div className="ds-wizard__actions">
            {actions}
            <Anchor className="ds-wizard__close" href={closeHref} aria-label={closeLabel} title={closeLabel}><Icon name="close" size={20} /></Anchor>
          </div>
        </header>}
        <div className={cx("ds-wizard__body", !steps && "ds-wizard__body--single")}>
          {steps && <aside className="ds-wizard__side">
            {steps}
            <img className="ds-wizard__art" src={art} alt="" width={240} height={200} />
          </aside>}
          <Main className="ds-wizard__main" id={embedded ? undefined : "main"}>{children}</Main>
        </div>
      </div>
    </div>
  );
}

/**
 * One step's content: a large heading, a one-line description, the body, and an optional wide primary action at the bottom (`action`, usually Continue).
 * Leave `action` out for a waiting state, so the player cannot go past work that is not complete.
 */
export function WizardPanel({ title, description, children, action, eyebrow }: { title: ReactNode; description?: ReactNode; children?: ReactNode; action?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <section className="ds-wizard-panel" aria-labelledby="ds-wizard-panel-title">
      {eyebrow && <div className="ds-wizard-panel__eyebrow">{eyebrow}</div>}
      <h1 id="ds-wizard-panel-title" className="ds-wizard-panel__title" tabIndex={-1}>{title}</h1>
      {description && <p className="ds-wizard-panel__description">{description}</p>}
      <div className="ds-wizard-panel__body">{children}</div>
      {action && <div className="ds-wizard-panel__action">{action}</div>}
    </section>
  );
}
