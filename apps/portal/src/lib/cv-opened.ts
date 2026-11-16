/**
 * The admin opened this CV's PDF in this browser tab (plan 0087, decision 1): client state only, kept in `sessionStorage` by contact and `updatedAt`, so a new upload locks Approve again.
 * Every read and write is in try/catch: with storage blocked, a click still unlocks for the page's life.
 */
export const cvOpenedKey = (contactId: string, updatedAt: string) => `fxp:cv-opened:${contactId}:${updatedAt}`;
export function markCvOpened(key: string) { try { sessionStorage.setItem(key, "1"); } catch { /* storage blocked */ } }
export function wasCvOpened(key: string) { try { return sessionStorage.getItem(key) === "1"; } catch { return false; } }
/** Approve's lock (plan 0087, council round 4): the PDF counts as opened only for the key it was opened under, so a new upload (new `updatedAt`) locks it again even without a remount. */
export const cvOpenedFor = (openedKey: string | null, currentKey: string) => openedKey === currentKey;
/** Props for a link that opens the PDF: a click or a middle click marks it opened. */
export const openPdfProps = (onOpen: () => void) => ({
  target: "_blank", rel: "noopener noreferrer", onClick: onOpen,
  onAuxClick: (event: { button: number }) => { if (event.button === 1) onOpen(); },
});
/**
 * Props for a link that opens the PDF in the PDF modal (plan 0104): a plain left click opens the modal; a click with a modifier key or a middle click
 * opens a new tab as the link would, and counts as `onNewTab` (decision 3; after change 1 the modal has no "Open in new tab", the link's own new tab still unlocks). Without JavaScript the link still opens the PDF in a new tab.
 */
export const pdfModalLinkProps = (onOpen: () => void, onNewTab?: () => void) => ({
  target: "_blank", rel: "noopener noreferrer", "aria-haspopup": "dialog" as const,
  onClick: (event: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; preventDefault: () => void }) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) { onNewTab?.(); return; }
    event.preventDefault(); onOpen();
  },
  onAuxClick: (event: { button: number }) => { if (event.button === 1) onNewTab?.(); },
});
