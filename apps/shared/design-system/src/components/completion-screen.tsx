"use client";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import { Logo } from "./logo";
import { StatusDot } from "./status-badge";
import { cx } from "./utils";

/**
 * A full-screen moment (issue #227, pack screen 07 "You are live to clubs"): the logo inside two gold rings, an eyebrow, a large title, one line (and an optional note), numbered
 * lines (01, 02, 03) and one action at the bottom. It covers the page and the player shell; focus moves to the title when it opens. The action leaves the screen.
 * Issue #300: `eyebrowTone="positive"` puts the eyebrow in the positive green with a dot ("Onboarding complete"); the title takes the display type in the player frame.
 */
export function CompletionScreen({ eyebrow, eyebrowTone, title, line, note, items, action, className }: {
  eyebrow: string; eyebrowTone?: "positive"; title: string; line?: ReactNode; note?: ReactNode; items?: readonly string[]; action: ReactNode; className?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  return (
    <div className={cx("ds-completion", className)} role="dialog" aria-modal="true" aria-labelledby="ds-completion-title" data-theme="dark">
      <div className="ds-completion__body">
        <div className="ds-completion__mark" aria-hidden="true"><span className="ds-completion__logo"><Logo width={152} alt="" /></span></div>
        <p className={cx("ds-completion__eyebrow", eyebrowTone && `ds-completion__eyebrow--${eyebrowTone}`)}>{eyebrowTone && <StatusDot tone={eyebrowTone} />}{eyebrow}</p>
        <h1 id="ds-completion-title" ref={heading} tabIndex={-1} className="ds-completion__title ds-display">{title}</h1>
        {line && <p className="ds-completion__line">{line}</p>}
        {note && <p className="ds-completion__note">{note}</p>}
        {items && items.length > 0 && <ol className="ds-completion__items">{items.map((item, index) => <li key={item}><span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>{item}</li>)}</ol>}
        <div className="ds-completion__action">{action}</div>
      </div>
    </div>
  );
}
