import type { CSSProperties, FormHTMLAttributes, ReactNode } from "react";
import { Card } from "./surfaces";
import { Logo } from "./logo";
import { ThemeToggle } from "./theme";
import { cx } from "./utils";

export type AuthFeature = { title: string; description: string };

/**
 * Full-page framed sign-in screen: a photo panel with brand and pitch on the left, the sign-in form on a light panel on the right (footnote under the form).
 * `image` is a URL for the intro background; it stacks under the built-in dark overlay. The light/dark switch sits at the top right of the form panel
 * (the photo panel is dark in both themes); it needs a ThemeProvider above it, unless `themeToggle` is false. With no saved choice the screen follows the system theme.
 * `hideTitle` keeps the title for screen readers only; the eyebrow and description are optional.
 */
export function AuthLayout({ brand, brandLabel, brandHref = "/", eyebrow, title, hideTitle = false, description, features = [], footnote, image, themeToggle = true, children }: {
  brand: string; brandLabel: string; brandHref?: string; eyebrow?: string; title: ReactNode; /** Keep the title for screen readers only. */ hideTitle?: boolean; description?: string;
  features?: readonly AuthFeature[]; footnote?: ReactNode; image?: string; /** Show the light/dark switch in the form panel. */ themeToggle?: boolean; children: ReactNode;
}) {
  return (
    <main className="auth-screen">
      <div className="auth-frame">
        <section className="auth-intro" aria-labelledby="auth-intro-title" style={image ? { "--auth-image": `url("${image}")` } as CSSProperties : undefined}>
          <div className="auth-pitch-lines" aria-hidden="true" />
          <a className="auth-brand" href={brandHref}>
            <Logo width={56} alt="" />
            <span>{brand}{" "}<small>{brandLabel}</small></span>
          </a>
          <div className="auth-intro-copy">
            {eyebrow && <p className="auth-eyebrow">{eyebrow}</p>}
            <h1 id="auth-intro-title" className={hideTitle ? "sr-only" : undefined}>{title}</h1>
            {description && <p className="auth-description">{description}</p>}
            {features.length > 0 && (
              <div className="auth-features">
                {features.map(feature => <Card key={feature.title} className="auth-feature"><h2>{feature.title}</h2><p>{feature.description}</p></Card>)}
              </div>
            )}
          </div>
        </section>
        <section className="auth-signin" aria-labelledby="auth-title">
          {children}
          {footnote && <p className="auth-footnote">{footnote}</p>}
          {/* Last in the markup so the card stays the first child (it is centered); CSS puts the switch at the top. */}
          {themeToggle && <div className="auth-signin__theme"><ThemeToggle /></div>}
        </section>
      </div>
    </main>
  );
}

/** The sign-in card. The logo and eyebrow are optional. Give the form `aria-labelledby="auth-title"` so it is named by the heading. */
export function AuthCard({ eyebrow, title, description, logo = false, children }: { eyebrow?: string; title: string; description?: string; logo?: boolean; children: ReactNode }) {
  return (
    <Card className="auth-card">
      {logo && <Logo width={52} alt="" />}
      {eyebrow && <p className="auth-eyebrow">{eyebrow}</p>}
      <h2 id="auth-title">{title}</h2>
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
