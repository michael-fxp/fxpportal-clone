"use client";
import { cloneElement, useEffect, useId, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Small pill that names a control on hover or keyboard focus. It is positioned with `position: fixed`, so table
 * scroll areas do not clip it. The child gets `aria-describedby`; a disabled child still shows it (hover is on the wrapper).
 */
export function Tooltip({ content, shortcut, shortcutIcon, tone = "dark", placement = "top", delay = 150, children }: {
  content: ReactNode;
  /** Key or combination shown after the text, for example "K". */
  shortcut?: string;
  /** Icon shown as the shortcut instead of text (for example the command key). */
  shortcutIcon?: IconName;
  tone?: "dark" | "light"; placement?: "top" | "bottom"; delay?: number;
  children: ReactElement<{ "aria-describedby"?: string }>;
}) {
  const id = useId().replaceAll(":", ""), wrap = useRef<HTMLSpanElement>(null), bubble = useRef<HTMLSpanElement>(null), timer = useRef(0);
  const [open, setOpen] = useState(false);
  const show = () => { window.clearTimeout(timer.current); timer.current = window.setTimeout(() => setOpen(true), delay); };
  const hide = () => { window.clearTimeout(timer.current); setOpen(false); };

  useEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = wrap.current?.getBoundingClientRect(), tip = bubble.current;
      if (!anchor || !tip) return;
      const gap = 8, width = tip.offsetWidth, height = tip.offsetHeight;
      const below = placement === "bottom" || anchor.top - height - gap < 4;
      tip.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, anchor.left + anchor.width / 2 - width / 2)) + "px";
      tip.style.top = (below ? anchor.bottom + gap : anchor.top - height - gap) + "px";
    };
    place();
    const close = (event: Event) => { if (event.type === "keydown" && (event as KeyboardEvent).key !== "Escape") return; hide(); };
    window.addEventListener("scroll", close, true); window.addEventListener("resize", close); document.addEventListener("keydown", close);
    return () => { window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); document.removeEventListener("keydown", close); };
  }, [open, placement]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <span ref={wrap} className="ds-tooltip-wrap" onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide}>
      {cloneElement(children, { "aria-describedby": open ? id : children.props["aria-describedby"] })}
      {open && (
        <span ref={bubble} id={id} role="tooltip" className={cx("ds-tooltip", `ds-tooltip--${tone}`)}>
          {content}
          {(shortcut || shortcutIcon) && <kbd>{shortcutIcon ? <Icon name={shortcutIcon} size={14} /> : shortcut}</kbd>}
        </span>
      )}
    </span>
  );
}
