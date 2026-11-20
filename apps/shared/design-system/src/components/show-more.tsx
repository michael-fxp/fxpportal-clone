"use client";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Icon } from "./icons";
import { cn } from "./ui/utils";

/**
 * Show more / Show less: long content is cut to `lines` lines with a fade at the bottom and a "Show more" button under it.
 * The button only appears when the content is longer than that; open, it reads "Show less". The full text stays in the DOM, so search and screen readers get all of it.
 */
export function ShowMore({ children, lines = 4, className, moreLabel = "Show more", lessLabel = "Show less", defaultOpen = false }: {
  children: ReactNode;
  /** Lines shown while closed. */
  lines?: number;
  className?: string;
  moreLabel?: string;
  lessLabel?: string;
  /** Markup tests and stories: render open. */
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [overflows, setOverflows] = useState(defaultOpen);
  const ref = useRef<HTMLDivElement>(null);
  const id = useId();

  useEffect(() => {
    const node = ref.current;
    if (!node || open) return;
    const measure = () => setOverflows(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, children]);

  const clipped = !open && overflows;
  return (
    <div className={cn("ds-show-more", className)} data-state={open ? "open" : "closed"}>
      <div ref={ref} id={id} className="ds-show-more__content" data-clipped={clipped || undefined} style={open ? undefined : { "--ds-show-more-lines": lines } as CSSProperties}>
        {children}
      </div>
      {overflows && (
        <button type="button" className="ds-show-more__toggle" aria-expanded={open} aria-controls={id} onClick={() => setOpen(value => !value)}>
          {open ? lessLabel : moreLabel}<Icon name={open ? "chevron-up" : "chevron"} size={14} />
        </button>
      )}
    </div>
  );
}
