"use client";
import { useContext, useEffect, useId, useRef, useState } from "react";
import type { RefObject } from "react";
import type { FormEvent } from "react";
import { Alert, Button, ChoiceGroup, Icon, FileSlot, FootageLength, FootageRow, FootageSection, FootageSummaryRow, FootageThumbnail, FormField, GuideVideoGate, focusFirstProblem, focusFootageRow, Input, KanbanBoard, MediaThumbnail, Modal, PrepPanel, ReadinessList, ReviewCard, ShowMore, StatusBadge, TextareaField, WizardActions, mediaProvider } from "@fxp/design-system";
import type { FileSlotState, PrepItem, ReadinessItem, StatusTone } from "@fxp/design-system";
import { CLIPS_MAX, CLIP_TITLE_MAX, FOOTAGE_MIN_SECONDS, LABEL_MAX, LABEL_STATE_TEXT, LINK_KINDS, LINK_KIND_LABEL, MAX_REVISIONS, NOTE_MAX, PHOTOS_MAX, PHOTOS_MIN, PLAYER_CARD_ID, PLAYER_REVISION_STATE_LABEL, PLAYER_CARD_TITLE, PLAYER_EDITABLE, PLAYER_VIDEO_LABEL, TIMESTAMPS_MAX, clipNeeds, footageLinkProblem, footageSeconds, footageTotalText, minutesSeconds, pastEnd, pastEndMessage, repeatedClips, playerBoardColumns, playerBoardStatus, timestampSeconds } from "@/lib/video";
import { CLIP_ACCEPT, CLIP_TYPE_LABEL, ONE_MINUTE, PHOTO_ACCEPT, PHOTO_TYPE_LABEL, footageIdOf, maxBytesOf } from "@/lib/video-files";
import type { FootageKind, FootageUpload } from "@/lib/video-files";
import { FOOTAGE_DRAFT_KEY, FootageDraftOwner, clearFootageDraft } from "@/lib/footage-draft";
import { EXTRA_CLIPS_MAX } from "@/lib/market";
import type { LabelState, LinkKind, PlayerRevision, PlayerRevisionState, PlayerVideo, PlayerVideoCardData, VideoClip, VideoStatus } from "@/lib/video";
import { playerDate } from "@/lib/dates";
import { taskLane } from "@/lib/task-lane";
import { BoardState, Notice, OpenLink, useBoard, useVideoAction } from "./video-boards";
import { DeliveredFiles } from "./editor-deliverables";
import { FootageStrip, footageKind } from "./video-card-modal";
import { WithdrawButton } from "./withdraw-button";
import { useJourneyLive } from "./journey-live";
import { ShortlistCards } from "./shortlist-form-card";
import { TooFewClips } from "./too-few-clips";
import { VIDEO_WITHDRAW_CONFIRM } from "@/lib/withdrawals";
import { FILMING_GUIDE_PATH, GUIDE_CAPTION, GUIDE_LOCKED_NOTE, GUIDE_RULES, GUIDE_TICK, GUIDE_TICK_FAILED, GUIDE_TITLE, YOUTUBE_CLIP_ERROR, filmingGuideState, youtubeVideoId } from "@/lib/filming-guide";
import type { FilmingGuideGate } from "@/lib/filming-guide";
import { READING } from "@/lib/youtube-length";
import type { LengthProblem, VideoLength } from "@/lib/youtube-length";
import { useYoutubeLengths } from "./use-youtube-lengths";

/**
 * The player's Video Highlights tab (plan 0091, after plan 0076 PR B's card): a read-only board of the player's one video, in the player's own words.
 * The card cannot be dragged; it opens a modal with what the video's step needs (the submit form, approve, a revision), the same forms and requests as before.
 * Without a video, a "Send your footage" button above the board opens the submit form. Every rule is on the server; this only shows what `GET /api/player/video` answered.
 * Notices sit under the button that triggered them, and typed answers stay in the form when a submission is refused. `PlayerVideoBoardView` and `PlayerVideoDetail` fetch nothing, so the markup tests render them directly.
 */
const SUBMIT_PATH = "/api/player/video", UPLOAD_PATH = "/api/player/video/upload", DECISION_PATH = "/api/player/video/decision";
/** Issue #365: the route that gives the CV photo as photo 1 (copied into the player's footage once). */
export const CV_PHOTO_FOOTAGE_PATH = "/api/player/video/cv-photo";
/** The name the reused CV photo shows in its slot. */
export const CV_PHOTO_NAME = "Your CV photo";
/** The photo rows with the CV photo as photo 1, when every row is still empty; otherwise the rows as they are (the player already picked photos). */
export const withCvPhoto = (rows: readonly Row[], photo: Pick<FootageUpload, "url">): Row[] =>
  rows.some(row => row.source !== "empty") ? [...rows] : [newRow("upload", { url: photo.url, upload: { id: ++uploadIds, name: CV_PHOTO_NAME, progress: 100, problem: "" } }), ...rows.slice(1)];
/**
 * Issue #334 (decision 6): the clip rows with the Application's video link as clip 1, only when the link passes the clip link rule (`footageLinkProblem`) and every clip row is
 * still empty; otherwise the rows as they are. It is a link like any other: the player says what it is (#823).
 */
export const withApplicationVideo = (rows: readonly Row[], url: string | undefined): Row[] => {
  const link = (url ?? "").trim();
  if (!link || footageLinkProblem(link, "clip") !== "" || rows.some(row => row.source !== "empty")) return [...rows];
  return [newRow("link", { url: link }), ...rows.slice(1)];
};
/** True when a kept footage draft holds anything the player put in (a photo, a clip, a title, times, a label or a note). An empty draft is no draft. */
export const draftHasContent = (draft: FootageDraft | null) => Boolean(draft && (
  [...draftRows(draft.photos), ...draftRows(draft.clips)].some(row => row.source !== "empty" || row.url || row.title || row.timestamps) || (draft.labelSuggestion ?? "").trim() || (draft.clipNote ?? "").trim()));
const STATUS_TEXT: Partial<Record<VideoStatus, string>> = {
  admin_review: "We have your footage.",
  ready_for_editing: "Your footage has been accepted and an editor is on it.",
  editing: "Your footage has been accepted and an editor is on it.",
  final_review: "Your footage has been accepted and an editor is on it.",
  revision: "The editor is working on your changes.",
  done: "You approved this video.",
};
const statusTone = (status: VideoStatus): StatusTone => (status === "done" ? "success" : status === "files_missing" || status === "player_review" ? "warning" : "info");

/** A file on its way up. `id` ties progress and the answer to this upload: a late answer for a file the player already removed or replaced is dropped. */
type Upload = { id: number; name: string; size?: number; progress: number; problem: string; file?: File; /** Clips only: the length has been read from the file (it may still be uploading). */ measured?: boolean };
/**
 * A photo or clip row of the form: nothing yet (`empty`), an uploaded file (its portal link, empty while it uploads), or a link the player types.
 * A clip also has its title, timestamps, the length read from its file and, for a link, what the player says it is (null until they choose, issue #823).
 * `length` is a YouTube link's length as the embed player read it (issue #877). Only `withLengths` sets it: it is never typed, kept in a draft or taken from footage sent before.
 */
export type Row = { key: string; source: "empty" | "upload" | "link"; url: string; upload?: Upload; title: string; timestamps: string; durationSeconds: number | null; linkKind: LinkKind | null; length?: VideoLength };
let rowKeys = 0, uploadIds = 0;
const newRow = (source: Row["source"] = "empty", extra: Partial<Row> = {}): Row => ({ key: `row-${++rowKeys}`, source, url: "", title: "", timestamps: "", durationSeconds: null, linkKind: null, ...extra });
const rowOf = (url: string, clip?: VideoClip): Row => newRow(footageIdOf(url) ? "upload" : "link", { url, title: clip?.title ?? "", timestamps: clip?.timestamps ?? "", durationSeconds: footageIdOf(url) ? clip?.durationSeconds ?? null : null, linkKind: clip?.linkKind ?? null });
/** The rows a list starts with: the ones sent before, then empty rows up to the minimum, so the player sees exactly how many are needed. */
const startRows = (rows: Row[], min: number) => [...rows, ...Array.from({ length: Math.max(0, min - rows.length) }, () => newRow())];
/** Applies an upload's progress or answer to its row, only while that row still holds that upload. */
export const forUpload = (rows: readonly Row[], key: string, id: number, change: (row: Row) => Partial<Row>): Row[] =>
  rows.map(row => (row.key === key && row.source === "upload" && row.upload?.id === id ? { ...row, ...change(row) } : row));
const UPLOAD_FAILED = "The file could not be uploaded. Try again.";
/** The clip rule (`clipNeeds`) in the player's words, split by field. */
export const CLIP_TITLE_HINT = "Needed for a link to a full video. Any other clip with no title is shown by its number.";
export const CLIP_TIMESTAMPS_HINT = "Needed for a file of 1 minute or longer, or a link to a full video.";
/** Issue #823: the choice each clip link needs. */
export const LINK_KIND_QUESTION = "What is this link?";
export const LINK_KIND_HELP: Record<LinkKind, string> = {
  single: "The whole video is your clip. No title or timestamps needed; its full length counts.",
  full: "A longer video, such as a whole match. Add timestamps for the moments to use.",
};
/** Under the choice of a single clip whose video counts already (`repeatedClips`). */
export const REPEATED_CLIP = "This video is already in your clips, so this link adds no time.";
const LINK_KIND_OPTIONS = LINK_KINDS.map(value => ({ value, label: LINK_KIND_LABEL[value] }));
/** The file rule under each empty box, and in Before you start. */
export const fileHint = (kind: FootageKind) => `${kind === "photo" ? "JPG, PNG or WebP" : "MP4, MOV or WebM"}, up to ${Math.round(maxBytesOf(kind) / 1024 / 1024)} MB`;
const TIMESTAMPS_EXAMPLE = "e.g. 0:05 - 0:10 Good one-on-one dribbling, 0:15 - 0:20 Strong finish";
/**
 * Issue #367 (decision Q1, assumed): a full video link (or a file whose length could not be read) counts the sum of its start and end times toward the 2:00 minimum. Without times it
 * can read it counts 0:00, and its Timestamps field asks for them.
 */
export const LINK_TIMES_NEEDED = "Add start and end times, such as 0:10 - 0:40. Without them this clip counts 0:00 toward the 2:00 minimum.";
/** Issue #877: why a YouTube video's length could not be read, and what to do. YouTube gives one error for a closed embed, a private and a deleted video, so `closed` names the three. */
export const LENGTH_PROBLEM: Record<LengthProblem, string> = {
  unavailable: "We could not find this YouTube video. It may be private or deleted. Set it to Public or Unlisted and try again, or paste another link.",
  closed: "We could not check this video's length. Embedding is turned off, or the video is private or deleted. In YouTube, allow embedding and set the video to Public or Unlisted, then try again. Or upload the file instead.",
  live: "YouTube gives no length for this video. A live stream has none until it ends. Paste a link to a finished video, or upload the file.",
  unread: "We could not read this video's length. Check your connection and try again.",
};
/** What a link's length line says. */
const lengthText = (length: VideoLength) => (length.state === "read" ? `Length ${minutesSeconds(length.seconds)}` : length.state === "failed" ? LENGTH_PROBLEM[length.problem] : "Reading this video's length…");
export const linkTimesHelp = (timestamps: string) => { const seconds = timestampSeconds(timestamps); return seconds ? `Counts ${minutesSeconds(seconds)} toward the 2:00 minimum.` : LINK_TIMES_NEEDED; };
/** A link's length once YouTube's player has read it. */
const readSeconds = (row: Row) => (row.length?.state === "read" ? row.length.seconds : null);
/** The YouTube video a row links to, or "" (a file, an empty row, a link the form refuses). */
const videoOf = (row: Row) => (row.source === "link" && usable(row, "clip") ? youtubeVideoId(row.url) : "");
/** Issue #877: the clip rows with the length of each YouTube link. A link the reader has not answered yet is being read. */
export const withLengths = (rows: readonly Row[], lengths: ReadonlyMap<string, VideoLength>): Row[] =>
  rows.map(row => { const id = videoOf(row); return id ? { ...row, length: lengths.get(id) ?? READING } : row; });
const readingLength = (row: Row) => row.length?.state === "reading";
/** A row as the clip the server gets. A file has no link kind, and a single clip no title or timestamps, also when some were typed before the player chose it (the row keeps them, for a change back). */
const rowClip = (row: Row): VideoClip => {
  const link = row.source === "link", linkKind = link ? row.linkKind : null;
  return { url: row.url.trim(), title: linkKind === "single" ? "" : row.title.trim(), timestamps: linkKind === "single" ? "" : row.timestamps.trim(), durationSeconds: link ? readSeconds(row) : row.durationSeconds, linkKind };
};
/** The clips that count toward the total: each file in or on its way (once its length is read) and each good link. */
const countedRows = (rows: readonly Row[]) => rows.filter(row => usable(row, "clip") || (going(row) && !measuring(row)));
const countedClips = (rows: readonly Row[]) => countedRows(rows).map(rowClip);
/** The keys of the rows that add no time: a single-clip link to a video the list counts already. */
export const repeatedRows = (rows: readonly Row[]): ReadonlySet<string> => { const counted = countedRows(rows), repeated = repeatedClips(counted.map(rowClip)); return new Set(counted.filter((_, index) => repeated[index]).map(row => row.key)); };
export const footageTotal = (rows: readonly Row[]) => footageSeconds(countedClips(rows));

/** Sends one file to the upload route, with progress. XHR, because `fetch` reports no upload progress. `track` receives the request, so a removed file's upload can be stopped. */
function sendFile(file: File, onProgress: (percent: number) => void, track: (xhr: XMLHttpRequest) => void): Promise<FootageUpload> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    track(xhr);
    xhr.open("POST", UPLOAD_PATH);
    xhr.setRequestHeader("content-type", file.type);
    // Issue #697: the file's own name, so the editor's Download all can keep it. Percent-encoded: a header holds no other characters.
    if (file.name) xhr.setRequestHeader("x-file-name", encodeURIComponent(file.name).slice(0, 600));
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100)); };
    xhr.onload = () => {
      let body: { error?: string } & Partial<FootageUpload> = {};
      try { body = JSON.parse(xhr.responseText); } catch { /* not JSON */ }
      if (xhr.status >= 200 && xhr.status < 300 && body.url) resolve(body as FootageUpload);
      else reject(new Error(body.error || UPLOAD_FAILED));
    };
    xhr.onerror = () => reject(new Error(UPLOAD_FAILED));
    xhr.onabort = () => reject(new Error(UPLOAD_FAILED));
    xhr.send(file);
  });
}

/** The clip's length in whole seconds from its metadata, read in the browser; undefined when the browser cannot read it. */
function readDuration(file: File): Promise<number | null> {
  return new Promise(resolve => {
    const video = document.createElement("video"), url = URL.createObjectURL(file);
    let settled = false;
    const done = (seconds: number | null) => { if (settled) return; settled = true; URL.revokeObjectURL(url); resolve(seconds); };
    video.preload = "metadata";
    video.onloadedmetadata = () => done(Number.isFinite(video.duration) ? Math.floor(video.duration) : null);
    video.onerror = () => done(null);
    // A file the browser cannot read gives up after 5 s (then it is a clip of unknown length, which needs a title), so Clips is never held for long.
    setTimeout(() => done(null), 5_000);
    video.src = url;
  });
}

const hasFile = (row: Row) => Boolean(row.url.trim());
/** A file picked and still uploading (not failed). A clip's title or timestamps are checked while it uploads, once its length is read off the file (`measuring`). */
const going = (row: Row) => row.source === "upload" && !row.url && Boolean(row.upload) && !row.upload?.problem;
/** A clip picked a moment ago whose length is still being read: whether it needs a title or timestamps is not known yet. */
const measuring = (row: Row) => going(row) && !row.upload?.measured;
/** What is wrong with a typed link, by the server's own rule (`footageLinkProblem`); "" for an upload, an empty box or a good link. */
const linkProblem = (row: Row, kind: FootageKind) => (row.source === "link" && hasFile(row) ? footageLinkProblem(row.url, kind) : "");
const LINK_MESSAGE = { long: "This link is too long. Paste a shorter one.", link: "Paste a full link that starts with https://", youtube: YOUTUBE_CLIP_ERROR } as const;
/** A row the server will take: a file that is in, or a good link. */
const usable = (row: Row, kind: FootageKind) => hasFile(row) && !linkProblem(row, kind);

/**
 * The problems a row has, by where they show: under the file slot, the link's kind, the title or the timestamps. Same rules as the server (`clipNeeds`, `clipLengthProblem`), so Send is refused
 * only for what the server would refuse. `length` (a video whose length could not be read) and `range` (times past the video's end) show at once; the others wait for Next or Send.
 */
type RowErrors = { slot?: string; kind?: string; title?: string; timestamps?: string; length?: string; range?: string };
const NEED_MESSAGE = { kind: "Choose single clip or full video.", title: "Add a title for this clip.", timestamps: "Add timestamps for this clip." } as const;
/** `needed`: the empty rows to flag, the first ones while the list is short of its minimum (see `emptyToFlag`). */
function rowErrors(row: Row, index: number, kind: FootageKind, needed: ReadonlySet<string> = new Set()): RowErrors {
  const name = kind === "photo" ? "photo" : "clip";
  const link = linkProblem(row, kind);
  if (link) return { slot: LINK_MESSAGE[link] };
  if (!hasFile(row) && !(kind === "clip" && going(row))) return row.source !== "upload" && needed.has(row.key) ? { slot: `Add ${name} ${index + 1}: choose a file or paste a link.` } : {};
  if (kind === "photo" || measuring(row)) return {};
  const clip = rowClip(row);
  return {
    ...Object.fromEntries(clipNeeds(clip).map(need => [need, need === "timestamps" && row.source === "link" ? "Add timestamps for this full video." : NEED_MESSAGE[need]])),
    ...(row.length?.state === "failed" ? { length: lengthText(row.length) } : {}), ...(pastEnd(clip) ? { range: pastEndMessage(clip.durationSeconds!) } : {}),
  };
}
/** The problems the player sees before they press Next: the ones that are not just something still to fill in. */
const shownAtOnce = ({ length, range }: RowErrors): RowErrors => ({ ...(length ? { length } : {}), ...(range ? { range } : {}) });

/** The empty rows to flag after Send: as many as the list is short of its minimum, first ones first. */
export const emptyToFlag = (rows: readonly Row[], min: number, kind: FootageKind) => {
  // A file still uploading (or one that failed, with its own message) is not an empty box: it is not asked for again and does not count as missing.
  const open = rows.filter(row => !hasFile(row) && row.source !== "upload"), coming = rows.filter(row => row.source === "upload" && !hasFile(row)).length;
  return new Set(open.slice(0, Math.max(0, min - rows.filter(row => usable(row, kind)).length - coming)).map(row => row.key));
};

/** Issue #820. A list up to this long keeps every row open; in a longer one each file is one line until the player opens it. */
export const LONG_LIST = 10;
/** Files read, and files sent, at once per list: the rest wait their turn. */
const READS_AT_ONCE = 4, UPLOADS_AT_ONCE = 3;
/** What a pick of several files left out, in words: files that break the rule, by name, then the ones over the limit. "" when all are in. */
export function leftOutMessage(kind: FootageKind, refused: readonly string[], over: number, limit: number): string {
  const shown = refused.slice(0, 3).join(", "), more = refused.length - 3;
  return [
    refused.length ? `Not added: ${shown}${more > 0 ? ` and ${more} more` : ""}. Each file must be ${fileHint(kind)}.` : "",
    over ? `You can have at most ${limit} ${kind === "photo" ? "photos" : "clips"}. ${plural(over, "file")} ${over === 1 ? "was" : "were"} not added.` : "",
  ].filter(Boolean).join(" ");
}
/** "Single clip" or "Full video" for a link the player has marked, else "". */
const linkKindText = (row: Row) => (row.source === "link" && row.linkKind ? LINK_KIND_LABEL[row.linkKind] : "");
/** What a link is and a clip's length, for one line: "1:05", "Single clip · 1:20". */
const kindAndLength = (row: Row) => { const seconds = rowClip(row).durationSeconds; return [linkKindText(row), seconds !== null && minutesSeconds(seconds)].filter(Boolean).join(" · "); };
/** A row of a long list on one line: what is in it and how it stands. Null when the row has nothing to sum up yet (no file), or its upload or its length failed, so it stays open. */
export function clipSummary(row: Row, index: number, repeated = false): { name: string; note: string; state: "done" | "uploading" | "reading" | "needed" } | null {
  if (row.source === "empty" || (row.source === "link" && !hasFile(row)) || row.upload?.problem || row.length?.state === "failed") return null;
  const errors = rowErrors(row, index, "clip"), needs = errors.slot ?? errors.kind ?? errors.timestamps ?? errors.title ?? errors.range;
  const progress = row.upload?.progress ?? 0, reading = readingLength(row);
  const stands = needs ?? (going(row) ? (progress ? `Uploading ${progress}%` : "Waiting to upload") : repeated ? "Already in your clips, adds no time" : reading ? "Reading its length…" : row.source === "link" ? "Link added" : "Uploaded");
  return { name: rowClip(row).title || clipSource(row), note: [kindAndLength(row), stands].filter(Boolean).join(" · "), state: needs ? "needed" : going(row) ? "uploading" : reading ? "reading" : "done" };
}

/** The photo or clip list: one numbered row per item (`min` to start, more up to `max`), each with its file slot and, for a clip, its title and timestamps. */
function FootageList({ kind, rows, setRows, min, max, limit = max, title, intro, showErrors, disabled = false, repeated, onReadLength }: {
  /** Reads the length of a YouTube video again (issue #877), where lengths are read. */
  onReadLength?: (videoId: string) => void;
  /** The rows that add no time to the 2:00 minimum (`repeatedRows`), where it applies. */
  repeated?: ReadonlySet<string>;
  /** The most the whole video can have, named when a file is refused; `max` is less when some are in already (a revision). */
  limit?: number;
  kind: FootageKind; rows: Row[]; setRows: (update: (rows: Row[]) => Row[]) => void; min: number; max: number; title: string; intro?: string; showErrors: boolean;
  /** While the form is sending: nothing can be added, removed or replaced. */
  disabled?: boolean;
}) {
  const [refused, setRefused] = useState<Record<string, string>>({}), [opened, setOpened] = useState<ReadonlySet<string>>(new Set()), photo = kind === "photo", name = photo ? "Photo" : "Clip";
  // The request and the upload id each row holds now. The id is set before the clip's length is read, so a file removed or replaced in that time never starts uploading.
  const requests = useRef(new Map<string, XMLHttpRequest>()), current = useRef(new Map<string, number>()), list = useRef<HTMLDivElement>(null);
  const [lanes] = useState(() => ({ read: taskLane(READS_AT_ONCE), send: taskLane(UPLOADS_AT_ONCE) }));
  /** Keeps a row open in a long list: one the player opened or works in never folds under their hands. */
  const keepOpen = (key: string) => setOpened(keys => (keys.has(key) ? keys : new Set(keys).add(key)));
  useEffect(() => () => { current.current.clear(); requests.current.forEach(xhr => xhr.abort()); }, []);
  const patch = (key: string, change: Partial<Row>) => setRows(current => current.map(row => (row.key === key ? { ...row, ...change } : row)));
  const refuse = (key: string, message: string) => setRefused(current => ({ ...current, [key]: message }));
  /** Stops a row's upload, if any, before its file is removed or replaced. */
  const stop = (key: string) => { current.current.delete(key); requests.current.get(key)?.abort(); requests.current.delete(key); };
  const added = rows.filter(row => usable(row, kind)).length, needed = emptyToFlag(rows, min, kind);
  function upload(row: Row, file: File) {
    stop(row.key); refuse(row.key, "");
    const id = ++uploadIds, live = () => current.current.get(row.key) === id;
    current.current.set(row.key, id);
    patch(row.key, { source: "upload", url: "", durationSeconds: null, upload: { id, name: file.name, size: file.size, progress: 0, problem: "", file } });
    void (async () => {
      const durationSeconds = photo ? null : await lanes.read(async () => (live() ? readDuration(file) : null));
      if (!live()) return;
      // The length is known before the upload ends, so the clip's title or timestamps are asked for while it uploads (and Next checks them).
      if (!photo) setRows(rows => forUpload(rows, row.key, id, item => ({ durationSeconds, upload: { ...item.upload!, measured: true } })));
      try {
        const answer = await lanes.send(async () => {
          // Removed or replaced while it waited: nothing is sent, and its row no longer holds this upload.
          if (!live()) throw new Error(UPLOAD_FAILED);
          return sendFile(file, progress => setRows(rows => forUpload(rows, row.key, id, item => ({ upload: { ...item.upload!, progress } }))), xhr => requests.current.set(row.key, xhr));
        });
        setRows(rows => forUpload(rows, row.key, id, item => ({ url: answer.url, durationSeconds, upload: { ...item.upload!, progress: 100 } })));
      } catch (error) {
        setRows(rows => forUpload(rows, row.key, id, item => ({ upload: { ...item.upload!, progress: 0, problem: error instanceof Error ? error.message : UPLOAD_FAILED } })));
      } finally {
        if (live()) requests.current.delete(row.key);
      }
    })();
  }
  /** Issue #820: several files picked in one empty box. They fill it, then the other empty rows, then new rows up to `max`; what does not fit or breaks the rule is named under the box. */
  function uploadSeveral(row: Row, files: File[], bad: File[]) {
    const empty = [row, ...rows.filter(item => item.source === "empty" && item.key !== row.key)], fits = files.slice(0, empty.length + Math.max(0, max - rows.length));
    const added = fits.slice(empty.length).map(() => newRow()), targets = [...empty, ...added];
    if (added.length) setRows(current => [...current, ...added]);
    fits.forEach((file, index) => upload(targets[index], file));
    const message = leftOutMessage(kind, bad.map(file => file.name), files.length - fits.length, limit);
    refuse(row.key, message);
    // The box that took the files folds to one line in a long list, so focus goes to its heading. With something left out it stays open and says so.
    if (message) keepOpen(row.key);
    else { const index = rows.findIndex(item => item.key === row.key); requestAnimationFrame(() => focusFootageRow(list.current, index)); }
  }
  /** Adds a row and moves focus to its heading: the add button may go (the list is full now), and the new row is where the player works next. */
  function add() {
    const index = rows.length;
    setRows(current => [...current, newRow()]);
    requestAnimationFrame(() => focusFootageRow(list.current, index));
  }
  function clear(row: Row) { stop(row.key); refuse(row.key, ""); patch(row.key, { source: "empty", url: "", upload: undefined, durationSeconds: null }); }
  function removeRow(row: Row, index: number) {
    stop(row.key);
    setRefused(messages => { const rest = { ...messages }; delete rest[row.key]; return rest; });
    setRows(rows => rows.filter(item => item.key !== row.key));
    // The row's remove button goes with it: focus the heading of the row above (or the new first row), so nothing is pressed by mistake.
    requestAnimationFrame(() => focusFootageRow(list.current, index - 1));
  }
  const slotState = (row: Row, index: number): FileSlotState => {
    if (row.source !== "upload") return { kind: "empty" };
    const label = row.upload?.name ?? `Uploaded ${name.toLowerCase()} ${index + 1}`;
    if (row.upload?.problem) return { kind: "error", name: label, problem: row.upload.problem };
    // The still comes from the file on the device while it uploads and after (no wait for the portal), or from the portal for a file sent before.
    const preview = <FootageThumbnail kind={photo ? "photo" : "clip"} file={row.upload?.file} src={row.url} durationSeconds={photo ? null : row.durationSeconds} label={`${name} ${index + 1}`} />;
    if (!row.url) return { kind: "uploading", name: label, size: row.upload?.size, progress: row.upload?.progress ?? 0, preview };
    return { kind: "done", name: label, size: row.upload?.size, preview };
  };
  const full = rows.length >= max, long = !photo && rows.length > LONG_LIST, sending = rows.filter(going).length;
  return (
    <div ref={list} className="footage-form__list">
    <FootageSection title={title} intro={intro} count={photo && min ? `${added} added · ${PHOTOS_MIN} or ${PHOTOS_MAX} needed` : max ? `${added} added${sending ? ` · ${sending} uploading` : ""} · up to ${max}` : undefined}
      addLabel={rows.length ? `Add another ${name.toLowerCase()}` : `Add a ${name.toLowerCase()}`} onAdd={full ? undefined : add} disabled={disabled}>
        {rows.map((row, index) => {
          const label = `${name} ${index + 1}`, problems = rowErrors(row, index, kind, needed), errors = showErrors ? problems : shownAtOnce(problems);
          const summary = long && !opened.has(row.key) && !Object.keys(errors).length ? clipSummary(row, index, repeated?.has(row.key)) : null;
          if (summary) return (
            <FootageSummaryRow key={row.key} title={label} {...summary} disabled={disabled} onRemove={index >= min ? () => removeRow(row, index) : undefined}
              onEdit={() => { keepOpen(row.key); requestAnimationFrame(() => focusFootageRow(list.current, index)); }} />
          );
          // What the clip rule asks of this clip, once there is one: a file whose length the browser could not read needs a title.
          const lasting = row.durationSeconds !== null && row.durationSeconds >= ONE_MINUTE, reading = measuring(row);
          const known = hasFile(row) || (going(row) && !reading), isLink = row.source === "link", unknownLength = known && !isLink && row.durationSeconds === null;
          // Issue #823: a link asks what it is first, then shows only the fields that kind has.
          const fullVideo = isLink && row.linkKind === "full";
          return (
            <FootageRow key={row.key} title={label} optional={index >= min} onRemove={index >= min ? () => removeRow(row, index) : undefined} disabled={disabled}
              slot={<FileSlot label={label} state={slotState(row, index)} disabled={disabled} accept={photo ? PHOTO_ACCEPT : CLIP_ACCEPT} typeLabel={photo ? PHOTO_TYPE_LABEL : CLIP_TYPE_LABEL} maxBytes={maxBytesOf(kind)}
                hint={fileHint(kind)} error={errors.slot} refusal={refused[row.key]} flagged={Boolean(errors.slot) || (showErrors && Boolean(row.upload?.problem) && !row.url)}
                onFile={file => { keepOpen(row.key); upload(row, file); }} onFiles={photo ? undefined : (files, bad) => uploadSeveral(row, files, bad)} onReject={message => refuse(row.key, message)} onRemove={() => clear(row)}
                link={{ active: row.source === "link", value: row.source === "link" ? row.url : "", onToggle: active => { keepOpen(row.key); refuse(row.key, ""); patch(row.key, { source: active ? "link" : "empty", url: "", linkKind: null }); }, onChange: value => { keepOpen(row.key); patch(row.key, { url: value }); },
                  preview: isLink && known && !linkProblem(row, kind) ? <FootageThumbnail kind={footageKind(row.url.trim(), photo)} src={row.url.trim()} label={`${name} ${index + 1}`} /> : undefined }} />}>
              {row.length && <FootageLength label={label} state={row.length.state} disabled={disabled} onRetry={() => { keepOpen(row.key); onReadLength?.(videoOf(row)); }}>{lengthText(row.length)}</FootageLength>}
              {!photo && isLink && <ChoiceGroup variant="segmented" fill label={LINK_KIND_QUESTION} name={`clip-${index + 1}-link-kind`} required options={LINK_KIND_OPTIONS.map(option => ({ ...option, disabled }))} value={row.linkKind ?? ""} error={errors.kind}
                helper={repeated?.has(row.key) ? REPEATED_CLIP : row.linkKind ? LINK_KIND_HELP[row.linkKind] : "Single clip: the whole video is your clip. Full video: a longer video, such as a whole match."} onChange={value => { keepOpen(row.key); patch(row.key, { linkKind: value as LinkKind }); }} />}
              {!photo && (!isLink || fullVideo) && <>
                <FormField announce={false} label="Title" required={unknownLength || fullVideo} markOptional={known && !unknownLength && !fullVideo} help={reading ? "Reading this clip's length…" : fullVideo ? "Say what the video is, such as the match and date." : !known ? CLIP_TITLE_HINT : unknownLength ? "We could not read this clip's length, so add a title." : `Say what happens in it. Without a title the team sees "${label}".`} error={errors.title}>
                  <Input disabled={disabled} value={row.title} maxLength={CLIP_TITLE_MAX} placeholder="e.g. Header goal from a corner" onChange={event => { keepOpen(row.key); patch(row.key, { title: event.target.value }); }}
                    // Next pressed while the length is read: focus comes here, where the hint says why Clips is held.
                    data-problem={showErrors && reading ? true : undefined} />
                </FormField>
                <FormField announce={false} label="Timestamps" required={fullVideo || (known && lasting)} markOptional={known && !fullVideo && !lasting} help={!known && !fullVideo ? CLIP_TIMESTAMPS_HINT : fullVideo || unknownLength ? linkTimesHelp(row.timestamps) : lasting ? "List the moments the editor should use." : "Not needed for a clip under 1 minute."} error={errors.timestamps ?? errors.range}>
                  <TextareaField disabled={disabled} value={row.timestamps} maxLength={TIMESTAMPS_MAX} counter={false} rows={2} placeholder={TIMESTAMPS_EXAMPLE} onChange={event => { keepOpen(row.key); patch(row.key, { timestamps: event.target.value }); }} />
                </FormField>
              </>}
            </FootageRow>
          );
        })}
    </FootageSection>
    </div>
  );
}

const filled = (rows: readonly Row[]) => rows.filter(hasFile);
const clipBody = (rows: readonly Row[]) => filled(rows).map(rowClip);
/** Still uploading, or an upload failed (never dropped silently, sol-loop S1). */
const uploadState = (rows: readonly Row[]) => ({
  uploading: rows.filter(row => row.source === "upload" && !row.url && !row.upload?.problem).length,
  failed: rows.some(row => row.source === "upload" && !row.url && Boolean(row.upload?.problem)),
});
/** A failed upload on a part the player has left: the notice under Send names that part. */
const failedNotice = (parts: string) => `An upload on ${parts} failed. Go back to ${parts} and remove it or upload the file again before sending.`;
const UPLOAD_FAILED_NOTICE = "An upload failed. Remove it or upload the file again before sending.";
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A link's problem as the checklist names it. Issue #228: a clip link on another site "needs a YouTube link". */
const LINK_ITEM = { long: "has a link that is too long", link: "needs a full link", youtube: "needs a YouTube link" } as const;
/** What the checklist beside Send shows: how many photos and clips are still needed, then each clip or link that needs something, then the uploads. */
export function footageReadiness(photos: readonly Row[], clips: readonly Row[], photosMin = PHOTOS_MIN, clipsMin = 1): ReadinessItem[] {
  const photoCount = photos.filter(row => usable(row, "photo")).length, clipCount = clips.filter(row => usable(row, "clip")).length, { uploading, failed } = uploadState([...photos, ...clips]);
  const items: ReadinessItem[] = [];
  if (photosMin) items.push({ id: "photos", done: photoCount >= photosMin, label: photoCount >= photosMin ? `${plural(photoCount, "photo")} added` : `${plural(photosMin - photoCount, "more photo")} needed` });
  if (clipsMin) items.push({ id: "clips", done: clipCount >= clipsMin, label: clipCount >= clipsMin ? `${plural(clipCount, "clip")} added` : "At least 1 clip needed" });
  // Issue #367: at least 2:00 of footage in total before Send.
  if (clipsMin) { const total = footageTotal(clips); items.push({ id: "footage-total", done: total >= FOOTAGE_MIN_SECONDS, label: total >= FOOTAGE_MIN_SECONDS ? `${minutesSeconds(total)} of footage` : `${footageTotalText(total)}: add ${minutesSeconds(Math.ceil(FOOTAGE_MIN_SECONDS - total))} more` }); }
  photos.forEach((row, index) => { const link = linkProblem(row, "photo"); if (link) items.push({ id: "photo-link-" + row.key, done: false, label: `Photo ${index + 1} ${LINK_ITEM[link]}` }); });
  clips.forEach((row, index) => {
    const errors = rowErrors(row, index, "clip"), link = linkProblem(row, "clip");
    if (errors.slot) items.push({ id: "clip-link-" + row.key, done: false, label: `Clip ${index + 1} ${link ? LINK_ITEM[link] : "needs a full link"}` });
    if (errors.kind) items.push({ id: "clip-kind-" + row.key, done: false, label: `Clip ${index + 1}: choose single clip or full video` });
    if (errors.title) items.push({ id: "clip-title-" + row.key, done: false, label: `Clip ${index + 1} needs a title` });
    if (errors.timestamps) items.push({ id: "clip-times-" + row.key, done: false, label: `Clip ${index + 1} needs timestamps` });
    if (errors.length) items.push({ id: "clip-length-" + row.key, done: false, label: `Clip ${index + 1}: the length of its video could not be read` });
    if (errors.range) items.push({ id: "clip-range-" + row.key, done: false, label: `Clip ${index + 1} has times past the end of its video` });
  });
  const reading = clips.filter(readingLength).length;
  if (reading) items.push({ id: "reading", done: false, label: `Reading the length of ${plural(reading, "link")}` });
  if (uploading) items.push({ id: "uploading", done: false, label: `${plural(uploading, "upload")} still going` });
  if (failed) items.push({ id: "failed", done: false, label: "Remove or redo the failed upload" });
  return items;
}

/** Moves focus to the first field or file slot that blocks sending, once its error is on screen. */
const focusProblemSoon = (form: HTMLElement | null) => requestAnimationFrame(() => focusFirstProblem(form));

/** The submit form's parts, in order (issue #143 follow-up): the photos, the clips, the editor's details, then a review with Send. */
export const FOOTAGE_PARTS = ["photos", "clips", "details", "review"] as const;
export type FootagePart = (typeof FOOTAGE_PARTS)[number];
/** The parts' names (issue #368: the journey tracker's Footage sub-step names the part on screen; this form has no stepper of its own). */
export const PART_STEPS: readonly { title: string }[] = [{ title: "Photos" }, { title: "Clips" }, { title: "Details" }, { title: "Review & send" }];
/** `prep2`: the instructions changed with issue #821, so a choice to hide the old ones does not hide these. */
const PREP_KEY = "fxp.footage.prep2", FILMING_KEY = "fxp.footage.filming";

/** A list is ready to leave: no row with a problem, no failed upload, and enough files in or on their way (an upload still going may finish on a later part). */
function listReady(rows: readonly Row[], kind: FootageKind, min: number) {
  const needed = emptyToFlag(rows, min, kind), { uploading, failed } = uploadState(rows);
  const problem = rows.some((row, index) => Object.keys(rowErrors(row, index, kind, needed)).length > 0);
  // A clip whose length is still being read holds the part (for well under a second) without an error, since its rule is not known yet.
  return !problem && !failed && !(kind === "clip" && rows.some(measuring)) && rows.filter(row => usable(row, kind)).length + uploading >= min;
}

/** Whether each part is ready to leave. Details are optional, so always ready; the review is ready when nothing on the checklist is open. */
export function footagePartsReady(photos: readonly Row[], clips: readonly Row[]): Record<FootagePart, boolean> {
  const photosReady = listReady(photos, "photo", PHOTOS_MIN), clipsReady = listReady(clips, "clip", 1);
  return { photos: photosReady, clips: clipsReady, details: true, review: photosReady && clipsReady && footageReadiness(photos, clips).every(item => item.done) };
}

/** The part a link (`?part=`) may open: the one asked for, or the first earlier part that is not ready yet, so a later part never opens before its turn. */
export function reachablePart(asked: string | null | undefined, ready: Record<FootagePart, boolean>): FootagePart {
  const at = FOOTAGE_PARTS.indexOf(asked as FootagePart);
  if (at < 0) return "photos";
  const blocked = FOOTAGE_PARTS.slice(0, at).findIndex(part => !ready[part]);
  return blocked < 0 ? FOOTAGE_PARTS[at] : FOOTAGE_PARTS[blocked];
}

/** How to film and add the clips. Copy from the Technical Writer (issue #183), to be confirmed by Jaden. */
export const FILMING_GUIDE_TITLE = "How to film your clips";
export const FILMING_GUIDE: readonly PrepItem[] = [
  { id: "what", icon: "star", title: "What clips work", text: "Real match footage of you, on the ball and off it (runs, defending). Start a few seconds before your action and stop after it. Send your best moments, not full halves without timestamps." },
  { id: "how", icon: "video-camera", title: "How to film", text: "Landscape and held steady (a tripod, or a high spot near halfway). Wide enough to show the play around you, close enough to see you. Good light; no zooming in and out, no filters, music or slow motion." },
  { id: "add", icon: "upload", title: "How to add clips", text: `Upload files on the Clips part, several at once if you like: ${fileHint("clip")} each. Or paste a YouTube link set to unlisted, and say if it is a single clip (its full length counts) or a full video (its start and end times count). The video must allow embedding, so that we can check its length. Links from other sites are not accepted.` },
  { id: "mark", icon: "t-shirt", title: "Mark yourself", text: "Add your shirt colour and number in Clip note on the Details part. If they change between clips, say so there too." },
];

/** Issue #821: the written instructions at the top of the form, above the guide video and Photos: what to include, photo quality, then how to film and add clips. The numbers and file rules are the fields' own. */
export const FOOTAGE_PREP: readonly PrepItem[] = [
  { id: "include", icon: "film", title: "What to include", text: `${PHOTOS_MIN} or ${PHOTOS_MAX} photos, and 1 to ${CLIPS_MAX} clips with at least ${minutesSeconds(FOOTAGE_MIN_SECONDS)} in total.` },
  { id: "photos", icon: "camera", title: "Photo quality", text: `Sharp, well-lit photos where you are easy to see. Send the original file, not a screenshot, with no filters or text on it. ${fileHint("photo")} each.` },
  ...FILMING_GUIDE,
  { id: "rule", icon: "clock", title: "Titles and timestamps", text: <>Title: {CLIP_TITLE_HINT}<br />Timestamps: {CLIP_TIMESTAMPS_HINT}</> },
];

export const GUIDE_UNLOCKED = "Form unlocked. Add your photos below.";
/** Next while the form is locked: it moves focus to the guide. */
export const GUIDE_NEXT = "Watch the guide first";
const GUIDE_ICONS = { best: "star", label: "t-shirt", youtube: "youtube-logo" } as const;

/**
 * Issue #228: the filming guide gate, above Photos since issue #821. `gate` is the card's `guide` (a new form only); the tick is stored on the server and opens the form without a
 * reload. Returns the gate's state for the form and the element to show.
 */
function useFilmingGuide(gate: FilmingGuideGate | undefined) {
  const [watchedAt, setWatchedAt] = useState(gate?.watchedAt ?? null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const state = filmingGuideState(gate ? { videoUrl: gate.videoUrl, watchedAt } : null);
  async function markWatched() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(FILMING_GUIDE_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ watched: true }) });
      const body = await response.json().catch(() => ({})) as { watchedAt?: string | null; error?: string };
      if (response.ok && body.watchedAt) setWatchedAt(body.watchedAt);
      else setError(body.error || GUIDE_TICK_FAILED);
    } catch { setError(GUIDE_TICK_FAILED); }
    finally { setBusy(false); }
  }
  return { state, panel: gate ? <FilmingGuidePanel videoUrl={gate.videoUrl} done={state === "open"} busy={busy} error={error} onConfirm={() => void markWatched()} /> : null };
}

/** The gate's markup (pure, for the markup tests): screen 06's title, video, numbered rules and tick. The step's eyebrow and step bar are the wizard's own header. */
export function FilmingGuidePanel({ videoUrl, done, busy = false, error = "", onConfirm, defaultEnded }: { videoUrl: string; done: boolean; busy?: boolean; error?: string; onConfirm: () => void; defaultEnded?: boolean }) {
  return (
    <GuideVideoGate numbered title={GUIDE_TITLE} src={videoUrl} caption={GUIDE_CAPTION} tickLabel={GUIDE_TICK} lockedNote={GUIDE_LOCKED_NOTE} unlockedNote={GUIDE_UNLOCKED}
      rules={GUIDE_RULES.map(rule => ({ id: rule.id, icon: GUIDE_ICONS[rule.id], text: rule.text }))} done={done} busy={busy} error={error} onConfirm={onConfirm} defaultEnded={defaultEnded} />
  );
}

/**
 * The answers of a footage form not sent yet, kept in this tab's sessionStorage on Home, so a refresh keeps them and `?part=` can open the part the player
 * was on (the key is dropped on Sign out and at sign-in: `lib/footage-draft`). Only files that finished uploading (their portal link), typed links, titles, timestamps and the details are kept; a file still uploading or
 * failed comes back as an empty box. Cleared once the footage is sent. Nothing leaves the device.
 */
type DraftRow = Pick<Row, "source" | "url" | "title" | "timestamps" | "durationSeconds" | "linkKind"> & { name?: string; size?: number };
export type FootageDraft = { photos: DraftRow[]; clips: DraftRow[]; /** Issue #367: the player's suggested label ("" for none). */ labelSuggestion: string; clipNote: string; /** The account that wrote it (see `FootageDraftOwner`). */ owner?: string };
const draftRow = (row: Row): DraftRow => {
  const done = row.source !== "upload" || Boolean(row.url);
  return { source: done ? row.source : "empty", url: done ? row.url : "", title: row.title, timestamps: row.timestamps, durationSeconds: done ? row.durationSeconds : null, linkKind: row.linkKind, ...(done && row.upload ? { name: row.upload.name, size: row.upload.size } : {}) };
};
export const footageDraft = (photos: readonly Row[], clips: readonly Row[], labelSuggestion: string, clipNote: string): FootageDraft => ({ photos: photos.map(draftRow), clips: clips.map(draftRow), labelSuggestion, clipNote });
/** Rows from a kept draft; anything that does not read as one is ignored. */
export function draftRows(rows: unknown): Row[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap(item => {
    const row = item as Partial<DraftRow>;
    if (!row || (row.source !== "empty" && row.source !== "upload" && row.source !== "link") || typeof row.url !== "string") return [];
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    const seconds = row.source === "upload" && typeof row.durationSeconds === "number" && Number.isFinite(row.durationSeconds) ? row.durationSeconds : null;
    const upload = row.source === "upload" && row.url ? { id: 0, name: text(row.name) || "Uploaded file", size: typeof row.size === "number" ? row.size : undefined, progress: 100, problem: "" } : undefined;
    return [newRow(row.source === "upload" && !row.url ? "empty" : row.source, { url: row.url, title: text(row.title), timestamps: text(row.timestamps), durationSeconds: seconds, linkKind: LINK_KINDS.find(kind => kind === row.linkKind) ?? null, upload })];
  });
}
/** The kept draft when `owner` wrote it; another account's draft is never read. */
export const readDraft = (owner: string): FootageDraft | null => {
  try { const value = JSON.parse(window.sessionStorage.getItem(FOOTAGE_DRAFT_KEY) ?? "null"); return value && typeof value === "object" && owner && value.owner === owner ? value as FootageDraft : null; } catch { return null; }
};
const writeDraft = (draft: FootageDraft | null) => { try { if (draft) window.sessionStorage.setItem(FOOTAGE_DRAFT_KEY, JSON.stringify(draft)); else window.sessionStorage.removeItem(FOOTAGE_DRAFT_KEY); } catch { /* storage blocked: the draft lasts until a refresh */ } };

/** Where a clip comes from, for the review: the file's name, or the link's site. */
const clipSource = (row: Row) => (row.source === "link" ? mediaProvider(row.url.trim()).host || row.url.trim() : row.upload?.name ?? "Uploaded file");

/** One clip on one line for the review of a long list: its title or file name, what the link is, its length and its timestamps. */
const reviewLine = (row: Row) => [rowClip(row).title || clipSource(row), kindAndLength(row), rowClip(row).timestamps].filter(Boolean).join(" · ");

/** Issue #367: the running total under the clips, "1:24 of 2:00 minimum", read out as it changes. */
export function FootageTotal({ seconds, repeated = 0, reading = 0 }: { seconds: number; /** How many links add no time (`repeatedRows`). */ repeated?: number; /** Issue #877: how many links are not in the total yet. */ reading?: number }) {
  const short = seconds < FOOTAGE_MIN_SECONDS;
  return (
    <p className={`footage-total${short ? " footage-total--short" : ""}`} role="status" aria-live="polite">
      <Icon name={short ? "clock" : "check-circle"} size={16} /> <span>Footage total: <strong>{footageTotalText(seconds)}</strong></span>
      {reading > 0 && <span className="footage-total__hint">Reading the length of {plural(reading, "link")}. The total goes up as they are read.</span>}
      {repeated > 0 && <span className="footage-total__hint">{plural(repeated, "link")} {repeated === 1 ? "adds no time: its" : "add no time: their"} video is already in your clips.</span>}
      {short && <span className="footage-total__hint">Uploaded files and single-clip links count their full length; full videos count their start and end times.</span>}
    </p>
  );
}

export const LABEL_FROM_CV_HELP = "Built from your CV: name, primary position and year of birth. To change it, update your CV or suggest a change.";
export const LABEL_SUGGEST_HELP = `Up to ${LABEL_MAX} characters. An admin approves it when they check your footage; until then your CV label is used.`;
/** Issue #367: the on-screen label from the CV, read only, and the player's suggested change (optional). */
export function LabelField({ label, suggestion, suggesting, disabled, onSuggest, onChange, onCancel }: {
  label: string; suggestion: string; suggesting: boolean; disabled?: boolean; onSuggest: () => void; onChange: (value: string) => void; onCancel: () => void;
}) {
  return (
    <div className="footage-label">
      <FormField label="On-screen label" help={LABEL_FROM_CV_HELP}><Input readOnly aria-readonly="true" value={label} placeholder="Fill in your CV to build your label" /></FormField>
      {suggesting
        ? <>
          <FormField label="Suggested label" help={LABEL_SUGGEST_HELP}><Input disabled={disabled} value={suggestion} maxLength={LABEL_MAX} placeholder="e.g. Alex Cruz · ST · 2007" onChange={event => onChange(event.target.value)} /></FormField>
          <div><Button type="button" size="small" variant="clear" icon="close" disabled={disabled} onClick={onCancel}>Remove suggestion</Button></div>
        </>
        : <div><Button type="button" size="small" variant="secondary" icon="edit" disabled={disabled} onClick={onSuggest}>Suggest a change</Button></div>}
    </div>
  );
}

const SUGGESTION_TONE: Record<LabelState, StatusTone> = { suggested: "info", approved: "success", declined: "warning" };

/** Where a locked form sends the player: the tick once the video has ended, else the video. */
const focusGuide = (section: HTMLElement | null) => { const guide = section?.querySelector(".ds-guide"); (guide?.querySelector<HTMLElement>("input:enabled") ?? guide?.querySelector<HTMLElement>("video"))?.focus(); };

/** The heading of a part, focused when the part opens so a screen reader starts there. */
const focusPart = (section: HTMLElement | null) => requestAnimationFrame(() => section?.querySelector<HTMLElement>(".ds-footage-section__title")?.focus());

/**
 * The footage form as a wizard: a numbered bar (Photos, Clips, Details, Review & send), the written instructions and the guide video on the first part, then one part at a time with
 * Back and Next. Next checks only the part on screen, shows each problem under its field and moves focus to the first one. Every part stays mounted (only
 * hidden), so uploads keep going and answers stay while the player moves between parts. Finished parts can be pressed; a later part opens only once every
 * part before it is ready. With `partInUrl` (the Home step) the part is kept in `?part=`, so a refresh opens the same part when it may be opened (read after
 * mount, so the server's markup and the first client render agree). Footage sent before (files missing) opens on the review, every part done, with Edit on
 * each card. The request is the same as before: photos, clips, on-screen label and clip note.
 * Issue #821: while the guide is not watched and ticked the form stays on Photos with every field off, and the instructions cannot be hidden. Without a guide link nothing is
 * locked, and the instructions can be hidden once the player has gone past Photos.
 */
export function SubmissionForm({ video, label = "", applicationVideo = "", guide, onDone, partInUrl = false, path = SUBMIT_PATH }: { /** Issue #490: `/api/player/video/new-footage` for new footage from a live player. */ path?: string; video?: PlayerVideo; /** Issue #367: the CV label, read only. */ label?: string; /** Issue #334: the Application's video link, clip 1 of a new form. */ applicationVideo?: string;
  /** Issue #228: the filming guide gate of a new form (the card's `guide`). Ignored for footage sent before: a resubmission is never gated. */ guide?: FilmingGuideGate; onDone: () => void; partInUrl?: boolean }) {
  const [photos, setPhotos] = useState(() => startRows((video?.photos ?? []).map(url => rowOf(url)), PHOTOS_MIN));
  const [typedClips, setClips] = useState(() => startRows((video?.clips ?? []).map(clip => rowOf(clip.url, clip)), 1));
  // Issue #877: YouTube's embed player reads the length of each link, here only. A form with no YouTube link never contacts YouTube.
  const { lengths, retry: readAgain } = useYoutubeLengths(typedClips.map(videoOf).filter(Boolean)), clips = withLengths(typedClips, lengths);
  // Issue #367: the label comes from the CV; the player may only suggest another. A declined suggestion is not offered again.
  const kept = video?.labelSuggestion && video.labelSuggestion.state !== "declined" ? video.labelSuggestion.text : "";
  const [suggestion, setSuggestion] = useState(kept), [suggesting, setSuggesting] = useState(Boolean(kept)), [clipNote, setClipNote] = useState(video?.clipNote ?? "");
  const ready = footagePartsReady(photos, clips);
  // Sent footage opens on the review when it is all still good; a new form on Photos. The address is read after mount (below), never during render.
  const [chosen, setPart] = useState<FootagePart>(() => (video ? reachablePart("review", ready) : "photos"));
  const [tried, setTried] = useState({ photos: false, clips: false });
  // The part the address asked for when the form opened. Read once and kept, so React's development double mount (which drops `?part=` on its unmount) cannot lose it.
  const [askedPart] = useState(() => (partInUrl && typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("part") : null));
  // A new form on Home keeps its answers in this tab (see FOOTAGE_DRAFT_KEY). Read once, like the part, and applied after mount.
  const owner = useContext(FootageDraftOwner), keepDraft = partInUrl && !video && Boolean(owner);
  const [draft] = useState(() => (keepDraft && typeof window !== "undefined" ? readDraft(owner) : null));
  // Saving starts once the kept draft is in state, so the empty first rows never replace it (also under React's development double mount).
  const [restored, setRestored] = useState(!draft);
  const focusNext = useRef<((section: HTMLElement | null) => void) | null>(null);
  const form = useRef<HTMLFormElement>(null), action = useVideoAction(path, () => { if (keepDraft) writeDraft(null); onDone(); });
  const sections: Record<FootagePart, RefObject<HTMLElement | null>> = { photos: useRef(null), clips: useRef(null), details: useRef(null), review: useRef(null) };
  // Issue #228: while the guide is not watched and ticked, the whole form is locked (a new form only) and stays on Photos, where the guide is (issue #821).
  const filming = useFilmingGuide(video ? undefined : guide), locked = filming.state === "locked", part = locked ? "photos" : chosen, off = action.busy || locked;
  // The instructions count as read once the guide is ticked or the player has gone past Photos (in this form, so another player on this device still sees them first).
  const [passed, setPassed] = useState(Boolean(video)), read = passed || filming.state === "open";
  const { uploading, failed } = uploadState([...photos, ...clips]), at = FOOTAGE_PARTS.indexOf(part);
  const readiness = footageReadiness(photos, clips);
  const total = footageTotal(clips), reading = clips.filter(readingLength).length, repeated = repeatedRows(clips), short = total < FOOTAGE_MIN_SECONDS, suggested = suggesting ? suggestion.trim() : "";
  const body = () => ({ photos: filled(photos).map(row => row.url.trim()), clips: clipBody(clips), labelSuggestion: suggested, clipNote });

  useEffect(() => {
    let rows = { photos, clips };
    if (draft) {
      rows = { photos: startRows(draftRows(draft.photos).slice(0, PHOTOS_MAX), PHOTOS_MIN), clips: startRows(draftRows(draft.clips).slice(0, CLIPS_MAX), 1) };
      setPhotos(rows.photos); setClips(rows.clips);
      const kept = typeof draft.labelSuggestion === "string" ? draft.labelSuggestion : "";
      setSuggestion(kept); setSuggesting(Boolean(kept)); setClipNote(typeof draft.clipNote === "string" ? draft.clipNote : "");
      setRestored(true);
    }
    // A locked form starts at the guide, and stays there when the tick opens it.
    if (!askedPart || locked) return;
    const target = reachablePart(askedPart, footagePartsReady(rows.photos, rows.clips));
    setPart(target);
    // Only on open: later changes of the rows never move the player.
  }, [askedPart, draft]);
  // Issue #365: a new form starts with the CV photo as photo 1, once the kept draft (if any) is back; it counts toward the minimum and can be removed or replaced.
  // Only when every photo row is still empty, so a photo the player picked (or a kept draft's) is never replaced. A missing CV photo leaves the rows as they are.
  const seeded = useRef(false);
  useEffect(() => {
    if (video || !restored || seeded.current) return;
    seeded.current = true;
    if (photos.some(row => row.source !== "empty")) return;
    void fetch(CV_PHOTO_FOOTAGE_PATH, { method: "POST" }).then(async response => {
      if (!response.ok) return;
      const photo = await response.json() as Partial<FootageUpload>;
      if (photo.url && footageIdOf(photo.url)) setPhotos(rows => withCvPhoto(rows, { url: photo.url! }));
    }).catch(() => undefined);
    // Once per form: later changes of the rows never add it again.
  }, [video, restored]);
  // Issue #334 (decision 6): a new form with no saved footage and no kept draft starts with the Application's video link as clip 1, once. Nothing is saved until the player sends.
  const appSeeded = useRef(false);
  useEffect(() => {
    if (video || !restored || appSeeded.current) return;
    appSeeded.current = true;
    if (draftHasContent(draft)) return;
    setClips(rows => withApplicationVideo(rows, applicationVideo));
  }, [video, restored, draft, applicationVideo]);
  // Every change is kept for a refresh, after the kept draft (if any) is back in place.
  useEffect(() => {
    if (keepDraft && restored) writeDraft({ ...footageDraft(photos, typedClips, suggested, clipNote), owner });
  }, [keepDraft, restored, owner, photos, typedClips, suggested, clipNote]);
  // Focus follows the part once it is on screen (not on a timer that may run before React commits it).
  useEffect(() => {
    const focus = focusNext.current;
    focusNext.current = null;
    focus?.(sections[part].current);
    if (part !== "photos") setPassed(true);
  }, [part]);
  // The part in the address, replaced (not pushed) so Back in the browser still leaves the page; dropped when the form goes (sent, or another step).
  useEffect(() => {
    if (!partInUrl) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("part") !== part) { url.searchParams.set("part", part); window.history.replaceState(window.history.state, "", url); }
  }, [part, partInUrl]);
  useEffect(() => () => {
    if (!partInUrl) return;
    const url = new URL(window.location.href);
    if (url.searchParams.has("part")) { url.searchParams.delete("part"); window.history.replaceState(window.history.state, "", url); }
  }, [partInUrl]);

  function go(next: FootagePart, focus: (section: HTMLElement | null) => void = focusPart) {
    if (next === part) { focus(sections[next].current); return; }
    focusNext.current = focus;
    setPart(next);
  }
  /** Shows the problems of `target` and moves focus to the first, once the part is on screen. */
  function stopAt(target: FootagePart) {
    if (target === "photos" || target === "clips") setTried(value => ({ ...value, [target]: true }));
    if (target !== part) go(target, focusProblemSoon); else focusProblemSoon(sections[target].current);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (locked) { focusGuide(sections.photos.current); return; }
    if (part !== "review") {
      if (!ready[part]) { stopAt(part); return; }
      go(FOOTAGE_PARTS[at + 1]);
      return;
    }
    if (uploading || failed || reading || action.busy) return;
    const blocked = FOOTAGE_PARTS.find(item => item !== "review" && !ready[item]);
    if (blocked) { setTried({ photos: true, clips: true }); stopAt(blocked); return; }
    // Only an upload still going or failed is left here, and Send is off for both; the checklist says which, so focus goes to the part's heading above it.
    if (readiness.some(item => !item.done)) { setTried({ photos: true, clips: true }); focusPart(sections.review.current); return; }
    void action.run(body());
  }
  // Issue #368: the part on screen and the running total go to the journey tracker's Footage sub-step (a new form only; sent footage is the tracker's "Sent").
  useJourneyLive("footage", video ? undefined : { part: PART_STEPS[at].title, seconds: total });
  const editClip = (index: number) => go("clips", section => requestAnimationFrame(() => focusFootageRow(section, index)));
  const photoRows = photos.filter(row => usable(row, "photo")), clipRows = clips.map((row, index) => ({ row, index })).filter(({ row }) => usable(row, "clip"));

  return (
    <form ref={form} className="video-card__form footage-form footage-wizard" noValidate onSubmit={submit} onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <section ref={sections.photos} className="footage-wizard__part" hidden={part !== "photos"}>
        <PrepPanel items={FOOTAGE_PREP} storageKey={PREP_KEY} pinned={!read} />
        {filming.panel}
        <FootageList kind="photo" title="Photos" intro={locked ? GUIDE_LOCKED_NOTE : photos.some(row => row.upload?.name === CV_PHOTO_NAME && row.url) ? "We added your CV photo as photo 1. Replace or remove it if you like." : undefined} rows={photos} setRows={setPhotos} min={PHOTOS_MIN} max={PHOTOS_MAX} showErrors={tried.photos} disabled={off} />
      </section>
      <section ref={sections.clips} className="footage-wizard__part" hidden={part !== "clips"}>
        {/* Footage sent before opens past Photos, so its Clips part keeps the filming help. */}
        {video && <PrepPanel title={FILMING_GUIDE_TITLE} items={FILMING_GUIDE} storageKey={FILMING_KEY} />}
        <FootageList kind="clip" title="Clips" rows={clips} setRows={setClips} min={1} max={CLIPS_MAX} showErrors={tried.clips} disabled={off} repeated={repeated} onReadLength={readAgain} />
        <FootageTotal seconds={total} repeated={repeated.size} reading={reading} />
      </section>
      <section ref={sections.details} className="footage-wizard__part" hidden={part !== "details"}>
        <FootageSection title="For the editor" count="Optional">
          <div className="footage-form__extras-grid">
            <FormField label="Clip note" help="Your shirt colour and number."><TextareaField disabled={off} value={clipNote} maxLength={NOTE_MAX} counter={false} rows={2} placeholder="e.g. White shirt, number 9" onChange={event => setClipNote(event.target.value)} /></FormField>
          </div>
          <LabelField label={label} suggestion={suggestion} suggesting={suggesting} disabled={off}
            onSuggest={() => setSuggesting(true)} onChange={setSuggestion} onCancel={() => { setSuggesting(false); setSuggestion(""); }} />
        </FootageSection>
      </section>
      <section ref={sections.review} className="footage-wizard__part" hidden={part !== "review"}>
        <FootageSection title="Check and send" intro="An admin checks your footage before an editor starts.">
          <div className="footage-review">
            <ReviewCard title="Photos" rows={[]} onEdit={() => go("photos")} editLabel="Edit photos"
              media={photoRows.length ? <div className="review-card__strip">{part === "review" && photoRows.map(row => <FootageThumbnail key={row.key} kind={row.source === "link" ? footageKind(row.url.trim(), true) : "photo"} file={row.upload?.file} src={row.url} label={`Photo ${photos.indexOf(row) + 1}`} />)}</div> : <p className="muted">No photos yet.</p>} />
            {/* Issue #820: a long list is one card with a line per clip, so Send stays in reach. */}
            {clipRows.length > LONG_LIST && <ReviewCard title={plural(clipRows.length, "clip")} onEdit={() => go("clips")} editLabel="Edit clips" rows={clipRows.map(({ row, index }) => [`Clip ${index + 1}`, reviewLine(row)])} />}
            {clipRows.length <= LONG_LIST && clipRows.map(({ row, index }) => (
              <ReviewCard key={row.key} title={`Clip ${index + 1}`} onEdit={() => editClip(index)} editLabel={`Edit clip ${index + 1}`} emptyText="Not added"
                media={part === "review" ? <FootageThumbnail kind={row.source === "link" ? footageKind(row.url.trim(), false) : "clip"} file={row.upload?.file} src={row.url} durationSeconds={row.durationSeconds} label={`Clip ${index + 1}`} /> : <span className="ds-thumb" aria-hidden="true" />}
                rows={[...(row.source === "link" ? [["Type", linkKindText(row)], ["Length", readSeconds(row) === null ? "" : minutesSeconds(readSeconds(row)!)]] as [string, string][] : []), ...(rowClip(row).linkKind === "single" ? [] : [["Title", row.title.trim()], ["Timestamps", row.timestamps.trim()]] as [string, string][]), ["From", clipSource(row)]]} />
            ))}
            {!clipRows.length && <ReviewCard title="Clips" rows={[]} onEdit={() => go("clips")} editLabel="Edit clips" media={<p className="muted">No clips yet.</p>} />}
            <ReviewCard title="Details" rows={[["Clip note", clipNote.trim()], ["On-screen label", label], ...(suggested ? [["Suggested label", `${suggested} (an admin approves it)`] as [string, string]] : [])]} emptyText="Not added" onEdit={() => go("details")} editLabel="Edit details" />
          </div>
          <FootageTotal seconds={total} repeated={repeated.size} reading={reading} />
        </FootageSection>
        <ReadinessList items={readiness} />
      </section>
      <div className="footage-form__send">
        <WizardActions showBack={at > 0} onBack={() => go(FOOTAGE_PARTS[at - 1])}
          nextLabel={locked ? GUIDE_NEXT : part === "review" ? (uploading ? "Uploading…" : reading ? "Checking lengths…" : action.busy ? "Sending…" : "Send for review") : `Next: ${PART_STEPS[at + 1].title}`}
          // Issue #367: Send stays off until the clips add up to 2:00 (the server refuses less too).
          nextProps={part === "review" ? { disabled: action.busy || uploading > 0 || reading > 0 || failed || short, "aria-busy": action.busy || undefined } : undefined} />
        <Notice text={failed ? failedNotice([uploadState(photos).failed && "Photos", uploadState(clips).failed && "Clips"].filter(Boolean).join(" and ")) : action.problem} />
      </div>
    </form>
  );
}

function ApproveButton({ onDone }: { onDone: () => void }) {
  const action = useVideoAction(DECISION_PATH, onDone);
  return <div className="video-card__form"><Button type="button" size="small" disabled={action.busy} onClick={() => void action.run({ decision: "approve" })}>Approve video</Button><Notice text={action.problem} /></div>;
}

/** The revision request: the note, and optional clips the player forgot (plan 0096), up to `CLIPS_MAX` on the whole video. */
function RevisionForm({ left, existingClips, onDone }: { left: number; existingClips: number; onDone: () => void }) {
  const [note, setNote] = useState(""), [clips, setClips] = useState<Row[]>([]), [tried, setTried] = useState(false), action = useVideoAction(DECISION_PATH, onDone);
  const form = useRef<HTMLFormElement>(null), { uploading, failed } = uploadState(clips), room = Math.max(0, CLIPS_MAX - existingClips);
  // The server needs the note, so the checklist starts with it; then what any added clip still needs, or how many clips are in.
  const count = clips.filter(row => usable(row, "clip")).length, noteDone = Boolean(note.trim()), clipItems = footageReadiness([], clips, 0, 0).filter(item => !item.done);
  const readiness: ReadinessItem[] = [
    { id: "note", done: noteDone, label: noteDone ? "Change written" : "Say what should change" },
    ...clipItems,
    ...(count && !clipItems.length ? [{ id: "clips", done: true, label: `${plural(count, "clip")} added` }] : []),
  ];
  const blocked = !noteDone || clipItems.length > 0;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (uploading || failed) return;
    setTried(true);
    if (blocked) { focusProblemSoon(form.current); return; }
    void action.run({ decision: "revise", note, clips: clipBody(clips) });
  }
  return (
    <form ref={form} className="video-card__form footage-form" noValidate onSubmit={submit} onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <FormField announce={false} label="What should change" required help={`${left} of ${MAX_REVISIONS} revision requests left.`} error={tried && !noteDone ? "Say what should change." : undefined}><TextareaField disabled={action.busy} value={note} maxLength={NOTE_MAX} rows={3} onChange={event => setNote(event.target.value)} /></FormField>
      <FootageList kind="clip" title="Add clips (optional)" intro={room ? "Forgot a clip? Add it here." : `Your video already has ${CLIPS_MAX} clips, the most it can have.`} rows={clips} setRows={setClips} min={0} max={room} limit={CLIPS_MAX} showErrors={tried} disabled={action.busy} />
      <div className="footage-form__send">
        <ReadinessList items={readiness} readyText="Ready to request" />
        <Button type="submit" variant="secondary" disabled={action.busy || uploading > 0 || failed}>{uploading ? "Uploading…" : action.busy ? "Sending…" : "Request a revision"}</Button>
        <Notice text={failed ? UPLOAD_FAILED_NOTICE : action.problem} />
      </div>
    </form>
  );
}

const REVISION_TONE: Record<PlayerRevisionState, StatusTone> = { approved: "success", returned: "warning", with_editor: "info" };
/**
 * Issue #138: the player's own revision requests, oldest first, as a plain list (every item shown). Each item: "Revision N of 3" and the UTC date of the request,
 * the note as plain text with its line breaks, the clips added with it (title, or "Clip N") with an "Open clip" link,
 * and where the request stands. Each item's body is cut to 3 lines with Show more / Show less when it is longer. Nothing when there is none.
 */
export function RevisionHistory({ revisions }: { revisions: PlayerRevision[] }) {
  const title = useId();
  if (!revisions.length) return null;
  return (
    <section className="video-section video-revisions" aria-labelledby={title}>
      <h3 id={title} className="video-section__title">Revision requests</h3>
      <ol className="video-revisions__list">
        {revisions.map(revision => (
          <li key={revision.number} className="video-revisions__item">
            <div className="video-revisions__head">
              <h4 className="video-revisions__title">Revision {revision.number} of {MAX_REVISIONS}</h4>
              <time className="video-revisions__date" dateTime={revision.requestedAt}>{playerDate(revision.requestedAt.slice(0, 10))}</time>
            </div>
            <ShowMore lines={3} className="video-revisions__more"><div className="video-revisions__body">
            <p className="video-revisions__note">{revision.note}</p>
            {revision.clips.length > 0 && (
              <ul className="video-revisions__clips" aria-label={`Clips added with revision ${revision.number}`}>
                {revision.clips.map((clip, index) => {
                  const name = clip.title || `Clip ${index + 1}`;
                  return <li key={`${index}-${clip.url}`}><span className="video-revisions__clip-title">{name}</span><a className="player-link" href={clip.url} target="_blank" rel="noopener noreferrer" aria-label={`Open clip: ${name}`}>Open clip <Icon name="external-link" size={14} /></a></li>;
                })}
              </ul>
            )}
            <p className="video-revisions__state"><span className="sr-only">Status: </span><StatusBadge tone={REVISION_TONE[revision.state]}>{PLAYER_REVISION_STATE_LABEL[revision.state]}</StatusBadge></p>
            </div></ShowMore>
          </li>
        ))}
      </ol>
    </section>
  );
}

const FinalVideo = ({ url }: { url: string }) => (
  <div><dt>Final video</dt><dd>{footageIdOf(url)
    ? <MediaThumbnail kind="clip" url={url} label="Your final video" title="Play your final video" />
    : <OpenLink href={url} label="Open final video" />}</dd></div>
);

/** Issue #793: a completed player's own video, view and download only, at whatever step it stopped: the same files as `PlayerVideoDetail`, with no form and nothing to answer. */
export function CompletedVideo({ video, oldLink }: { video: PlayerVideo | null; oldLink: string }) {
  if (!video) return oldLink ? <OpenLink href={oldLink} label="Open video" /> : <p>There is no video on your profile.</p>;
  return (
    <div className="video-player-card">
      {video.finalUrl ? <dl className="player-info"><FinalVideo url={video.finalUrl} /></dl> : oldLink && <OpenLink href={oldLink} label="Open video" />}
      {video.deliverables && <DeliveredFiles items={video.deliverables} />}
      <section className="video-section" aria-label="Your footage"><h3 className="video-section__title">Your footage</h3><FootageStrip photos={video.photos} clips={video.clips} /></section>
      <RevisionHistory revisions={video.revisions} />
    </div>
  );
}

/** The modal's body for the card: a portal video at its status, or a GHL video link (`complete`). Only what the server sent: no ID, editor or staff note exists here; the editor's files only from Player Review on (issue #699). */
export function PlayerVideoDetail({ card, onDone, partInUrl = false }: { card: PlayerVideoCardData; onDone: () => void; /** On Home: the footage form keeps its part in `?part=`. */ partInUrl?: boolean }) {
  // Issues #819 and #875: once the footage is sent, or GHL has the video, and `shortlist_v1` is on, the Shortlist form is the next step; the approved video's YouTube upload and link are part of it. Issue #897: locked, with the payment to make, until the player is paid in full.
  const next = "shortlist" in card && card.shortlist && <ShortlistCards data={card.shortlist} nextStep onSaved={onDone} />;
  if (card.state === "complete") return <div className="video-player-card"><p>Your highlight video is complete.</p>{next}<OpenLink href={card.videoUrl} label="Open video" /></div>;
  if (card.state !== "video") return null;
  const { video, support } = card, text = STATUS_TEXT[video.status], editable = PLAYER_EDITABLE.includes(video.status), used = MAX_REVISIONS - video.revisionsLeft;
  return (
    <div className="video-player-card">
      {text && <p>{text}</p>}
      {next}
      {(video.finalUrl || (video.status !== "done" && used > 0) || (!editable && (video.onScreenLabel || video.labelSuggestion || video.clipNote))) && (
        <dl className="player-info">
          {video.finalUrl && <FinalVideo url={video.finalUrl} />}
          {video.status !== "done" && used > 0 && <div><dt>Revision requests</dt><dd>{used} of {MAX_REVISIONS} used</dd></div>}
          {!editable && video.onScreenLabel && <div><dt>On-screen label</dt><dd>{video.onScreenLabel}</dd></div>}
          {!editable && video.labelSuggestion && <div><dt>Suggested label</dt><dd>{video.labelSuggestion.text} <StatusBadge tone={SUGGESTION_TONE[video.labelSuggestion.state]}>{LABEL_STATE_TEXT[video.labelSuggestion.state]}</StatusBadge></dd></div>}
          {!editable && video.clipNote && <div><dt>Clip note</dt><dd>{video.clipNote}</dd></div>}
        </dl>
      )}
      {video.deliverables && <DeliveredFiles items={video.deliverables} />}
      {video.missingFilesNote && <Alert tone="warning" title="What is missing">{video.missingFilesNote}</Alert>}
      {editable
        ? <SubmissionForm video={video} label={card.label ?? video.onScreenLabel} onDone={onDone} partInUrl={partInUrl} />
        : <section className="video-section" aria-label="Your footage"><h3 className="video-section__title">Your footage</h3><FootageStrip photos={video.photos} clips={video.clips} /></section>}
      {/* Issue #163: before an editor has it, the player can withdraw the submission and send a new one. */}
      {video.canWithdraw && video.id && (
        <section className="video-section" aria-label="Withdraw submission">
          <p>Sent the wrong footage? Withdraw this submission. Its photos and clips are deleted and you can send a new one.</p>
          <WithdrawButton path="/api/player/video" body={{ id: video.id }} label="Withdraw submission" confirm={VIDEO_WITHDRAW_CONFIRM} onDone={onDone} />
        </section>
      )}
      <RevisionHistory revisions={video.revisions} />
      {video.status === "player_review" && (
        <section className="video-section video-card__form" aria-label="Your review">
          <h3 className="video-section__title">Your review</h3>
          <p>{video.revisionsLeft > 0 ? "Watch your video, then approve it or ask for changes." : "Watch your video, then approve it."}</p>
          <ApproveButton onDone={onDone} />
          {video.revisionsLeft > 0
            ? <RevisionForm left={video.revisionsLeft} existingClips={video.clips.length} onDone={onDone} />
            : <p>You have used all {MAX_REVISIONS} revision requests. You can approve this video, or contact an admin {support ? `at ${support}` : "using the details in your Welcome guide"}.</p>}
        </section>
      )}
    </div>
  );
}

/** The card's modal: one pane, with only the player's status above the title (plan 0098). It stays open after an action and follows the card; the body is keyed by status, so a new step starts with fresh forms. */
function PlayerVideoModal({ card, status, onChanged, onClose }: { card: PlayerVideoCardData; status: VideoStatus; onChanged: () => unknown; onClose: () => void }) {
  return (
    <Modal open size="lg" title={PLAYER_CARD_TITLE} onClose={onClose}
      eyebrow={<StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge>}>
      <PlayerVideoDetail key={status} card={card} onDone={() => void onChanged()} />
    </Modal>
  );
}

/** Puts focus on the card's title once the dialog's own hand-back has run (it is on a timer too) and found nothing: after an action the card is a new node, or the button that opened the dialog is gone. */
function focusCard() {
  setTimeout(() => {
    if (document.activeElement && document.activeElement !== document.body) return;
    document.querySelector<HTMLElement>(`[data-card-id="${PLAYER_CARD_ID}"] [data-kanban-open]`)?.focus({ preventScroll: true });
  }, 60);
}

export function PlayerVideoBoardView({ card, onChanged }: { card: PlayerVideoCardData; onChanged: () => unknown }) {
  const [open, setOpen] = useState(false), [sending, setSending] = useState(false);
  const status = playerBoardStatus(card);
  // The card left the board (it cannot in a real run, but a reload may say so): its modal has nothing to show. Likewise the form goes once footage is in.
  useEffect(() => { if (open && !status) setOpen(false); }, [open, status]);
  useEffect(() => { if (sending && card.state !== "form") setSending(false); }, [sending, card.state]);
  const columns = playerBoardColumns(card).map(column => ({ ...column, cards: column.cards.map(item => ({ ...item, onOpen: () => setOpen(true) })) }));
  const cvUrl = "cvUrl" in card ? card.cvUrl : "";
  return (
    <section className="video-player-card player-video-board" aria-labelledby="player-video-title">
      <h2 id="player-video-title" className="sr-only">Video Highlights</h2>
      {card.state === "not_ready" && <p className="muted">Your profile is being set up. You can send your footage here once it is ready.</p>}
      {card.state === "complete" && <p>Your highlight video is complete. Open the card in Done to watch it.</p>}
      {card.state === "video" && <p>Your video moves along the board as it goes through each step. Open the card to see where it stands.</p>}
      {(card.state === "form" || card.state === "video") && (cvUrl
        ? <p>Your CV goes with your footage: <OpenLink href={cvUrl} label="Open CV" /></p>
        : card.state === "form" && <p className="muted">No CV on file yet. You can still send your footage.</p>)}
      {card.state === "form" && (
        <div className="video-card__form">
          <p>Upload or link 2 or 3 photos and at least 2 minutes of video clips. An admin checks them before an editor starts.</p>
          <Button type="button" icon="upload" onClick={() => setSending(true)}>Send your footage</Button>
        </div>
      )}
      <KanbanBoard label="Your video" columns={columns} emptyText="Nothing here." pannable />
      {sending && card.state === "form" && (
        <Modal open size="lg" title="Send your footage" onClose={() => setSending(false)}>
          <SubmissionForm label={card.label} applicationVideo={card.applicationVideo} guide={card.guide} onDone={() => { setSending(false); void (async () => { await onChanged(); focusCard(); })(); }} />
        </Modal>
      )}
      {open && status && <PlayerVideoModal card={card} status={status} onChanged={onChanged} onClose={() => { setOpen(false); focusCard(); }} />}
    </section>
  );
}

/** The tab's loader: the player's own video from the session's contact, as `PlayerVideoCard` loaded it before. */
export function PlayerVideoBoard() {
  const { data, problem, load } = useBoard<PlayerVideoCardData>("/api/player/video", "Your video could not be loaded.");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <PlayerVideoBoardView card={data} onChanged={load} />;
}

/**
 * Issue #143: the wizard's Video highlights step. The same forms and requests as the board's modals, shown in the content area instead of in a modal:
 * the submit form before footage is sent, then the video's status with what its step needs (`PlayerVideoDetail`). Fetches nothing, for the markup tests.
 */
export function PlayerVideoStepView({ card, onChanged }: { card: PlayerVideoCardData; onChanged: () => unknown }) {
  // Footage is in (sent here or in another tab): a kept draft of the form has nothing left to restore.
  useEffect(() => { if (card.state === "video" || card.state === "complete") clearFootageDraft(); }, [card.state]);
  const status = playerBoardStatus(card), cvUrl = "cvUrl" in card ? card.cvUrl : "";
  // Issue #875: a send replaces the long form with the video and its next step. The page would stay down where Send was, so the step comes back into view, with the focus.
  const step = useRef<HTMLElement>(null), form = card.state === "form" || (card.state === "video" && PLAYER_EDITABLE.includes(card.video.status)), hadForm = useRef(form);
  useEffect(() => {
    if (hadForm.current && !form) { step.current?.focus({ preventScroll: true }); step.current?.scrollIntoView({ block: "start" }); }
    hadForm.current = form;
  }, [form]);
  return (
    <section ref={step} tabIndex={-1} className="video-player-card player-video-step" aria-labelledby="player-video-step-title">
      <h2 id="player-video-step-title" className="sr-only">Your video</h2>
      {card.state === "not_ready" && <p className="muted">Your profile is being set up. You can send your footage here once it is ready.</p>}
      {status && <p><StatusBadge tone={statusTone(status)}>{PLAYER_VIDEO_LABEL[status]}</StatusBadge></p>}
      {(card.state === "form" || card.state === "video") && (cvUrl
        ? <p>Your CV goes with your footage: <OpenLink href={cvUrl} label="Open CV" /></p>
        : card.state === "form" && <p className="muted">No CV on file yet. You can still send your footage.</p>)}
      {card.state === "form" && <TooFewClips markedAt={card.tooFewClipsAt} onDone={onChanged} />}
      {card.state === "form" && card.shortlist && <ShortlistCards data={card.shortlist} nextStep onSaved={() => void onChanged()} />}
      {card.state === "form" && <SubmissionForm label={card.label} applicationVideo={card.applicationVideo} guide={card.guide} partInUrl onDone={() => void onChanged()} />}
      {(card.state === "video" || card.state === "complete") && <PlayerVideoDetail key={status ?? "complete"} card={card} partInUrl onDone={() => void onChanged()} />}
    </section>
  );
}

/** The step's loader: the player's own video, as the board loads it. `onChanged` runs after a reload, so the wizard can refresh its step states. */
export function PlayerVideoStep({ onChanged }: { onChanged?: () => void }) {
  const { data, problem, load } = useBoard<PlayerVideoCardData>("/api/player/video", "Your video could not be loaded.");
  if (!data) return <BoardState problem={problem} onRetry={() => void load()} />;
  return <PlayerVideoStepView card={data} onChanged={async () => { await load(); onChanged?.(); }} />;
}

/**
 * Issue #230: "Upload extra clips" from a club feedback card, on the video step (`?step=video&extra=<feedback id>`). The same clip rows, upload route and R2 folder as the footage form;
 * the clips go to the admin's review on the player record, and the feedback's action is done (it leaves Home's "One thing today").
 */
export function ExtraClipsForm({ feedbackId, onChanged }: { feedbackId: string | null; onChanged?: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => [newRow()]), [showErrors, setShowErrors] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [sent, setSent] = useState(0);
  const { uploading, failed } = uploadState(rows), ready = listReady(rows, "clip", 1) && !uploading && !failed;
  async function send(event: FormEvent) {
    event.preventDefault();
    setShowErrors(true); setError("");
    if (!ready) { setError(failed ? UPLOAD_FAILED_NOTICE : uploading ? "Wait for the uploads to finish." : "Add at least one clip, and fill in what each clip still needs."); return; }
    setBusy(true);
    try {
      const response = await fetch(EXTRA_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ feedbackId, clips: clipBody(rows) }) });
      const body = await response.json().catch(() => ({})) as { error?: string; count?: number };
      if (!response.ok) setError(body.error ?? EXTRA_FAILED);
      else { setSent(body.count ?? filled(rows).length); onChanged?.(); }
    } catch { setError(EXTRA_FAILED); }
    finally { setBusy(false); }
  }
  if (sent) return <section className="footage-form extra-clips" aria-label="Extra clips"><Alert tone="success">{plural(sent, "clip")} sent. The team reviews them and shares them with clubs.</Alert></section>;
  return (
    <form className="footage-form extra-clips" aria-label="Extra clips" onSubmit={send} noValidate>
      <FootageList kind="clip" rows={rows} setRows={setRows} min={1} max={EXTRA_CLIPS_MAX} title="Extra clips" intro="Clubs asked to see more. Add the clips they asked for; the team reviews them first." showErrors={showErrors} disabled={busy} />
      <div><Button type="submit" loading={busy} disabled={busy}>Send extra clips</Button></div>
      {error && <Alert tone="error">{error}</Alert>}
    </form>
  );
}
const EXTRA_PATH = "/api/player/market/extra-clips", EXTRA_FAILED = "Your clips could not be sent. Try again.";
