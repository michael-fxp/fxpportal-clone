import { Item } from "@fxp/design-system";

/**
 * Jaden's welcome video (issue #179): on the unpaid Home and again as the welcome step after payment. The link is the `welcome_video_url` setting (payment settings card, https only);
 * until it is set, a placeholder takes its place. No "I watched" button: watching is not recorded.
 */
export function WelcomeVideo({ url }: { url: string | null }) {
  return url
    ? <div className="welcome-video"><iframe src={url} title="Welcome to FUTXPERFORM" allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" style={{ width: "100%", aspectRatio: "16 / 9", border: 0 }} /></div>
    : <Item tone="info" icon="play" title="Welcome video" description="Your welcome video from the FUTXPERFORM team will appear here soon." />;
}
