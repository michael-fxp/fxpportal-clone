"use client";
import { useId, useRef, useState } from "react";
import type { ReactNode, SyntheticEvent } from "react";
import { Checkbox } from "./checkbox";
import { Alert } from "./feedback";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Watch-to-the-end gate (portal issue #228): a guide video in a native `<video>`, its rules, and a tick that opens only once the video has played to its end.
 * There is no "I watched" button: the tick is disabled until the `ended` event, and `ended` counts only when playback really reached the end (`watchedToEnd`).
 * A seek past the furthest point played is pulled back to it, and a jump never counts as watched, so seeking straight to the end does not open the tick.
 * The caller stores the tick (`onConfirm`) and passes `done` once it is stored; `busy` while it saves and `error` (shown under the tick) when it fails.
 * Children (the written steps) sit under the tick.
 */
export type GuideRule = { id: string; icon: IconName; text: ReactNode };
export type GuideVideoGateProps = {
  title: string; src: string; caption: string; rules: readonly GuideRule[]; tickLabel: string;
  /** Under the tick while it is not stored: what stays locked. */ lockedNote: string;
  /** Under the tick once it is stored. */ unlockedNote?: string;
  eyebrow?: ReactNode;
  /** The tick is stored: the tick shows ticked and the note says it is open. */ done: boolean;
  busy?: boolean; error?: string;
  onConfirm: () => void;
  /** Starts as if the video had played to its end (stories and tests only). */ defaultEnded?: boolean;
  /** Screen 06: the rules as numbered hairline rows (1, 2, 3) in place of icon tiles. */ numbered?: boolean;
  children?: ReactNode;
};

/** How much of the video was played without a jump: the furthest point reached (`reached`) and the time of the last update (`last`), in seconds. */
export type WatchProgress = { reached: number; last: number };
export const WATCH_START: WatchProgress = { reached: 0, last: 0 };
/** The largest step between two time updates that still counts as playing (at 2x speed updates come about every 0.5 s). */
export const WATCH_STEP = 1.5;
/** One time update. Time counts as watched only when it moves forward by a playing step from inside the part already watched; a jump moves `last` only. */
export function advanceWatch(progress: WatchProgress, time: number): WatchProgress {
  const delta = time - progress.last, playing = delta > 0 && delta <= WATCH_STEP && progress.last <= progress.reached + WATCH_STEP;
  return { reached: playing ? Math.max(progress.reached, time) : progress.reached, last: time };
}
/** Where a seek may go: anywhere already watched (and a playing step past it); further on is pulled back to the furthest point reached. */
export const seekTarget = (progress: WatchProgress, time: number) => (time > progress.reached + WATCH_STEP ? progress.reached : time);
/** The video played to its end: the furthest point reached is within 1 second of a known, positive length. */
export const watchedToEnd = (progress: WatchProgress, duration: number) => Number.isFinite(duration) && duration > 0 && progress.reached >= duration - 1;

export const GUIDE_TICK_WAIT = "Opens when the video ends.";
export const GUIDE_VIDEO_FAILED = "The guide video could not be played. Reload the page to try again.";

export function GuideVideoGate({ title, src, caption, rules, tickLabel, lockedNote, unlockedNote = "Unlocked", eyebrow, done, busy = false, error = "", onConfirm, defaultEnded = false, numbered = false, children }: GuideVideoGateProps) {
  const id = "guide-" + useId().replaceAll(":", ""), progress = useRef<WatchProgress>(WATCH_START);
  const [ended, setEnded] = useState(defaultEnded), [failed, setFailed] = useState(false);
  // Screen 06: how much of the guide was watched without a jump (the furthest point reached), as the brushed bar along the bottom of the video. Full once it is done.
  const [watched, setWatched] = useState(0);
  const track = (video: HTMLVideoElement) => { if (Number.isFinite(video.duration) && video.duration > 0) setWatched(Math.min(1, progress.current.reached / video.duration)); };
  const media = (event: SyntheticEvent<HTMLVideoElement>) => event.currentTarget;
  const open = done || ended;
  return (
    <section className={cx("ds-guide", done && "is-done")} aria-labelledby={id + "-title"} data-state={done ? "done" : ended ? "ended" : "locked"}>
      <div className="ds-guide__head">
        {eyebrow && <p className="ds-guide__eyebrow">{eyebrow}</p>}
        <h3 id={id + "-title"} className="ds-guide__title">{title}</h3>
      </div>
      <figure className="ds-guide__media">
        <video className="ds-guide__video" src={src} controls preload="metadata" playsInline controlsList="nodownload" aria-describedby={id + "-caption"}
          onTimeUpdate={event => { progress.current = advanceWatch(progress.current, media(event).currentTime); track(media(event)); }}
          onSeeking={event => {
            const video = media(event), target = seekTarget(progress.current, video.currentTime);
            if (target !== video.currentTime) video.currentTime = target;
            progress.current = { ...progress.current, last: target };
          }}
          onEnded={event => {
            const video = media(event);
            progress.current = advanceWatch(progress.current, video.duration);
            if (watchedToEnd(progress.current, video.duration)) setEnded(true);
            track(video);
          }}
          onError={() => setFailed(true)} onLoadedData={() => setFailed(false)} />
        <figcaption id={id + "-caption"} className="ds-guide__caption"><Icon name={open ? "check-circle" : "play"} size={16} /> {caption}</figcaption>
        <span className="ds-guide__progress" aria-hidden="true"><span className="ds-guide__progress-bar" style={{ width: `${Math.round((done || ended ? 1 : watched) * 100)}%` }} /></span>
      </figure>
      {failed && !done && <Alert tone="error">{GUIDE_VIDEO_FAILED}</Alert>}
      {numbered
        ? <ol className="ds-guide__rules ds-guide__rules--numbered">{rules.map((rule, index) => <li key={rule.id} className="ds-guide__rule"><span className="ds-guide__num" aria-hidden="true">{index + 1}</span><span>{rule.text}</span></li>)}</ol>
        : <ul className="ds-guide__rules" role="list">
          {rules.map(rule => <li key={rule.id} className="ds-guide__rule"><span className="ds-guide__rule-icon" aria-hidden="true"><Icon name={rule.icon} size={18} /></span><span>{rule.text}</span></li>)}
        </ul>}
      <div className="ds-guide__tick">
        <Checkbox label={tickLabel} description={open ? undefined : GUIDE_TICK_WAIT} checked={done || busy} disabled={done || !ended || busy}
          onChange={event => { if (event.target.checked) onConfirm(); }} />
        <p className={cx("ds-guide__status", done && "is-open")} role="status"><Icon name={done ? "check-circle" : "lock-simple"} size={16} /> {done ? unlockedNote : lockedNote}</p>
        {error && <Alert tone="error">{error}</Alert>}
      </div>
      {children}
    </section>
  );
}
