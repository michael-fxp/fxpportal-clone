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
