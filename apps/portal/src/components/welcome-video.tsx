"use client";
import { useState } from "react";
import { Alert, Button, FeatureVideo, Item, Modal, useBusyAction } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import type { HomeWelcomeVideo } from "@/lib/player-tasks";
import { useRouter } from "@/lib/router";

/**
 * Jaden's welcome video (issue #179): on every player's Home (issue #761) and again as the welcome step after payment. The link is the `welcome_video_url` setting (payment
 * settings card), turned into an embed address by `lib/video-link.ts`. No "I watched" button: watching is not recorded.
 */
export const VIDEO_TITLE = "A message from Jay";
export const WATCH_LABEL = "Watch the welcome video";
const CLOSE_FAILED = "The video could not be closed. Try again.";

const autoPlaying = (url: string) => { const next = new URL(url); next.searchParams.set("autoplay", "1"); return next.href; };

/** The player itself. Nothing plays by itself: `autoPlay` is only for the player the person asked for with "Watch the welcome video". */
export function WelcomePlayer({ url, autoPlay = false }: { url: string; autoPlay?: boolean }) {
  return <div className="welcome-video"><iframe src={autoPlay ? autoPlaying(url) : url} title="Welcome to FUTXPERFORM" allow={`${autoPlay ? "autoplay; " : ""}encrypted-media; fullscreen; picture-in-picture`} allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }} /></div>;
}

/** The welcome step's video: until the link is set, a placeholder takes its place. */
export function WelcomeVideo({ url }: { url: string | null }) {
  return url ? <WelcomePlayer url={url} /> : <Item tone="info" icon="play" title="Welcome video" description="Your welcome video from the FUTXPERFORM team will appear here soon." />;
}

/** Issue #761: the Home card. Open until the signed-in person closes it, then a small link that plays it. Without a link, nothing. */
export function WelcomeVideoCard({ video }: { video: HomeWelcomeVideo | null }) {
  return video ? <HomeWelcome video={video} /> : null;
}

function HomeWelcome({ video }: { video: HomeWelcomeVideo }) {
  const router = useRouter();
  const [justClosed, setJustClosed] = useState(false), [error, setError] = useState(""), [watching, setWatching] = useState(false);
  const closing = useBusyAction();
  const close = () => closing.run(async () => {
    setError("");
    try {
      const response = await fetch("/api/player/welcome-video/close", { method: "POST" });
      // The refresh reloads the layout too, which holds the unpaid Home: coming back to it then shows the link, not the card.
      if (response.ok) { setJustClosed(true); await router.refreshed(); }
      else setError(await failureMessage(response, CLOSE_FAILED));
    } catch { setError(CLOSE_FAILED); }
  });
  if (video.closed || justClosed) return (
    <div className="home-welcome-video">
      <Button type="button" variant="clear" size="small" icon="play-circle" onClick={() => setWatching(true)}>{WATCH_LABEL}</Button>
      {watching && <Modal open onClose={() => setWatching(false)} title={VIDEO_TITLE} footer={<Button type="button" variant="secondary" onClick={() => setWatching(false)}>Close</Button>}>
        <WelcomePlayer url={video.url} autoPlay />
      </Modal>}
    </div>
  );
  return (
    <div className="home-welcome-video">
      <FeatureVideo title={VIDEO_TITLE} meta={<Button type="button" variant="clear" size="small" busy={closing.busy} onClick={() => void close()}>Close</Button>}>
        <WelcomePlayer url={video.url} />
      </FeatureVideo>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}
