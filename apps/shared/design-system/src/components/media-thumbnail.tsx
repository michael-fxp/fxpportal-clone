"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { buttonClass } from "./button";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Modal } from "./modal";
import { cx } from "./utils";

/**
 * A photo, clip or link as a thumbnail tile (issue #88). Nothing external is fetched: a photo or clip tile loads only the URL it is given (a same-origin upload),
 * and a link tile is a neutral tile with the provider's icon and host name. Activating a tile opens `MediaPreview` above the current modal (Radix dialogs stack:
 * Escape closes only the preview and focus returns to the tile).
 *
 * - `photo`: a square image, cover-cropped.
 * - `clip`: a 16:9 frame from the video itself (`#t=0.5`, metadata only, muted, no controls), read once the tile is on screen, a play icon and the length; a neutral film tile if the video cannot load.
 * - `link`: a 16:9 neutral tile with the provider icon and host. The preview offers "Open link" in a new tab instead of embedding.
 *
 * Without `url` the tile is a static placeholder (for example while a file uploads).
 */
export type MediaKind = "photo" | "clip" | "link";
export type MediaProvider = "youtube" | "drive" | "other";

/** The provider and host name of a link, from its URL alone. A URL that does not parse is `other` with no host. */
export function mediaProvider(url: string): { provider: MediaProvider; host: string } {
  let host = "";
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return { provider: "other", host: "" }; }
  const on = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (on("youtube.com") || on("youtu.be")) return { provider: "youtube", host };
  if (on("drive.google.com")) return { provider: "drive", host };
  return { provider: "other", host };
}

/** The 11-character video ID of a YouTube link (watch, youtu.be, shorts, embed or live), or "" for any other link. */
export function youtubeId(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url.trim()); } catch { return ""; }
  if (mediaProvider(parsed.href).provider !== "youtube") return "";
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const id = host === "youtu.be" ? parsed.pathname.split("/")[1] ?? "" : parsed.searchParams.get("v") ?? parsed.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/)?.[1] ?? "";
  return /^[\w-]{11}$/.test(id) ? id : "";
}

/** YouTube's own still for a YouTube link (a public image on i.ytimg.com, loaded with no referrer), or "" when the link is not a YouTube video. */
export const youtubeThumbnail = (url: string) => { const id = youtubeId(url); return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : ""; };

/** A length in whole seconds as m:ss, such as 0:20 or 1:15. */
export const mediaDuration = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const PROVIDER_ICON: Record<MediaProvider, IconName> = { youtube: "youtube-logo", drive: "google-drive-logo", other: "link" };

export function MediaThumbnail({ kind, url, label, title, durationSeconds = null, size = "md", playable = false, children, className }: {
  kind: MediaKind; url: string;
  /** The tile's accessible name and the preview's title, such as "Photo 1" or "Clip 2". */
  label: string;
  /** Shown on one line under a clip or link tile. */
  title?: string;
  durationSeconds?: number | null;
  /** `sm` for a form row (photo 80px, clip 128 by 72). */
  size?: "md" | "sm";
  /** A clip shown as a link (or a clip whose frame failed): the play overlay on the tile too, with the host in a corner (Editor Task Modal, portal 0.147.1). */
  playable?: boolean;
  /** More facts under the tile, such as a clip's timestamps. */
  children?: ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false), [broken, setBroken] = useState(false);
  const shape = kind === "photo" ? "square" : "wide", name = title && title !== label ? `${label}: ${title}` : label;
  const chip = kind !== "photo" && durationSeconds !== null && durationSeconds !== undefined ? <span className="ds-media__duration">{mediaDuration(durationSeconds)}</span> : null;
  const ownPlay = kind === "clip" && !!url && !broken;
  const face = <><MediaFace kind={kind} url={url} label={label} broken={broken} onError={() => setBroken(true)} />{playable && !ownPlay && <span className="ds-media__play"><Icon name="play" size={20} weight="fill" /></span>}</>;
  return (
    <div className={cx("ds-media", `ds-media--${shape}`, `ds-media--${size}`, playable && "ds-media--playable", className)}>
      {url
        ? <button type="button" className="ds-media__tile" aria-label={name} title={kind === "link" ? url : undefined} data-media-kind={kind} onClick={() => setOpen(true)}>{face}{chip}</button>
        : <span className="ds-media__tile" data-media-kind={kind}>{face}{chip}</span>}
      {(title || children) && <div className="ds-media__caption">{title && <span className="ds-media__title" title={title}>{title}</span>}{children}</div>}
      {open && <MediaPreview kind={kind} url={url} label={name} onClose={() => setOpen(false)} />}
    </div>
  );
}

/** What a tile shows (pure, so the markup tests can render each state): a placeholder without `url`, the photo, the clip's frame or its film fallback once `broken`, or the link's provider and host. */
export function MediaFace({ kind, url, label, broken = false, onError }: { kind: MediaKind; url: string; label: string; broken?: boolean; onError?: () => void }) {
  if (!url) return <span className="ds-media__neutral"><Icon name={kind === "photo" ? "file-image" : "film"} size={24} /></span>;
  if (kind === "photo") return <img className="ds-media__image" src={url} alt={label} loading="lazy" decoding="async" />;
  if (kind === "clip" && broken) return <span className="ds-media__neutral" data-media-fallback=""><Icon name="film" size={24} /></span>;
  if (kind === "clip") return <><ClipFrame url={url} onError={onError} /><span className="ds-media__play"><Icon name="play" size={20} weight="fill" /></span></>;
  const { provider, host } = mediaProvider(url);
  return <span className="ds-media__neutral"><Icon name={PROVIDER_ICON[provider]} size={24} />{host && <span className="ds-media__host">{host}</span>}</span>;
}

/** A clip's own frame. Nothing is read until the tile comes on screen: a video can have 80 clips (issue #820), and a browser neither loads nor keeps that many players at once. */
function ClipFrame({ url, onError }: { url: string; onError?: () => void }) {
  const frame = useRef<HTMLVideoElement>(null), [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!frame.current || typeof IntersectionObserver === "undefined") { setSeen(true); return; }
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { setSeen(true); observer.disconnect(); } }, { rootMargin: "200px" });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  return <video ref={frame} className="ds-media__image" src={`${url}#t=0.5`} preload={seen ? "metadata" : "none"} muted playsInline aria-hidden="true" tabIndex={-1} onError={onError} />;
}

/** The preview's content: the full photo, the clip with controls, or the host and an "Open link" button in a new tab (a link is never embedded). */
export function MediaPreviewBody({ kind, url, label }: { kind: MediaKind; url: string; label: string }) {
  return (
    <div className="ds-media-preview">
      {kind === "photo" && <img className="ds-media-preview__media" src={url} alt={label} decoding="async" />}
      {kind === "clip" && <video className="ds-media-preview__media" src={url} controls playsInline preload="metadata" />}
      {kind === "link" && <>
        <p className="ds-media-preview__host">{mediaProvider(url).host || url}</p>
        <a className={buttonClass({ variant: "primary" })} href={url} target="_blank" rel="noopener noreferrer">Open link <Icon name="external-link" size={16} /></a>
      </>}
    </div>
  );
}

/** The preview layer of a tile, on `Modal`: the full photo, the clip with controls, or an "Open link" button for a link (never embedded). Mount it only while open. */
export function MediaPreview({ kind, url, label, onClose }: { kind: MediaKind; url: string; label: string; onClose: () => void }) {
  return <Modal open size="lg" title={label} onClose={onClose}><MediaPreviewBody kind={kind} url={url} label={label} /></Modal>;
}

/** Thumbnails in a wrapping row; with `columns` (Editor Task Modal, portal 0.147.1) an even grid whose tiles fill their column (2 columns under 640px). */
export function MediaStrip({ label, columns, children, className }: { label?: string; columns?: 2 | 3 | 4; children: ReactNode; className?: string }) {
  return <div className={cx("ds-media-strip", columns && "ds-media-strip--grid", columns && `ds-media-strip--${columns}`, className)} role="group" aria-label={label}>{children}</div>;
}
