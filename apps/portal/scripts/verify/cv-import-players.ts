/**
 * Issue #488 local QA: the made-up players of `cv-import-stub.ts` and `cv-import-seed.ts`. `link` is their GHL "Approved CV Link", shaped as on staging (Google Drive files,
 * a Google Doc, a Discord attachment) with made-up file IDs; the stub answers for them. Empty means no link.
 */
export const CV_IMPORT_PLAYERS = [
  { id: "qa-ann", contactId: "qa-cv-ann", first: "QA Ann", last: "Drive", email: "qa-ann@example.test", link: "https://drive.google.com/file/d/QaAnnPublicFile01/view?usp=sharing" },
  { id: "qa-bo", contactId: "qa-cv-bo", first: "QA Bo", last: "Private", email: "qa-bo@example.test", link: "https://drive.google.com/open?id=QaBoPrivateFile01" },
  { id: "qa-cy", contactId: "qa-cv-cy", first: "QA Cy", last: "Bigfile", email: "qa-cy@example.test", link: "https://drive.google.com/uc?id=QaCyLargeFile0001&export=download" },
  { id: "qa-dee", contactId: "qa-cv-dee", first: "QA Dee", last: "Docs", email: "qa-dee@example.test", link: "https://docs.google.com/document/d/QaDeeGoogleDoc001/edit" },
  { id: "qa-ed", contactId: "qa-cv-ed", first: "QA Ed", last: "Discord", email: "qa-ed@example.test", link: "https://cdn.discordapp.com/attachments/1/2/cv.pdf" },
  { id: "qa-fi", contactId: "qa-cv-fi", first: "QA Fi", last: "Nolink", email: "qa-fi@example.test", link: "" },
] as const;
