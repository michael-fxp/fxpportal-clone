import { FILMING_GUIDE_URL_MAX, filmingGuideUrl } from "./filming-guide";

/** Issue #825: what a live player checks before they request an opportunity, and the optional video above it. Pure: shared by the page, the Settings card, the API and the tests. */
export const OPPORTUNITY_GUIDE_TITLE = "Check before you request";
export const OPPORTUNITY_VIDEO_LABEL = "How to request an opportunity";
export const OPPORTUNITY_CHECKS = [
  { label: "Level", text: "At or above the minimum." },
  { label: "Position", text: "A position you play." },
  { label: "Country", text: "You can move there." },
  { label: "Passport or visa", text: "You have it or can get it." },
  { label: "Dates", text: "You are free then." },
] as const;

/** The `portal_settings` key of the video's link. Its own key and route: the video links in the payment settings can be changed by funds reviewers, this one by an admin only. */
export const OPPORTUNITY_VIDEO_SETTING = "opportunity_video_url";
export const OPPORTUNITY_VIDEO_URL_MAX = FILMING_GUIDE_URL_MAX;
export const OPPORTUNITY_VIDEO_URL_ERROR = "This link cannot play on the page. Enter the link of a video file that ends in .mp4 or .webm. It must start with https://, or be a path on the portal that starts with /. A YouTube, Vimeo or Google Drive page cannot be used.";

/** The link when the page can play it, else null: the filming guide's rule (https or a path on the portal, no video page), and the path must name an MP4 or WebM file. */
export function opportunityVideoUrl(value: string | null | undefined): string | null {
  const url = filmingGuideUrl(value);
  return url && /\.(mp4|webm)$/i.test(new URL(url, "https://portal.invalid").pathname) ? url : null;
}
