import type { FormHTMLAttributes, ReactNode } from "react";
import { Card } from "./surfaces";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";
import { cx } from "./utils";

export type AuthFeature = { title: string; description: string };

/**
 * Full-page split sign-in screen: a muted showcase panel on the left (headline and description at the top, then a framed preview image) and the form panel on the right,
 * with the brand (logo and name) above the centred card (footnote under it). `brandLabel` is an optional small second line under the name. `image` is a URL for the framed preview; `features` show as small labelled chips under it. The light/dark switch
 * sits at the top right of the form panel; it needs a ThemeProvider above it, unless `themeToggle` is false. With no saved choice the screen follows the system theme.
 * `hideTitle` keeps the title for screen readers only; the eyebrow and description are optional. Below 1000px the showcase is hidden.
 */
export function AuthLayout({ brand, brandLabel, brandHref = "/", eyebrow, title, hideTitle = false, description, features = [], footnote, image, imageAlt = "", themeToggle = true, children }: {
  brand: string; brandLabel?: string; brandHref?: string; eyebrow?: string; title: ReactNode; /** Keep the title for screen readers only. */ hideTitle?: boolean; description?: string;
  features?: readonly AuthFeature[]; footnote?: ReactNode; image?: string; imageAlt?: string; /** Show the light/dark switch in the form panel. */ themeToggle?: boolean; children: ReactNode;
}) {
  return (
    <main className="auth-screen">
      <section className="auth-intro" aria-labelledby="auth-intro-title">
        <div className="auth-intro-copy">
          {eyebrow && <p className="auth-eyebrow">{eyebrow}</p>}
          <h1 id="auth-intro-title" className={hideTitle ? "sr-only" : undefined}>{title}</h1>
          {description && <p className="auth-description">{description}</p>}
        </div>
        {image && <figure className="auth-showcase"><img src={image} alt={imageAlt} /></figure>}
        {features.length > 0 && (
          <ul className="auth-features">
            {features.map(feature => <li key={feature.title} className="auth-feature" title={feature.description}><strong>{feature.title}</strong><span>{feature.description}</span></li>)}
          </ul>
        )}
      </section>
      <section className="auth-signin" aria-labelledby="auth-title">
        <div className="auth-signin__body">
          <a className="auth-brand" href={brandHref}>
            <Logo width={44} alt="" />
            <span>{brand}{brandLabel && <>{" "}<small>{brandLabel}</small></>}</span>
          </a>
          {children}
        </div>
        {footnote && <p className="auth-footnote">{footnote}</p>}
        {/* Last in the markup so the brand and card come first for screen readers; CSS puts the switch at the top. */}
        {themeToggle && <div className="auth-signin__theme"><ThemeToggle /></div>}
      </section>
    </main>
  );
}

/** The sign-in card. The logo and eyebrow are optional. Give the form `aria-labelledby="auth-title"` so it is named by the heading. */
export function AuthCard({ eyebrow, title, hideTitle = false, description, logo = false, children }: { eyebrow?: string; title: string; /** Keep the title for screen readers only (it still names the form). */ hideTitle?: boolean; description?: string; logo?: boolean; children: ReactNode }) {
  return (
    <Card className="auth-card ds-glass">
      {logo && <Logo width={52} alt="" />}
      {eyebrow && <p className="auth-eyebrow">{eyebrow}</p>}
      <h2 id="auth-title" className={hideTitle ? "sr-only" : undefined}>{title}</h2>
      {description && <p className="auth-card-description">{description}</p>}
      {children}
    </Card>
  );
}

/**
 * The form for anything with a password field. It always posts, so a submit before React hydrates (or with JavaScript off) keeps the fields out of the address,
 * where a plain form's GET would put them in the history and the access logs. `method` can't be overridden.
 */
export function PasswordForm(props: Omit<FormHTMLAttributes<HTMLFormElement>, "method">) {
  return <form {...props} method="post" />;
}

/** Stacked `PasswordForm` layout for the sign-in card. */
export function AuthForm({ className, ...props }: Omit<FormHTMLAttributes<HTMLFormElement>, "method">) {
  return <PasswordForm className={cx("auth-form", className)} {...props} />;
}

/** A row of small links inside an `AuthForm`, e.g. "Forgot password?" under the password field. Centred; spread out when it holds more than one child. */
export function AuthFormLinks({ children }: { children: ReactNode }) {
  return <div className="auth-form-links">{children}</div>;
}

/** The line under the card with a way back or onwards ("Don't have an account? Sign up", "Return to sign in"). */
export function AuthSwitch({ children }: { children: ReactNode }) {
  return <p className="auth-switch">{children}</p>;
}
