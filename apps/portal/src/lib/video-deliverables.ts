import { EDIT_KINDS, editExts, maxEditBytes, sizeLimitText } from "./video-files";
import type { EditKind } from "./video-files";

/**
 * The editor's five deliverables (issue #699): the one table of what each is called, what its row says, whether a share link will do, and which icon it wears. The file rules (types and
 * size limits) are `EDIT_RULES` in video-files.ts; the item is the `kind` of its `player_video_files` row. Pure: the browser and the Worker both use it.
 */
export type DeliverableItem = EditKind;
export const DELIVERABLE_ITEMS = EDIT_KINDS;
export const REQUIRED_DELIVERABLES = DELIVERABLE_ITEMS.length;

/** The items a player, or a parent acting for one, gets (issue #760): all but CapCut, the editor's working file, which only admins and the video's assigned editor see. */
export type PlayerDeliverableItem = Exclude<DeliverableItem, "capcut">;
export const isPlayerItem = (item: DeliverableItem): item is PlayerDeliverableItem => item !== "capcut";
export const PLAYER_DELIVERABLE_ITEMS = DELIVERABLE_ITEMS.filter(isPlayerItem);

type DeliverableSpec = {
  label: string;
  /** The short formats on the row. The limits are not printed there: they are in `limitHint` (a tooltip) and in the refusal. */
  formats: string;
  /** True when a share link can stand in for the file (Final video and CapCut). The other three must be uploaded files, so the player can always download them. */
  link: boolean;
  icon: "video-camera" | "scissors" | "film" | "file-image";
  /** What the "Paste … share link" field is called. */
  linkLabel?: string;
};
export const DELIVERABLE_SPECS: Record<DeliverableItem, DeliverableSpec> = {
  final: { label: "Final video", formats: ".mov / .mp4 or share link", link: true, icon: "video-camera", linkLabel: "Paste final video share link" },
  capcut: { label: "CapCut", formats: "project file or share link", link: true, icon: "scissors", linkLabel: "Paste CapCut share link" },
  ig_reel: { label: "IG Reel", formats: ".mov / .mp4", link: false, icon: "film" },
  ig_thumbnail: { label: "IG Thumbnail", formats: ".png / .jpg", link: false, icon: "file-image" },
  yt_cover: { label: "YouTube Cover", formats: ".png / .jpg", link: false, icon: "file-image" },
};
export const deliverableLabel = (item: DeliverableItem) => DELIVERABLE_SPECS[item].label;
/** The tooltip on a row's format text: what the item takes and how large, such as "MP4 or MOV, up to 2 GB". */
export const limitHint = (item: DeliverableItem) => {
  const exts = editExts(item).map(ext => ext.toUpperCase()), types = exts.length > 1 ? `${exts.slice(0, -1).join(", ")} or ${exts.at(-1)}` : exts[0];
  return `${item === "capcut" ? "ZIP of the project" : types}, up to ${sizeLimitText(maxEditBytes(item))}${DELIVERABLE_SPECS[item].link ? ", or a share link" : ""}`;
};

/** One attached item as the board sends it. `url` is the portal link of an uploaded file or a typed share link. `fileName` is the stored name of an uploaded file ("" for a link). */
export type Deliverable = {
  item: DeliverableItem; url: string; fileName: string;
  /** The final video of an earlier round: a revision asks for a new one, so this one does not count as attached (it is shown as Pending). */
  stale?: true;
};

/** What the Deliverables list needs to know to draw and to gate: which items are attached for this round, and which are not. */
export type DeliverableProgress = { attached: readonly DeliverableItem[]; missing: readonly DeliverableItem[]; ready: boolean };
export const deliverableProgress = (items: readonly Pick<Deliverable, "item" | "stale">[]): DeliverableProgress => {
  const attached = DELIVERABLE_ITEMS.filter(item => items.some(row => row.item === item && !row.stale));
  return { attached, missing: DELIVERABLE_ITEMS.filter(item => !attached.includes(item)), ready: attached.length === REQUIRED_DELIVERABLES };
};

/** The newest row of each item, in the list's order, with the final video of an earlier round marked `stale` (`sentAt`: when the video last went to Final Check, null before the first time). */
export function deliverablesOf(rows: readonly { kind: string; url: string; created_at: string; file_name?: string | null }[], sentAt: string | null): Deliverable[] {
  return DELIVERABLE_ITEMS.flatMap(item => {
    const row = rows.filter(candidate => candidate.kind === item).at(-1);
    if (!row) return [];
    return [{ item, url: row.url, fileName: row.file_name ?? "", ...(item === "final" && sentAt && row.created_at <= sentAt ? { stale: true as const } : {}) }];
  });
}

/** "Add the IG Reel and IG Thumbnail before sending for final check." `revised`: the video was sent before, so its missing final video is the new one a revision needs. */
export function missingMessage(missing: readonly DeliverableItem[], revised = false): string {
  const names = missing.map(item => (item === "final" && revised ? "revised final video" : deliverableLabel(item)));
  return `Add the ${names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]} before sending for final check.`;
}

/** The name a deliverable is stored and downloaded as, `<Player>_<Item>_Rev<n>.<ext>` (`Zaire Wharton_IG Reel_Rev1.mov`); `round` is the revision round, 1 for the first delivery. */
export function deliverableFileName(player: string, item: DeliverableItem, round: number, ext: string): string {
  const clean = player.replace(/[\u0000-\u001f\u007f\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "Player";
  return `${clean}_${deliverableLabel(item)}_Rev${Math.max(1, round)}.${ext}`;
}

/**
 * The files a YouTube upload needs (issue #701): the final video, then the YouTube Cover. A video approved before the five items has no row for its final video, so its approved link stands in.
 * Each of the two is left out when the player has none.
 */
export function youtubeFiles(items: readonly (Pick<Deliverable, "url" | "fileName"> & { item: PlayerDeliverableItem })[] | undefined, finalUrl: string) {
  const final = items?.find(row => row.item === "final") ?? (finalUrl ? { item: "final" as const, url: finalUrl, fileName: "" } : undefined);
  const cover = items?.find(row => row.item === "yt_cover");
  return [final, cover].flatMap(row => (row ? [row] : []));
}
