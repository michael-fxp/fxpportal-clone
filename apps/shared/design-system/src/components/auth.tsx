import type { ComponentProps, CSSProperties, FormHTMLAttributes, ReactNode } from "react";
import { ignorePress, offState } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Logo } from "./logo";
import { PLAYER_PORTAL } from "./public-layout";
import { Label } from "./ui/label";
import { PortalThemeProvider } from "./ui/portal-theme";
import { cx } from "./utils";

export type AuthFeature = { icon: IconName; title: string; description: string };
/** The photo of the sign-in screens. `sources` come in order of preference (AVIF first); `src` is the fallback `<img>`. `sizes` tells the browser how wide the photo shows. `width` and `height` are the file's own, so the box is reserved before the file arrives. */
export type AuthMedia = { sources: readonly { type: "image/avif" | "image/webp"; srcSet: string }[]; src: string; width: number; height: number; sizes: string; alt: string };
/** The still picture behind the whole shell, repeated and darkened: one file in each format. Decorative, so it is a CSS background (no alt) and loads after the photo. */
export type AuthBackdrop = { avif: string; webp: string };

/**
 * The one shell of every signed-out screen (sign in, reset, set password, activate), always in the player theme and dark: the photo and a statement box on the left,
 * the brand, the card (`children`, an `AuthCard`) and the footer on the right. It answers its own width, not the window's (container query, 1000px): from 1000px it is a 7/5 split; under it the shell stacks
 * as a masthead, a 240px photo band, the card and the footer (the statement is not shown). `label` is the name of the page for screen readers, and the card's title is the page's one `h1`.
 * `signedIn` is for the screen that needs a session (change password): it keeps the portal's own Geist instead of the signed-out screens' `Geist Auth` (#735).
 * The photo is the first thing the browser fetches: `media` is preloaded with its own `srcSet` and `sizes`, and the `<img>` is `fetchPriority="high"`.
 * `backdrop` is a still picture repeated behind everything (under the card, the masthead and the footer); the photo's opaque box hides it on the left in the split.
 */
export function AuthLayout({ brand, brandHref = "/", media, backdrop, statement, features = [], footer, label, signedIn = false, children }: {
  brand: string; brandHref?: string; media: AuthMedia; backdrop?: AuthBackdrop; statement: { title: string; description?: string }; features?: readonly AuthFeature[]; footer: ReactNode; label: string; signedIn?: boolean; children: ReactNode;
}) {
  const [first] = media.sources;
  return (
    <PortalThemeProvider value={PLAYER_PORTAL}>
      {first && <link rel="preload" as="image" type={first.type} imageSrcSet={first.srcSet} imageSizes={media.sizes} fetchPriority="high" />}
      <div className={cx("auth-shell ds-player-theme", signedIn && "auth-shell--signed-in")} data-theme="dark">
        {backdrop && <div className="auth-shell__wall" aria-hidden="true" style={{ "--auth-wall-avif": `url("${backdrop.avif}")`, "--auth-wall-webp": `url("${backdrop.webp}")` } as CSSProperties} />}
        <div className="auth-shell__grain" aria-hidden="true" />
        <div className="auth-shell__grid">
          <header className="auth-shell__brand">
            <a className="auth-brand" href={brandHref}><Logo width={32} alt="" /><span>{brand}</span></a>
          </header>
          <figure className="auth-shell__media">
            <picture>
              {media.sources.map(source => <source key={source.type} type={source.type} srcSet={source.srcSet} sizes={media.sizes} />)}
              <img src={media.src} alt={media.alt} width={media.width} height={media.height} fetchPriority="high" decoding="async" />
            </picture>
          </figure>
          <main className="auth-shell__main" aria-label={label}>{children}</main>
          <section className="auth-statement" aria-label="About FUTXPERFORM">
            <div className="auth-statement__copy">
              <h2 className="auth-statement__title">{statement.title}</h2>
              {statement.description && <p className="auth-statement__description">{statement.description}</p>}
            </div>
            {features.length > 0 && (
              <ul className="auth-features">
                {features.map(feature => (
                  <li key={feature.title} className="auth-feature">
                    <span className="auth-feature__title"><Icon name={feature.icon} size={20} />{feature.title}</span>
                    <span className="auth-feature__description">{feature.description}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <footer className="auth-shell__footer">{footer}</footer>
        </div>
      </div>
    </PortalThemeProvider>
  );
}

/** The card: flat, left-aligned, its title in capitals. The title is the page's `h1` (`id="auth-title"`; give the form `aria-labelledby="auth-title"`). */
export function AuthCard({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="auth-card" aria-labelledby="auth-title">
      <h1 id="auth-title" className="auth-card__title">{title}</h1>
      {description && <p className="auth-card__description">{description}</p>}
      {children}
    </section>
  );
}

/**
 * The form for anything with a password field. It always posts, so a submit before React hydrates (or with JavaScript off) keeps the fields out of the address,
 * where a plain form's GET would put them in the history and the access logs. `method` can't be overridden.
 */
export function PasswordForm(props: Omit<FormHTMLAttributes<HTMLFormElement>, "method">) {
  return <form {...props} method="post" />;
}

/** Stacked `PasswordForm` layout for the card. */
export function AuthForm({ className, ...props }: Omit<FormHTMLAttributes<HTMLFormElement>, "method">) {
  return <PasswordForm className={cx("auth-form", className)} {...props} />;
}

/** A row of small links inside an `AuthForm`, e.g. "Already set a password? Sign in" under the button. One child sits at the start; two are spread to both edges. */
export function AuthFormLinks({ children }: { children: ReactNode }) {
  return <div className="auth-form-links">{children}</div>;
}

/** "Or" between the main action and the other way in, a line on both sides. */
export function AuthDivider({ children = "Or" }: { children?: ReactNode }) {
  return <div className="auth-divider"><span className="auth-divider__label">{children}</span></div>;
}

/** The label of a field with a link at the other end ("Password" and "Forgot password?"). `htmlFor` is the input's id. */
export function AuthFieldRow({ label, htmlFor, aside }: { label: ReactNode; htmlFor: string; aside?: ReactNode }) {
  return <div className="wizard-field__head auth-field-row"><Label htmlFor={htmlFor}>{label}</Label>{aside}</div>;
}

export type AuthNoticeTone = "info" | "success" | "error";

/**
 * What an action answered, in the card directly under the button that asked. An error is announced at once (`role="alert"`); info and success wait for the reader to finish (`role="status"`).
 * Info and success are gold, an error is red with a warning icon, so a colour is never the only sign.
 */
export function AuthNotice({ tone, title, children }: { tone: AuthNoticeTone; title?: string; children: ReactNode }) {
  return (
    <div className={cx("auth-notice", `auth-notice--${tone}`)} role={tone === "error" ? "alert" : "status"}>
      {tone === "error" && <Icon name="warning" size={18} className="auth-notice__icon" />}
      <div className="auth-notice__text">
        {title && <p className="auth-notice__title">{title}</p>}
        <p className="auth-notice__body">{children}</p>
      </div>
    </div>
  );
}

/**
 * A full-width action. `primary` is the gold one: a submit button, with a trailing arrow (or the `icon` you give). `secondary` is the quiet one: a plain button with its `icon` before the label
 * (after it when the shell is stacked). While `loading` it is off and `aria-busy`, and keeps the keyboard focus (`ignorePress`); say what it is doing in the label ("Signing in…").
 */
export function AuthAction({ variant, icon, loading = false, disabled, onClick, type, className, children, ...props }: Omit<ComponentProps<"button">, "children"> & { variant: "primary" | "secondary"; icon?: IconName; loading?: boolean; children: ReactNode }) {
  const trailing = variant === "primary" ? <Icon name={icon ?? "arrow-right"} size={20} className="auth-action__icon" /> : null;
  return (
    <button type={type ?? (variant === "primary" ? "submit" : "button")} className={cx("auth-action", `auth-action--${variant}`, className)} {...offState(loading, disabled)} {...props} onClick={loading ? ignorePress : onClick}>
      {variant === "secondary" && icon && <Icon name={icon} size={20} className="auth-action__icon" />}
      <span className="auth-action__label">{children}</span>
      {trailing}
    </button>
  );
}
