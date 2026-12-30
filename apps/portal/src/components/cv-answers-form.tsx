"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger, ActionGroup, Alert, Button, CheckChips, CountryPicker, DatePicker, Dropdown, FormField, Icon, Input, MediaThumbnail, PositionPicker, PropertyList, PropertyRow, StartChoice, TextareaField, UploadDropzone, useBusyAction } from "@fxp/design-system";
import { CV_ACCEPT, CV_PROMPT, CV_TYPE_LABEL, checkCvFile } from "@/lib/cv";
import { ABOUT_ME_COPY, ABOUT_ME_MAX, ABOUT_ME_STORED_MAX, CV_FEET, CV_LANGUAGE_LEVELS, CV_LIMITS, CV_PHOTO_PATH, CV_SECTIONS, cvHasAnswers, cvSectionOf, cvSectionsDone, hasProfilePrefill } from "@/lib/cv-answers";
import type { CvLanguageLevel } from "@/lib/cv-answers";
import type { CvAnswers } from "@/lib/cv-answers";
import type { CvNote } from "@/lib/cv-prefill";
import { CV_IMPORT_FIELDS, CV_IMPORT_LABEL, applyCvFacts, blankFacts, cvStillNeeded, intakeAnswerCurrent, intakeAttemptKey, intakeMark, offerInMark, restoreFields, snapshotFields, stillWaiting } from "@/lib/cv-import";
import type { CvFacts, CvImportField, CvImportPrevious } from "@/lib/cv-import";
import { MAX_RECEIPT_BYTES } from "@/lib/receipt";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITION_HELP, POSITION_PICKER_OPTIONS, normalizePassports, normalizePositions, passportsText, positionChoices } from "@/lib/field-lists";
import { failureMessage } from "@/lib/http";
import { MAX_IMAGE_BYTES, PHOTO_ACCEPT, PHOTO_TYPE_LABEL } from "@/lib/video-files";
import { BodyMeasureField } from "./body-measure-field";
import { useJourneyLive } from "./journey-live";

const todayIso = () => new Date().toISOString().slice(0, 10);
/** Autosave waits this long after the last keystroke. */
export const AUTOSAVE_MS = 800;
/** Issue #334: `unmapped` (GHL values not on the lists) and `intakeCv` (the pre-call CV PDF) come only with a fresh prefill of an open form. */
type Loaded = { answers: CvAnswers; revision: number; editable: boolean; unmapped?: Unmapped; intakeCv?: { fileName: string; key: string }; filled?: string[]; notes?: CvNote[] };
/** Issue #455 PR 3: also the club, languages and achievements text as GHL has it when it had to be cut or did not split cleanly (a hint until that list is edited). */
type Unmapped = { positions: string[]; passports: string[]; previousClub?: string[]; languagesSpoken?: string[]; achievements?: string[] };
/** Issue #455 PR 3: the list each prefill hint belongs to. */
const LIST_HINT = { clubs: "previousClub", languages: "languagesSpoken", achievements: "achievements" } as const;
const FROM_APPLICATION = "from application";
const NO_UNMAPPED: Unmapped = { positions: [], passports: [] };
/** Issue #334: reads the pre-call CV PDF on the player's contact; the server takes the link from the contact, never from here. */
export const INTAKE_PATH = "/api/player/cv/import-intake";
type Errors = Record<string, string>;
const ANSWERS_PATH = "/api/player/cv/answers";
/** Issue #757: the answers asked for before the CV step opened. The form's next load takes them once; null (nothing asked, or it failed) means it asks itself. */
export type EarlyCvAnswersRef = { current: Promise<Loaded | null> | null };
export const EarlyCvAnswers = createContext<EarlyCvAnswersRef>({ current: null });
export async function requestCvAnswers(): Promise<Loaded | null> {
  try {
    const response = await fetch(ANSWERS_PATH, { cache: "no-store" });
    return response.ok ? await response.json() as Loaded : null;
  } catch { return null; }
}
/** Issue #235: the start of the CV step. `choose` offers "Upload my CV" or "Start blank"; `upload` takes the PDF; `form` is the form. */
type Mode = "choose" | "upload" | "form";
/**
 * What an upload or the pre-call CV filled in, shown until the player saves, clears or edits it. Issue #334: `previous` holds the filled fields' values before (Clear puts back
 * exactly those) and `wasDirty` whether unsaved edits were waiting then. Issue #817: `alone` when only these fields wait, while the other answers autosave.
 */
type Imported = { filled: CvImportField[]; previous: CvImportPrevious; wasDirty: boolean; alone?: boolean };

/** The words of the start choice (issue #235, owner decision 8). */
export const CV_START_OPTIONS = [
  { value: "upload", title: "Upload my CV", description: "We read the facts from your PDF (date of birth, passports, club, height, weight, foot and clubs). You check them and fill the gaps.", icon: "upload" },
  { value: "blank", title: "Start blank", description: "Fill in the FUTXPERFORM CV form yourself.", icon: "edit" },
] as const;
/** The notice after an upload: what was filled, and that nothing is saved until the player saves. */
export const cvImportedNotice = (filled: readonly CvImportField[]) => filled.length
  ? `We filled ${filled.map(field => CV_IMPORT_LABEL[field].toLowerCase()).join(", ")} from your CV. Check each one, then save. Nothing is saved until you do.`
  : "We read your CV but found no date of birth, passport, club, height, weight, foot or club history to fill in. Fill in the form below.";

const named = (fields: readonly CvImportField[]) => fields.map(field => CV_IMPORT_LABEL[field].toLowerCase()).join(", ");
/** Issue #817: the notice while details an AI model read wait for the player and the other answers autosave. */
export const cvWaitingNotice = (filled: readonly CvImportField[]) => `These details from your CV are not saved yet: ${named(filled)}. Check each one, then save them. Your other answers save as you type.`;
/** Issue #817: the offer to let an AI model read the pre-call CV. Nothing is sent until the person presses the button. */
export const cvAiOfferText = (blank: readonly CvImportField[]) => `We could not find everything in the CV you sent before your call. Still blank: ${named(blank)}. An AI model can read that CV to look for them. You check what it finds before it is saved.`;
export const CV_AI_NOTHING = "We found nothing more in your CV. Fill in the rest below.";

/** Issue #334: the notice when the pre-call CV filled blank fields while the player was already editing (nothing is held: the form saves as usual). */
export const cvFilledNotice = (filled: readonly CvImportField[]) => `We filled ${filled.map(field => CV_IMPORT_LABEL[field].toLowerCase()).join(", ")} from the CV you sent before your call. Check each one.`;
/** Issue #334: the status while the pre-call CV is read. */
export const cvReadingNotice = (fileName: string) => `Reading details from ${fileName}…`;
/** Issue #334: the start choice is skipped when the prefill has more than the identity fields, the pre-call CV is there, or answers were saved before. */
export const skipStartChoice = (loaded: Pick<Loaded, "answers" | "revision" | "intakeCv">) => loaded.revision > 0 || hasProfilePrefill(loaded.answers) || Boolean(loaded.intakeCv);

/** The section each error path belongs to, so Send to team can open the sections with a problem (issue #368: kept in lib, for the journey tracker too). */
export const sectionOf = cvSectionOf;

/**
 * Create CV with us (issue #164): the player's CV form, in the generator's sections. Every change autosaves (debounced PUT with the revision); a 409 reloads the latest answers.
 * Send to team flushes any pending save first, then sends the revision it got back, so the team always gets the latest answers. Errors show under each field.
 * Fields come from `@fxp/design-system`. `onSubmitted` reloads the page's data (the CV moves to For Review and the form locks); Send to team stays off until it has (issue #898).
 */
export function CvAnswersForm({ onSubmitted, intro, startChoice = false }: { onSubmitted?: () => unknown; intro?: string; /** Issue #235: offer "Upload my CV" or "Start blank" first. */ startChoice?: boolean }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null), [problem, setProblem] = useState("");
  const [errors, setErrors] = useState<Errors>({}), [notice, setNotice] = useState(""), [status, setStatus] = useState("");
  const [open, setOpen] = useState<string[]>([...CV_SECTIONS]), [photoError, setPhotoError] = useState("");
  // Issue #898: one action per button. Some run side by side (a photo upload and Send to team), and the top bar stays until the last one ends.
  const reading = useBusyAction(), aiReading = useBusyAction(), openingUpload = useBusyAction(), keeping = useBusyAction(), uploadingPhoto = useBusyAction(), sending = useBusyAction(), retrying = useBusyAction();
  const answers = useRef<CvAnswers | null>(null), revision = useRef(0), timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined), saving = useRef<Promise<boolean> | null>(null), dirty = useRef(false);
  // Issue #235: values filled from an uploaded CV wait for the player: no autosave runs until they press Save (owner decision 7).
  const [mode, setMode] = useState<Mode>(startChoice ? "choose" : "form"), [cvFiles, setCvFiles] = useState<File[]>([]), [uploadError, setUploadError] = useState("");
  const [imported, setImported] = useState<Imported | null>(null), [refused, setRefused] = useState(""), holding = useRef(false);
  // Issue #334: GHL values not on the lists (shown in the pickers until that field is edited), the pre-call CV import's status, and its notice when it filled fields mid-edit.
  const [unmapped, setUnmapped] = useState<Unmapped>(NO_UNMAPPED), [intakeStatus, setIntakeStatus] = useState(""), [filledNote, setFilledNote] = useState("");
  // Issue #817: what was there before the details an AI model read, by field. These fields wait for the player: every save leaves them out until the player confirms them (AC11).
  const waiting = useRef<CvImportPrevious>({}), isWaiting = () => Object.keys(waiting.current).length > 0;
  // Issue #817: the blank facts a model could look for in the pre-call CV if the player asks, and what came of it.
  const [aiOffer, setAiOffer] = useState<readonly CvImportField[]>([]), [aiNote, setAiNote] = useState("");
  // Issue #455 PR 3: the answer paths filled from GHL, labelled "from application" until that field is edited (or its list changes).
  const [prefilled, setPrefilled] = useState<ReadonlySet<string>>(() => new Set());
  // Each load has a number: an import answer for an older load (a 409 reload) is stale. `modeNow`, `sendingNow` and `mounted` are read by that late answer.
  const loadGen = useRef(0), initialized = useRef(false), attempted = useRef(false), importAbort = useRef<AbortController | null>(null);
  const modeNow = useRef<Mode>(startChoice ? "choose" : "form"), sendingNow = useRef(false), mounted = useRef(false);
  const early = useContext(EarlyCvAnswers);
  const goTo = (next: Mode) => { modeNow.current = next; if (next === "upload") importAbort.current?.abort(); setMode(next); };

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    importAbort.current?.abort();
    setProblem("");
    try {
      let data = await early.current;
      if (gen !== loadGen.current) return;
      if (!data) {
        const response = await fetch(ANSWERS_PATH, { cache: "no-store" });
        if (gen !== loadGen.current) return;
        if (!response.ok) { setProblem(await failureMessage(response, "Your answers could not be loaded.")); return; }
        data = await response.json() as Loaded;
        if (gen !== loadGen.current) return;
      }
      // Used once: a later load (a 409) asks the server again.
      early.current = null;
      answers.current = data.answers; revision.current = data.revision; dirty.current = false; holding.current = false; waiting.current = {};
      setAiOffer([]); setAiNote("");
      setLoaded(data); setImported(null); setUnmapped(data.unmapped ?? NO_UNMAPPED); setFilledNote(""); setIntakeStatus(""); setPrefilled(new Set(data.filled ?? []));
      // Only the first load decides the start screen and reads the pre-call CV; a later reload (a 409) never moves the player.
      if (!initialized.current) {
        initialized.current = true;
        if (modeNow.current === "choose" && data.editable && skipStartChoice(data)) { modeNow.current = "form"; setMode("form"); }
        void importIntake(data, gen);
      }
    } catch { if (gen === loadGen.current) setProblem("Unable to connect. Please try again."); }
    // `importIntake` reads only refs and state setters, so the first render's copy is current.
  }, [early]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; clearTimeout(timer.current); importAbort.current?.abort(); }; }, []);
  // Issue #368: the required sections ready to send go to the journey tracker's CV sub-step ("3 of 5 sections"), while the form can be sent.
  const sections = useMemo(() => (loaded?.editable ? cvSectionsDone(loaded.answers) : undefined), [loaded]);
  useJourneyLive("cvSections", sections);

  /** Writes the current answers once (issue #817: without the details that still wait for the player); a save already running is waited for first, so saves never overlap and each sends the revision the last one returned. */
  const save = useCallback(async (): Promise<boolean> => {
    if (saving.current) await saving.current;
    if (!dirty.current || !answers.current) return true;
    const run = (async () => {
      dirty.current = false; setStatus("Saving…");
      try {
        const response = await fetch(ANSWERS_PATH, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ answers: restoreFields(answers.current!, waiting.current), revision: revision.current }) });
        if (response.status === 409) { setStatus(""); setNotice(await failureMessage(response, "Your answers changed elsewhere.")); await load(); return false; }
        if (!response.ok) {
          dirty.current = true; setStatus("Not saved");
          const body = await response.clone().json().catch(() => ({})) as { errors?: Errors };
          if (body.errors) setErrors(body.errors);
          setNotice(await failureMessage(response, "Your answers could not be saved."));
          return false;
        }
        revision.current = (await response.json() as { revision: number }).revision;
        setStatus(isWaiting() ? "Saved, except the details from your CV" : "Saved"); setNotice("");
        return true;
      } catch { dirty.current = true; setStatus("Not saved"); setNotice("Unable to connect. Your answers will save when you are back online."); return false; }
    })();
    saving.current = run;
    try { return await run; } finally { if (saving.current === run) saving.current = null; }
  }, [load]);

  /** Issue #817: the banner for the details that still wait alone, or none. */
  function showWaiting() {
    const previous = waiting.current, filled = CV_IMPORT_FIELDS.filter(field => previous[field] !== undefined);
    setImported(filled.length ? { filled, previous, wasDirty: false, alone: true } : null);
  }

  /** Changes the answers and schedules the autosave. The changed field's error clears, and (issue #334) its unrecognised GHL values. */
  function change(next: (current: CvAnswers) => CvAnswers, path?: string) {
    if (!answers.current) return;
    const before = answers.current, waited = holding.current || isWaiting();
    answers.current = next(before); dirty.current = true;
    waiting.current = stillWaiting(waiting.current, before, answers.current);
    setLoaded(current => current && { ...current, answers: answers.current! });
    if (path) setErrors(current => { if (!(path in current)) return current; const rest = { ...current }; delete rest[path]; return rest; });
    if (path === "position") setUnmapped(current => (current.positions.length ? { ...current, positions: [] } : current));
    if (path === "personal.passport") setUnmapped(current => (current.passports.length ? { ...current, passports: [] } : current));
    // Issue #455 PR 3: an edit drops the field's "from application" label; any change to a list drops that list's prefill hint.
    if (path) {
      setPrefilled(current => (current.has(path) ? new Set([...current].filter(item => item !== path)) : current));
      const hint = LIST_HINT[path.split(".")[0] as keyof typeof LIST_HINT];
      if (hint) setUnmapped(current => (current[hint]?.length ? { ...current, [hint]: [] } : current));
    }
    clearTimeout(timer.current);
    // Issue #334: an edit (or a photo) while filled details wait releases the hold: the banner closes and autosave saves everything, the filled details too.
    // Issue #817: but not what an AI model read: those fields keep waiting, and the banner stays for them alone.
    holding.current = false;
    if (waited) showWaiting();
    timer.current = setTimeout(() => void save(), AUTOSAVE_MS);
  }

  /**
   * Fills the blank fields from facts and holds autosave until the player saves, clears or edits (owner decision 7). `previous` lets Clear put back exactly what was there.
   * Issue #817: the fields in `fromAi` wait on past an edit, until the player confirms them.
   */
  function holdImport(merged: { answers: CvAnswers; filled: CvImportField[] }, fromAi: readonly CvImportField[] = []) {
    if (!answers.current) return;
    const previous = snapshotFields(answers.current, merged.filled), wasDirty = dirty.current;
    clearTimeout(timer.current);
    waiting.current = snapshotFields(answers.current, merged.filled.filter(field => fromAi.includes(field)));
    answers.current = merged.answers; dirty.current = true; holding.current = true;
    setLoaded(current => current && { ...current, answers: merged.answers });
    setStatus("Not saved yet");
    setImported({ filled: merged.filled, previous, wasDirty });
  }

  /**
   * Issue #334: reads the pre-call CV PDF once per browser session per player and file (the mark is written once the answer is in, so a development double mount never
   * spends it). A stale answer (a reload, the upload screen, Send to team, an unmount) is ignored. Nothing found or a failure only clears the status. When the player is
   * already editing, only blank fields fill, nothing is held and a notice names them.
   */
  async function importIntake(data: Loaded, gen: number) {
    const file = data.intakeCv;
    if (!file || !data.editable || data.revision !== 0 || attempted.current) return;
    const mark = intakeAttemptKey(file.key);
    try { const seen = window.sessionStorage.getItem(mark); if (seen) { setAiOffer(offerInMark(seen)); return; } } catch { /* storage blocked: read once per page */ }
    attempted.current = true;
    const controller = new AbortController();
    importAbort.current = controller;
    setIntakeStatus(cvReadingNotice(file.fileName));
    const current = () => intakeAnswerCurrent({ gen, currentGen: loadGen.current, mode: modeNow.current, sending: sendingNow.current, mounted: mounted.current, aborted: controller.signal.aborted });
    let settled = false, offer: CvImportField[] = [];
    try {
      const response = await fetch(INTAKE_PATH, { method: "POST", signal: controller.signal });
      const body = response.ok ? await response.json().catch(() => ({})) as { facts?: CvFacts; aiOffer?: CvImportField[] } : {};
      settled = true; offer = body.aiOffer ?? [];
      if (current()) setAiOffer(offer);
      if (!current() || !body.facts || !answers.current) return;
      const merged = applyCvFacts(answers.current, body.facts);
      if (!merged.filled.length) return;
      if (dirty.current || Boolean(saving.current) || revision.current > 0 || holding.current) {
        answers.current = merged.answers; dirty.current = true;
        setLoaded(existing => existing && { ...existing, answers: merged.answers });
        setFilledNote(cvFilledNotice(merged.filled));
        if (!holding.current) { clearTimeout(timer.current); timer.current = setTimeout(() => void save(), AUTOSAVE_MS); }
        return;
      }
      holdImport(merged);
    } catch { /* aborted or offline: nothing to tell */ }
    finally {
      if (settled && !controller.signal.aborted) { try { window.sessionStorage.setItem(mark, intakeMark(offer)); } catch { /* storage blocked */ } }
      if (importAbort.current === controller) importAbort.current = null;
      if (mounted.current && gen === loadGen.current) setIntakeStatus("");
    }
  }

  /**
   * Issue #817: the player asked for the pre-call CV to be read with AI. What comes back fills only fields that are blank when it arrives, and waits for the player whatever else happens
   * meanwhile: an edit made while it was reading (or after) is autosaved without it.
   */
  const readIntakeWithAi = () => aiReading.run(async () => {
    const gen = loadGen.current, controller = new AbortController(), key = loaded?.intakeCv?.key;
    importAbort.current?.abort(); importAbort.current = controller;
    setAiNote("");
    const current = () => intakeAnswerCurrent({ gen, currentGen: loadGen.current, mode: modeNow.current, sending: sendingNow.current, mounted: mounted.current, aborted: controller.signal.aborted });
    try {
      const response = await fetch(INTAKE_PATH, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ai: true }), signal: controller.signal });
      const failure = response.ok ? "" : await failureMessage(response, "Your CV could not be read. Please try again.");
      const { facts = {} } = response.ok ? await response.json() as { facts?: CvFacts } : {};
      if (!current() || !answers.current) return;
      if (failure) { setAiNote(failure); return; }
      setAiOffer([]);
      if (key) { try { window.sessionStorage.setItem(intakeAttemptKey(key), intakeMark([])); } catch { /* storage blocked */ } }
      const merged = applyCvFacts(answers.current, facts);
      if (!merged.filled.length) { setAiNote(CV_AI_NOTHING); return; }
      const previous = snapshotFields(answers.current, merged.filled), alone = !holding.current;
      waiting.current = { ...waiting.current, ...previous };
      answers.current = merged.answers;
      setLoaded(existing => existing && { ...existing, answers: merged.answers });
      setImported(now => ({ filled: CV_IMPORT_FIELDS.filter(field => merged.filled.includes(field) || now?.filled.includes(field)), previous: { ...now?.previous, ...previous }, wasDirty: now?.wasDirty ?? false, alone }));
    } catch { if (current()) setAiNote("Unable to connect. Please try again."); }
    finally { if (importAbort.current === controller) importAbort.current = null; }
  });

  /** Issue #235: sends the PDF; the facts found fill only the blank fields, unsaved. A scan is refused with a message and the player goes on with the form (owner decision 3). */
  const readCv = () => reading.run(async () => {
    const file = cvFiles[0];
    if (!file) { setUploadError(uploadError || "Choose your CV as a PDF file."); return; }
    const checked = await checkCvFile(file);
    if (!checked.ok) { setUploadError(checked.message); return; }
    setUploadError("");
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch("/api/player/cv/upload", { method: "POST", body: form });
      if (response.status === 422) { setRefused(await failureMessage(response, "We could not read this PDF. Fill in the form below instead.")); goTo("form"); return; }
      if (!response.ok) { setUploadError(await failureMessage(response, "Your CV could not be read.")); return; }
      const { facts, fromAi } = await response.json() as { facts: CvFacts; fromAi?: CvImportField[] };
      if (!answers.current) return;
      // Issue #334: details still held from an earlier import are put back first, so this PDF replaces them rather than being blocked by them.
      if ((holding.current || isWaiting()) && imported) {
        answers.current = restoreFields(answers.current, imported.previous);
        if (holding.current) dirty.current = imported.wasDirty;
        holding.current = false; waiting.current = {};
        setLoaded(current => current && { ...current, answers: answers.current! });
      }
      const merged = applyCvFacts(answers.current, facts);
      if (merged.filled.length) holdImport(merged, fromAi);
      else {
        setImported({ filled: [], previous: {}, wasDirty: dirty.current });
        if (dirty.current) { clearTimeout(timer.current); timer.current = setTimeout(() => void save(), AUTOSAVE_MS); }
      }
      setRefused(""); goTo("form");
    } catch { setUploadError("Unable to connect. Please try again."); }
  });

  /** The player keeps the filled values: they are saved now, and autosave runs again. */
  const keepImported = () => keeping.run(async () => {
    clearTimeout(timer.current);
    holding.current = false; waiting.current = {}; dirty.current = true;
    // An AI read may have answered while this saved: its details still wait.
    if (await save()) showWaiting();
  });

  /**
   * Issue #334: "Clear the filled details" puts back exactly the values from before the import, only in the filled fields, without a reload (no load, no new import).
   * Edits that were waiting to save before the import are saved as usual.
   */
  function clearImported() {
    if (!imported || !answers.current) return;
    clearTimeout(timer.current);
    answers.current = restoreFields(answers.current, imported.previous);
    // Issue #817: details that waited alone leave the other answers as they were: saved, or still to save.
    const unsaved = holding.current ? imported.wasDirty : dirty.current;
    holding.current = false; waiting.current = {}; dirty.current = unsaved;
    setLoaded(current => current && { ...current, answers: answers.current! });
    setImported(null);
    if (unsaved) { setStatus(""); timer.current = setTimeout(() => void save(), AUTOSAVE_MS); }
    else setStatus(revision.current > 0 ? "Saved" : "");
  }

  /** Issue #334: "Upload a CV PDF" from the form. Unsaved edits are saved first (held details stay held, so the next PDF can replace them). */
  const openUpload = () => openingUpload.run(async () => {
    clearTimeout(timer.current);
    if (dirty.current && !holding.current) await save();
    setUploadError(""); setCvFiles([]); goTo("upload");
  });
  const set = <K extends keyof CvAnswers>(key: K, value: CvAnswers[K]) => change(current => ({ ...current, [key]: value }), key);
  const setPersonal = (key: keyof CvAnswers["personal"], value: string) => change(current => ({ ...current, personal: { ...current.personal, [key]: value } }), `personal.${key}`);
  const setContact = (key: keyof CvAnswers["contact"], value: string) => change(current => ({ ...current, contact: { ...current.contact, [key]: value } }), `contact.${key}`);
  const setStats = (key: keyof NonNullable<CvAnswers["stats"]>, value: string) => change(current => ({ ...current, stats: { season: "", appearances: "", goals: "", assists: "", ...current.stats, [key]: value } }), `stats.${key}`);
  function setRow<L extends "clubs" | "languages" | "references">(list: L, index: number, key: string, value: unknown) {
    change(current => ({ ...current, [list]: (current[list] as object[]).map((row, at) => (at === index ? { ...row, [key]: value } : row)) }), `${list}.${index}.${key}`);
    setErrors(current => { if (!(list in current)) return current; const rest = { ...current }; delete rest[list]; return rest; });
  }

  const uploadPhoto = (files: File[]) => uploadingPhoto.run(async () => {
    const file = files[0];
    if (!file) return;
    setPhotoError("");
    try {
      const response = await fetch("/api/player/cv/photo", { method: "POST", headers: { "content-type": file.type }, body: file });
      if (!response.ok) { setPhotoError(await failureMessage(response, "Your photo could not be uploaded.")); return; }
      set("photoFileId", (await response.json() as { id: string }).id);
    } catch { setPhotoError("Unable to connect. Please try again."); }
  });

  const send = () => sending.run(async () => {
    setNotice("");
    // Issue #334: Send to team makes a pre-call import still running stale.
    sendingNow.current = true; importAbort.current?.abort(); setIntakeStatus("");
    try {
      clearTimeout(timer.current);
      // The player sends the form as it shows, the details from the CV too.
      if (isWaiting()) dirty.current = true;
      holding.current = false; waiting.current = {};
      // Issue #334: an unedited prefilled form has no saved revision yet: it is saved first, so Send never fails with "Save your answers first."
      if (revision.current === 0) dirty.current = true;
      if (!(await save())) return;
      setImported(null);
      const response = await fetch("/api/player/cv/answers/submit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ revision: revision.current }) });
      if (response.ok) { setErrors({}); setUnmapped(NO_UNMAPPED); setFilledNote(""); await onSubmitted?.(); return; }
      const body = await response.clone().json().catch(() => ({})) as { errors?: Errors };
      if (body.errors) { setErrors(body.errors); setOpen(current => [...new Set([...current, ...Object.keys(body.errors!).map(sectionOf)])]); }
      if (response.status === 409) await load();
      setNotice(await failureMessage(response, "Your answers could not be sent."));
    } catch { setNotice("Unable to connect. Please try again."); }
    finally { sendingNow.current = false; }
  });

  if (!loaded) return problem ? <Alert tone="error" title="Your CV form could not be loaded">{problem} <Button type="button" variant="secondary" size="small" onClick={() => void retrying.run(load)}>Try again</Button></Alert> : <p className="muted" role="status">Loading your CV form…</p>;
  const value = loaded.answers, locked = !loaded.editable || sending.busy, err = (path: string) => errors[path];
  const text = (label: string, path: string, current: string, onChange: (next: string) => void, options: { required?: boolean; max: number; type?: string; help?: string; placeholder?: string; autoComplete?: string }) => (
    <FormField label={label} required={options.required} markOptional={!options.required} error={err(path)} help={options.help} source={prefilled.has(path) ? FROM_APPLICATION : undefined}>
      <Input name={path} type={options.type ?? "text"} value={current} maxLength={options.max} disabled={locked} placeholder={options.placeholder} autoComplete={options.autoComplete ?? "off"} onChange={event => onChange(event.target.value)} />
    </FormField>
  );
  const listError = (list: string) => err(list) && <p className="field-error" role="alert">{err(list)}</p>;
  const remove = (list: "clubs" | "languages" | "references" | "achievements", index: number, label: string) => (
    <Button type="button" variant="secondary" size="small" icon="trash" disabled={locked} onClick={() => {
      // Issue #455 PR 3: rows move up, so the list's labels go.
      setPrefilled(current => new Set([...current].filter(item => !item.startsWith(`${list}.`))));
      change(current => ({ ...current, [list]: (current[list] as unknown[]).filter((_, at) => at !== index) }), list);
    }}>{label}</Button>
  );
  /** Issue #455 PR 3: the application's text when it had to be cut or did not split cleanly. Shown until the list is changed; never saved. */
  const prefillHint = (list: keyof typeof LIST_HINT, what: string) => {
    const raw = unmapped[LIST_HINT[list]] ?? [];
    return raw.length > 0 && <Alert tone="warning" title={`Check your ${what}`}>Your application said: {raw.join(" ")}. We shortened it to fit the form.</Alert>;
  };
  const section = (title: typeof CV_SECTIONS[number], children: React.ReactNode, meta?: string) => (
    <AccordionItem value={title}>
      <AccordionTrigger meta={meta}>{title}</AccordionTrigger>
      <AccordionContent lines={1000}><div className="cv-form__section">{children}</div></AccordionContent>
    </AccordionItem>
  );

  if (loaded.editable && mode === "choose") return (
    <div className="cv-form">
      {intro && <p className="cv-card__text">{intro}</p>}
      <StartChoice label="How do you want to start your CV?" options={CV_START_OPTIONS} onChoose={choice => goTo(choice === "upload" ? "upload" : "form")} />
    </div>
  );
  if (loaded.editable && mode === "upload") return (
    <div className="cv-form">
      <p className="cv-card__text">Upload your current CV as a PDF. We read the facts from it to fill in the form, and you fill the gaps. Your CV is still made on the FUTXPERFORM template, and the file you upload is seen only by the FUTXPERFORM team.</p>
      <UploadDropzone id="cv-import" label="Your current CV" accept={CV_ACCEPT} typeLabel={CV_TYPE_LABEL} maxFiles={1} maxBytes={MAX_RECEIPT_BYTES} prompt={CV_PROMPT} help="One PDF file, up to 10 MB. A scan or a photo cannot be read." value={cvFiles} onChange={next => { setUploadError(""); setCvFiles(next); }} onReject={setUploadError} singleFileName disabled={reading.busy} />
      <ActionGroup label="Upload my CV">
        <Button type="button" icon="upload" loading={reading.busy} onClick={() => void readCv()}>Read my CV</Button>
        {/* Issue #334: with answers already in (prefilled or typed), the way back keeps them. */}
        <Button type="button" variant="secondary" disabled={reading.busy} onClick={() => { setUploadError(""); goTo("form"); }}>{cvHasAnswers(loaded.answers) ? "Back to form" : "Start blank instead"}</Button>
      </ActionGroup>
      {reading.busy && <p className="muted" role="status">Reading your CV…</p>}
      {uploadError && <Alert tone="error">{uploadError}</Alert>}
    </div>
  );
  const offered = blankFacts(value, aiOffer);
  const stillNeeded = imported ? cvStillNeeded(value) : [];
  const positions = normalizePositions(value.position), passports = normalizePassports(value.personal.passport), choices = positionChoices(positions.codes);
  return (
    <div className="cv-form">
      {intro && <p className="cv-card__text">{intro}</p>}
      {/* Issue #334: the start choice can be skipped (a prefilled form), so the form itself offers the PDF upload. */}
      {loaded.editable && (
        <div className="cv-card__actions">
          <Button type="button" variant="secondary" size="small" icon="upload" loading={openingUpload.busy} disabled={locked} onClick={() => void openUpload()}>Upload a CV PDF</Button>
        </div>
      )}
      {intakeStatus && <p className="muted" role="status">{intakeStatus}</p>}
      {filledNote && <Alert tone="info">{filledNote}</Alert>}
      {/* Issue #817: the pre-call CV goes to an AI model only when the player presses this. */}
      {loaded.editable && (aiReading.busy || offered.length > 0) && (
        <div className="cv-form__ai">
          <p className="cv-card__text">{aiReading.busy ? "Reading your CV…" : cvAiOfferText(offered)}</p>
          <div className="cv-card__actions"><Button type="button" variant="secondary" size="small" icon="sparkle" loading={aiReading.busy} disabled={locked} onClick={() => void readIntakeWithAi()}>Read my CV with AI</Button></div>
        </div>
      )}
      {aiNote && <Alert tone="info">{aiNote}</Alert>}
      {refused && <Alert tone="warning" title="We could not use your CV">{refused}</Alert>}
      {imported && (
        <Alert tone="info" title="Check the details from your CV">
          <p>{imported.alone ? cvWaitingNotice(imported.filled) : cvImportedNotice(imported.filled)}</p>
          <CheckChips label="Found in your CV" items={imported.filled.map(field => CV_IMPORT_LABEL[field])} />
          {stillNeeded.length > 0 && <p>Still needed: {stillNeeded.join(", ")}.</p>}
          {imported.filled.length > 0 && (
            <ActionGroup label="Details from your CV">
              <Button type="button" size="small" variant="secondary" icon="check" loading={keeping.busy} disabled={locked} onClick={() => void keepImported()}>Save these answers</Button>
              <Button type="button" size="small" variant="secondary" disabled={locked} onClick={clearImported}>Clear the filled details</Button>
            </ActionGroup>
          )}
        </Alert>
      )}
      {!loaded.editable && <Alert tone="info">Your answers are with the team. You can change them again if they ask for a change.</Alert>}
      <Accordion type="multiple" value={open} onValueChange={setOpen}>
        {section("Player identity", <>
          <div className="wizard-grid">
            {text("Full name", "name", value.name, next => set("name", next), { required: true, max: 120, autoComplete: "name" })}
            {/* Issue #277: positions from the list (codes); an older typed answer that does not map is shown as unrecognised until a pick replaces it. Issue #360: the one rule set,
                blocked options greyed out with the reason, and a saved set that breaks a rule shows why until it is fixed. */}
            <PositionPicker id="cv-position" label="Position" required options={POSITION_PICKER_OPTIONS} max={MAX_POSITIONS} value={positions.codes} unrecognised={[...new Set([...positions.unknown, ...unmapped.positions])]}
              disabledReasons={choices.reasons} chipTags={choices.roles} selectionCount={choices.slots}
              warning={err("position") ? "" : choices.problem} warningTitle="Fix your positions" help={POSITION_HELP} error={err("position")} disabled={locked}
              onChange={codes => set("position", codes.join(", "))} />
          </div>
          {/* One label: the drop zone labels its own file input, so no FormField wrapper (it added a second "Photo" label). */}
          <UploadDropzone id="cv-photo" label="Photo *" accept={PHOTO_ACCEPT} typeLabel={PHOTO_TYPE_LABEL} maxFiles={1} maxBytes={MAX_IMAGE_BYTES} value={[]} onChange={next => { setPhotoError(""); void uploadPhoto(next); }} onReject={setPhotoError} error={err("photoFileId") || photoError} help="A clear photo of you, face visible. JPG, PNG or WebP, up to 10 MB. The team crops it for the CV." disabled={locked || uploadingPhoto.busy} />
          {uploadingPhoto.busy && <p className="muted" role="status">Uploading your photo…</p>}
          {value.photoFileId && (
            <div className="cv-form__photo">
              <MediaThumbnail kind="photo" url={CV_PHOTO_PATH + value.photoFileId} label="Your CV photo" />
              {loaded.editable && <Button type="button" variant="secondary" size="small" icon="trash" disabled={locked} onClick={() => set("photoFileId", null)}>Remove photo</Button>}
            </div>
          )}
        </>)}
        {section("Personal details", <div className="wizard-grid">
          {/* Issue #365: DD/MM/YYYY in every locale, with month and year menus; the value stays YYYY-MM-DD. */}
          <FormField label="Date of birth" required error={err("personal.dob")}>
            <DatePicker name="personal.dob" value={value.personal.dob} max={todayIso()} yearMenus disabled={locked} placeholder="Pick your date of birth" onChange={next => setPersonal("dob", next)} />
          </FormField>
          {text("Place of birth", "personal.pob", value.personal.pob, next => setPersonal("pob", next), { required: true, max: 120 })}
          <CountryPicker id="cv-passport" label="Passports" required options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={passports.codes} unrecognised={[...new Set([...passports.unknown, ...unmapped.passports])]}
            help="Each country you hold a passport of." error={err("personal.passport")} disabled={locked} onChange={codes => setPersonal("passport", passportsText(codes))} />
          {text("Current club", "personal.currentClub", value.personal.currentClub, next => setPersonal("currentClub", next), { max: 120, help: "Leave blank if you are a free agent." })}
          {/* Issue #622: a number in cm or ft / in (kg or lbs); stored as "<cm> cm" and "<kg> kg". Both are required to send. */}
          <BodyMeasureField measure="height" name="personal.height" value={value.personal.height} error={err("personal.height")} disabled={locked} source={prefilled.has("personal.height") ? FROM_APPLICATION : undefined} onChange={next => setPersonal("height", next)} />
          <BodyMeasureField measure="weight" name="personal.weight" value={value.personal.weight} error={err("personal.weight")} disabled={locked} source={prefilled.has("personal.weight") ? FROM_APPLICATION : undefined} onChange={next => setPersonal("weight", next)} />
          <FormField label="Preferred foot" required error={err("personal.foot")}>
            <Dropdown name="personal.foot" options={CV_FEET.map(foot => ({ value: foot, label: foot }))} value={value.personal.foot} disabled={locked} placeholder="Choose a foot" menuClassName="ds-player-menu" onChange={next => setPersonal("foot", next)} />
          </FormField>
          {text("Phone", "contact.phone", value.contact.phone, next => setContact("phone", next), { required: true, max: 40, type: "tel", autoComplete: "tel", help: "Internal FUTXPERFORM record only — never shown on your CV." })}
          {text("Email", "contact.email", value.contact.email, next => setContact("email", next), { required: true, max: 254, type: "email", autoComplete: "email", help: "Internal FUTXPERFORM record only — clubs contact players@futxperform.com." })}
        </div>)}
        {section("Stats", <div className="wizard-grid">
          {text("Season", "stats.season", value.stats?.season ?? "", next => setStats("season", next), { max: 40, placeholder: "For example 2025/26" })}
          {text("Appearances", "stats.appearances", value.stats?.appearances ?? "", next => setStats("appearances", next), { max: 20, placeholder: "For example 24" })}
          {text("Goals", "stats.goals", value.stats?.goals ?? "", next => setStats("goals", next), { max: 20, placeholder: "For example 11" })}
          {text("Assists", "stats.assists", value.stats?.assists ?? "", next => setStats("assists", next), { max: 20, placeholder: "For example 7" })}
        </div>, "Optional")}
        {section("Club history", <>
          <p className="muted">Newest club first. Add up to {CV_LIMITS.clubs}.</p>
          {listError("clubs")}
          {prefillHint("clubs", "club")}
          {value.clubs.map((club, index) => (
            <fieldset key={index} className="cv-form__row">
              <legend className="sr-only">Club {index + 1}</legend>
              <div className="wizard-grid">
                {text("Club", `clubs.${index}.name`, club.name, next => setRow("clubs", index, "name", next), { required: true, max: 120 })}
                {text("Country or division", `clubs.${index}.country`, club.country, next => setRow("clubs", index, "country", next), { required: true, max: 100 })}
                {text("Years", `clubs.${index}.years`, club.years, next => setRow("clubs", index, "years", next), { required: true, max: 30, placeholder: "2022 to 2024" })}
              </div>
              {value.clubs.length > 1 && remove("clubs", index, "Remove club")}
            </fieldset>
          ))}
          {value.clubs.length < CV_LIMITS.clubs && <Button type="button" variant="secondary" size="small" icon="plus" disabled={locked} onClick={() => change(current => ({ ...current, clubs: [...current.clubs, { name: "", country: "", years: "" }] }), "clubs")}>Add a club</Button>}
        </>, `${value.clubs.length} of ${CV_LIMITS.clubs}`)}
        {section("Languages", <>
          <p className="muted">Basic, Conversational, Fluent or Native. Add up to {CV_LIMITS.languages}.</p>
          {listError("languages")}
          {prefillHint("languages", "languages")}
          {value.languages.map((language, index) => (
            <fieldset key={index} className="cv-form__row">
              <legend className="sr-only">Language {index + 1}</legend>
              <div className="wizard-grid">
                {text("Language", `languages.${index}.name`, language.name, next => setRow("languages", index, "name", next), { required: true, max: 24 })}
                <FormField label="Level" required error={err(`languages.${index}.level`)}>
                  <Dropdown name={`languages.${index}.level`} options={CV_LANGUAGE_LEVELS.map(level => ({ value: level, label: level }))} value={language.level ?? ""} disabled={locked} placeholder="Choose a level" menuClassName="ds-player-menu" onChange={next => setRow("languages", index, "level", (next || null) as CvLanguageLevel | null)} />
                </FormField>
              </div>
              {value.languages.length > 1 && remove("languages", index, "Remove language")}
            </fieldset>
          ))}
          {value.languages.length < CV_LIMITS.languages && <Button type="button" variant="secondary" size="small" icon="plus" disabled={locked} onClick={() => change(current => ({ ...current, languages: [...current.languages, { name: "", level: null }] }), "languages")}>Add a language</Button>}
        </>, `${value.languages.length} of ${CV_LIMITS.languages}`)}
        {section("Achievements", <>
          {text("Heading", "achievementTitle", value.achievementTitle, next => set("achievementTitle", next), { max: 120, placeholder: "For example Honours" })}
          {prefillHint("achievements", "achievements")}
          {value.achievements.map((item, index) => (
            <div key={index} className="cv-form__row">
              {text(`Achievement ${index + 1}`, `achievements.${index}`, item, next => change(current => ({ ...current, achievements: current.achievements.map((old, at) => (at === index ? next : old)) }), `achievements.${index}`), { max: 200 })}
              {remove("achievements", index, "Remove achievement")}
            </div>
          ))}
          {value.achievements.length < CV_LIMITS.achievements && <Button type="button" variant="secondary" size="small" icon="plus" disabled={locked} onClick={() => change(current => ({ ...current, achievements: [...current.achievements, ""] }))}>Add an achievement</Button>}
        </>, "Optional")}
        {section("References", <>
          {value.references.map((reference, index) => (
            <fieldset key={index} className="cv-form__row">
              <legend className="sr-only">Reference {index + 1}</legend>
              <div className="wizard-grid">
                {text("Name", `references.${index}.name`, reference.name, next => setRow("references", index, "name", next), { max: 120 })}
                {text("Role", `references.${index}.role`, reference.role, next => setRow("references", index, "role", next), { max: 120, placeholder: "For example Head coach" })}
                {text("Phone", `references.${index}.phone`, reference.phone, next => setRow("references", index, "phone", next), { max: 40, type: "tel" })}
                {text("Email", `references.${index}.email`, reference.email, next => setRow("references", index, "email", next), { max: 254, type: "email" })}
              </div>
              {remove("references", index, "Remove reference")}
            </fieldset>
          ))}
          {value.references.length < CV_LIMITS.references && <Button type="button" variant="secondary" size="small" icon="plus" disabled={locked} onClick={() => change(current => ({ ...current, references: [...current.references, { name: "", role: "", phone: "", email: "" }] }))}>Add a reference</Button>}
        </>, "Optional")}
        {section("About me", (
          // Issue #365 (R2 §6.3): required, 200 to 400 characters, with a live count. An older, longer answer loads as it is; Send to team asks for it shorter.
          <>
            <p className="cv-card__text">{ABOUT_ME_COPY.prompt}</p>
            <FormField label="About me" required error={err("aboutMe")} help={`${ABOUT_ME_COPY.hint} 200 to ${ABOUT_ME_MAX} characters. The team writes your CV profile from this.`}>
              <TextareaField name="aboutMe" value={value.aboutMe} softMax={ABOUT_ME_MAX} maxLength={ABOUT_ME_STORED_MAX} rows={5} disabled={locked} placeholder={ABOUT_ME_COPY.placeholder} onChange={event => set("aboutMe", event.target.value)} />
            </FormField>
            {/* Issue #455 PR 3 (decision 10): About me stays blank; the application's answers show here to help, read only. They are not part of the answers, so never saved. */}
            {loaded.notes && loaded.notes.length > 0 && (
              <Alert tone="info" title="Your application said…">
                <PropertyList aria-label="Your application answers">
                  {loaded.notes.map(note => <PropertyRow key={note.label} label={note.label} tone="note">{note.text}</PropertyRow>)}
                </PropertyList>
              </Alert>
            )}
          </>
        ))}
      </Accordion>
      {loaded.editable && (
        <div className="cv-card__actions">
          <Button type="button" icon="sparkle" motion="twinkle" loading={sending.busy} onClick={() => void send()}>Send to team</Button>
          {status && <span className="muted" role="status" aria-live="polite">{status}</span>}
        </div>
      )}
      {notice && <Alert tone="error">{notice}</Alert>}
      {!notice && Object.keys(errors).length > 0 && <Alert tone="error">Some required answers are missing. Check the fields marked above.</Alert>}
      <p className="muted"><Icon name="info" size={14} /> {imported?.filled.length ? "Details filled from your CV are not saved until you press Save these answers. After that, your answers save as you type." : "Your answers save as you type, so you can finish later on any device."}</p>
    </div>
  );
}
