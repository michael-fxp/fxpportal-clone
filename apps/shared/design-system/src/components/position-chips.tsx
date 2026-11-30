import { cx } from "./utils";

/**
 * A player's positions as chips (issue #153): the main positions solid, the secondary ones muted. With `unknown` (the split between main and secondary is not known)
 * every chip is muted. Colour is never the only signal: each chip's accessible name says "main" or "secondary", and the list says when the split is unknown.
 * Renders nothing for no positions; the caller shows its own dash.
 */
export function PositionChips({ primary = [], secondary = [], unknown = false, names, className }: {
  primary?: readonly string[]; secondary?: readonly string[];
  /** The split is not known: `primary` and `secondary` are shown together, all muted. */
  unknown?: boolean;
  /** Full names for short codes, for example GK = Goalkeeper, used as the chip's title. */
  names?: Readonly<Record<string, string>>;
  className?: string;
}) {
  const chips = unknown
    ? [...new Set([...primary, ...secondary])].map(code => ({ code, main: false }))
    : [...primary.map(code => ({ code, main: true })), ...secondary.filter(code => !primary.includes(code)).map(code => ({ code, main: false }))];
  if (!chips.length) return null;
  return (
    <ul className={cx("ds-position-chips", className)} aria-label={unknown ? "Positions, main position not known" : "Positions"}>
      {chips.map(({ code, main }) => (
        <li key={code} className={cx("ds-position-chip", main ? "ds-position-chip--main" : "ds-position-chip--secondary")} title={names?.[code]}>
          {code}{!unknown && <span className="sr-only">{main ? ", main" : ", secondary"}</span>}
        </li>
      ))}
    </ul>
  );
}
