import { isValidElement, useId } from "react";
import type { ReactNode } from "react";
import { PositionPitch, flagIconCode, pitchSpot } from "./player-identity";
import type { PitchSpot, PlayerPosition } from "./player-identity";
import { cx } from "./utils";

/** Metallic accent theme for `PlayerShieldCard`: brand gold or neutral metallic silver. */
export type PlayerShieldAccent = "gold" | "silver";

export type PlayerShieldCardProps = {
  /** Player's display name (rendered in bold uppercase in the lower name panel). */
  name: string;
  /** Country name shown below the divider in the name panel; also labels the flag for screen readers. */
  country?: string;
  /** ISO 3166-1 alpha-2 / flag-icons code (e.g. "fr", "gb", "gb-eng") or a custom ReactNode. */
  flag?: string | ReactNode;
  /** Position abbreviation (e.g. "ST", "CAM", "CDM", "CB") or a `PlayerPosition` object. */
  position?: string | PlayerPosition;
  /** Optional pitch highlight override (position string, `PlayerPosition`, `{ x, y }` `PitchSpot`) or a custom SVG node. */
  pitch?: string | PlayerPosition | (Pick<PitchSpot, "x" | "y"> & { code?: string }) | ReactNode;
  /** Portrait image URL string or custom ReactNode; falls back to the portrait silhouette illustration. */
  avatar?: string | ReactNode;
  /** Accent metallic variant. Defaults to `"gold"`. */
  accent?: PlayerShieldAccent;
  /** Heading element for the player's name (`"h1"` on My profile). Defaults to `"strong"`. */
  as?: "strong" | "h1" | "h2";
  className?: string;
};

/**
 * Shield crest silhouette in a 320x420 coordinate box: flat top crown, inward concave shoulder notches,
 * rounded outer shoulders, straight vertical sides, rounded lower shoulders tapering to a pointed base.
 */
const SHIELD_PATH =
  "M 82 14 L 238 14 C 252 14 256 36 276 46 C 294 54 306 58 306 76 L 306 322 C 306 340 298 350 282 358 L 160 406 L 38 358 C 22 350 14 340 14 322 L 14 76 C 14 58 26 54 44 46 C 64 36 68 14 82 14 Z";

/**
 * Resolves a flag-icons class suffix from an ISO code (or subdivision code such as `"gb-eng"`) and optional country name.
 * Home nations (`England`, `Scotland`, `Wales`) map to `gb-eng` / `gb-sct` / `gb-wls`. Returns `""` when invalid.
 */
export function shieldFlagCode(flag: string, country = ""): string {
  const trimmed = flag.trim().toLowerCase();
  if (!trimmed) return "";
  const home = flagIconCode({ code: trimmed, name: country });
  if (home) return home;
  return /^[a-z]{2}-[a-z]{2,3}$/.test(trimmed) ? trimmed : "";
}

function isSpotOverride(value: unknown): value is Pick<PitchSpot, "x" | "y"> & { code?: string } {
  return typeof value === "object" && value !== null && "x" in value && "y" in value
    && typeof (value as { x: unknown }).x === "number" && typeof (value as { y: unknown }).y === "number";
}

function isPlayerPosition(value: unknown): value is PlayerPosition {
  return typeof value === "object" && value !== null && "code" in value && "name" in value
    && typeof (value as { code: unknown }).code === "string" && typeof (value as { name: unknown }).name === "string";
}

/**
 * Portrait silhouette fallback illustration (head and shoulders bust).
 * This is a decorative card illustration, not a UI icon, so the Phosphor-only icon rule does not apply.
 */
function PlayerSilhouette() {
  return (
    <svg className="ds-shield-card__silhouette" viewBox="0 0 180 200" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
      <path d="M 18 200 C 20 170 30 156 54 148 C 66 144 72 138 72 126 L 72 114 C 64 106 59 95 58 84 C 54 83 51 78 51 71 C 51 64 54 60 57 60 C 57 38 70 24 90 24 C 110 24 123 38 123 60 C 126 60 129 64 129 71 C 129 78 126 83 122 84 C 121 95 116 106 108 114 L 108 126 C 108 138 114 144 126 148 C 150 156 160 170 162 200 Z" />
    </svg>
  );
}

/**
 * Shield-shaped player profile card (issue #171): dark body with three left metallic accent stripes,
 * round top-right country flag, abbreviated position code over the mini pitch, centred portrait
 * (image/node or silhouette fallback), and a lighter lower name panel (bold uppercase name,
 * hairline divider, country name). Supports gold and silver metallic accents.
 */
export function PlayerShieldCard({
  name,
  country,
  flag,
  position,
  pitch,
  avatar,
  accent = "gold",
  as: Name = "strong",
  className,
}: PlayerShieldCardProps) {
  const uid = useId().replace(/:/g, "");
  const clipId = `ds-shield-clip-${uid}`;
  const gradId = `ds-shield-stripe-${uid}`;

  const cleanCountry = country?.trim() ?? "";
  const spot = pitchSpot(position);
  const posCode = spot?.code ?? (typeof position === "string" ? position.trim() : position ? (position.code.trim() || position.name.trim()) : "");
  const posFull = spot?.name ?? (typeof position === "string" ? position.trim() : position ? (position.name.trim() || position.code.trim()) : "");

  const flagCode = typeof flag === "string" ? shieldFlagCode(flag, cleanCountry) : "";
  const flagLabel = cleanCountry || (flagCode ? flagCode.toUpperCase() : "");
  const hasFlagNode = flag !== undefined && flag !== null && typeof flag !== "string" && typeof flag !== "boolean";

  let pitchNode: ReactNode = null;
  if (isValidElement(pitch)) {
    pitchNode = <span className="ds-shield-card__pitch ds-shield-card__pitch--custom" aria-hidden="true">{pitch}</span>;
  } else if (isSpotOverride(pitch)) {
    pitchNode = <PositionPitch spot={pitch} className="ds-shield-card__pitch" />;
  } else if (typeof pitch === "string" || isPlayerPosition(pitch)) {
    pitchNode = <PositionPitch position={pitch} className="ds-shield-card__pitch" />;
  } else if (posCode) {
    pitchNode = <PositionPitch position={position} className="ds-shield-card__pitch" />;
  }

  let portrait: ReactNode;
  if (typeof avatar === "string") {
    portrait = avatar.trim()
      ? <img className="ds-shield-card__avatar-img" src={avatar} alt="" aria-hidden="true" />
      : <PlayerSilhouette />;
  } else if (avatar !== undefined && avatar !== null && avatar !== false) {
    portrait = <span className="ds-shield-card__avatar-node" aria-hidden="true">{avatar}</span>;
  } else {
    portrait = <PlayerSilhouette />;
  }

  const cardLabel = [name.trim(), posFull, cleanCountry].filter(Boolean).join(", ");
  const longName = name.trim().length > 18;

  return (
    <article className={cx("ds-shield-card", className)} data-accent={accent} aria-label={cardLabel || "Player card"}>
      {/* Decorative shield frame and metallic accent stripes: card artwork, not a UI icon (Phosphor rule does not apply). */}
      <svg className="ds-shield-card__frame" viewBox="0 0 320 420" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id={clipId}>
            <path d={SHIELD_PATH} />
          </clipPath>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className="ds-shield-card__stop-1" />
            <stop offset="32%" className="ds-shield-card__stop-2" />
            <stop offset="66%" className="ds-shield-card__stop-3" />
            <stop offset="100%" className="ds-shield-card__stop-4" />
          </linearGradient>
        </defs>
        <path className="ds-shield-card__rim" d={SHIELD_PATH} />
        <g clipPath={`url(#${clipId})`}>
          <rect className="ds-shield-card__upper-fill" x="0" y="0" width="320" height="266" />
          <rect className="ds-shield-card__plate-fill" x="0" y="266" width="320" height="154" />
          <line className="ds-shield-card__seam" x1="0" y1="266" x2="320" y2="266" />
          <rect x="27" y="0" width="3.5" height="266" fill={`url(#${gradId})`} />
          <rect x="37" y="0" width="9" height="266" fill={`url(#${gradId})`} />
          <rect x="53" y="0" width="3.5" height="266" fill={`url(#${gradId})`} />
        </g>
        <path className="ds-shield-card__edge" d={SHIELD_PATH} />
      </svg>

      <div className="ds-shield-card__content">
        <div className="ds-shield-card__upper">
          <div className="ds-shield-card__portrait">{portrait}</div>
          {(flagCode || hasFlagNode || posCode || pitchNode) && (
            <div className="ds-shield-card__meta">
              {flagCode && (
                <span
                  className={`ds-shield-card__flag fi fi-${flagCode} fis`}
                  role="img"
                  aria-label={flagLabel}
                  title={flagLabel}
                />
              )}
              {hasFlagNode && (
                <span
                  className="ds-shield-card__flag ds-shield-card__flag--custom"
                  role={flagLabel ? "img" : undefined}
                  aria-label={flagLabel || undefined}
                  title={flagLabel || undefined}
                >
                  {flag}
                </span>
              )}
              {(posCode || pitchNode) && (
                <div className="ds-shield-card__position" title={posFull && posFull !== posCode ? `${posCode} · ${posFull}` : posCode || undefined}>
                  {posCode && <span className="ds-shield-card__pos-code" aria-hidden="true">{posCode}</span>}
                  {posFull && <span className="sr-only">Position: {posFull}</span>}
                  {pitchNode}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="ds-shield-card__plate">
          <Name className="ds-shield-card__name" data-long={longName ? "true" : undefined} title={name}>{name}</Name>
          {cleanCountry && (
            <>
              <span className="ds-shield-card__divider" aria-hidden="true" />
              <span className="ds-shield-card__country" title={cleanCountry}>{cleanCountry}</span>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
