/** What an embedded page may do. No `allow-top-navigation`, so it cannot move the page around it. Loosen it only if a real page fails with it, and record why (plan 0075). */
export const EMBEDDED_FRAME_SANDBOX = "allow-forms allow-scripts allow-same-origin allow-popups";

/**
 * A page from another site shown inside ours (plan 0075). `src` is passed as given. No referrer is sent. The page around it cannot read the frame or see whether it loaded,
 * so always put a way to open the same address in a new tab next to it.
 */
export function EmbeddedFrame({ src, title, className }: { src: string; title: string; className?: string }) {
  return <iframe className={["ds-embedded-frame", className].filter(Boolean).join(" ")} src={src} title={title} referrerPolicy="no-referrer" sandbox={EMBEDDED_FRAME_SANDBOX} />;
}
