/**
 * The one reader of video links: results videos (#362) and the welcome video (#179, #761) both go through it. Pure: shared by the server, the pages, the settings preview and the tests.
 */
const httpsUrl = (link: string | null | undefined): URL | null => {
  try { const url = new URL(link?.trim() ?? ""); return url.protocol === "https:" ? url : null; } catch { return null; }
};

/** A YouTube or Vimeo video link (its page or its embed address) as the address that plays inside the portal. Null for every other link. */
export function playerEmbedUrl(link: string | null | undefined): string | null {
  const url = httpsUrl(link);
  if (!url) return null;
  const host = url.hostname.replace(/^www\.|^m\./, "");
  if (host === "youtube.com" || host === "youtube-nocookie.com" || host === "youtu.be") {
    if (/^\/embed\/[\w-]{6,20}$/.test(url.pathname) && host !== "youtu.be") return url.href;
    const id = host === "youtu.be" ? url.pathname.slice(1) : url.pathname === "/watch" ? url.searchParams.get("v") : /^\/(?:shorts|live)\/([\w-]+)/.exec(url.pathname)?.[1];
    return id && /^[\w-]{6,20}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
  }
  if (host === "player.vimeo.com") return /^\/video\/\d+$/.test(url.pathname) ? url.href : null;
  if (host !== "vimeo.com") return null;
  // The second part is an unlisted video's hash: without it the player refuses to play the video.
  const [, id, hash] = /^\/(\d+)(?:\/([\da-f]+))?\/?$/.exec(url.pathname) ?? [];
  return id ? `https://player.vimeo.com/video/${id}${hash ? `?h=${hash}` : ""}` : null;
}

/** A stored link's address (a results video, the welcome video): YouTube and Vimeo as `playerEmbedUrl`; any other https link is used as it is (it must allow embedding). Null for anything that is not https. */
export const videoEmbedUrl = (link: string | null | undefined): string | null => playerEmbedUrl(link) ?? httpsUrl(link)?.href ?? null;

/** Issue #761: the address of the welcome video link an admin enters, or null: refused. A new link is YouTube or Vimeo; the one already `saved` (the setting took any https embed before) stays valid. */
export const welcomeLinkUrl = (link: string, saved: string): string | null => playerEmbedUrl(link) ?? (link.trim() === saved.trim() ? videoEmbedUrl(saved) : null);
