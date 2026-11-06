import type { ReactNode } from "react";

/** A figure (an amount, date, time, phone number or reference) in the monospace system stack, with digits of equal width. Names and emails stay in the body font, whatever digits they hold. */
export function Figure({ children }: { children: ReactNode }) {
  return <span className="fxp-figure">{children}</span>;
}

/** `text` with the parts listed in `figures` set as figures. The parts are matched as literal text, so a digit elsewhere (in a name) stays in the body font. With none listed it is the plain text. */
export function FigureText({ text, figures }: { text: string; figures?: readonly string[] }) {
  const parts = [...new Set(figures)].filter(Boolean).sort((a, b) => b.length - a.length);
  if (parts.length === 0) return <>{text}</>;
  const pattern = new RegExp(`(${parts.map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`);
  return <>{text.split(pattern).map((piece, index) => (index % 2 ? <Figure key={index}>{piece}</Figure> : piece))}</>;
}
