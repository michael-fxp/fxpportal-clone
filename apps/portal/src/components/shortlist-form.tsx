"use client";
import { useEffect, useRef, useState } from "react";
import { ActionSteps, Alert, AnswerHeader, Button, Checkbox, ChipToggleGroup, CountryPicker, DatePicker, FormDisclosure, FormField, FormSection, Icon, Input, SaveRow, StatusBadge, SummaryGrid, useBusyAction } from "@fxp/design-system";
import type { SummaryItem } from "@fxp/design-system";
import { useRouter } from "@/lib/router";
import { failureMessage } from "@/lib/http";
import { MAX_PASSPORTS, MAX_POSITIONS, PASSPORT_OPTIONS, POSITIONS, POSITION_HELP, POSITION_NAMES, positionChoices } from "@/lib/field-lists";
import type { PositionCode } from "@/lib/field-lists";
import { YOUTUBE_HINT, youtubeHowTo } from "@/lib/shortlist";
import { SHORTLIST_FORM_NAME, SHORTLIST_WHY } from "@/lib/shortlist-copy";
import { LINK_LATER_HELP, MAX_COUNTRY_PREFERENCES, NEW_VIDEO_LINK, SHORTLIST_DRAFT_ENDPOINT, SHORTLIST_OWING, answerRows, dayText, formStatusLine, parseShortlistAnswers, savedLine } from "@/lib/shortlist-form";
import type { ShortlistAnswers, ShortlistBalance, ShortlistErrors, ShortlistField, ShortlistProfile, ShortlistView, TeamSees } from "@/lib/shortlist-form";
import type { PlayerDeliverable } from "@/lib/video";
import { DeliveredRows } from "./editor-deliverables";
import { ShortlistBalanceCard } from "./shortlist-balance-card";
import { ShortlistSubmitted } from "./shortlist-submitted";
import { useShortlistDraft } from "./use-shortlist-draft";

const POSITION_OPTIONS = POSITIONS.map(code => ({ value: code, label: code, title: POSITION_NAMES[code] }));
const PROFILE_HREF = "/player/profile";

/** The read-only profile part: the contact facts, and the rest under "More profile fields". */
function ProfileBlock({ profile, label }: { profile: ShortlistProfile; label: string }) {
  const main: SummaryItem[] = [
    { key: "name", label: "Name", value: `${profile.firstName} ${profile.lastName}`.trim() }, { key: "whatsapp", label: "WhatsApp", value: profile.whatsapp, figure: true },
    { key: "email", label: "Email", value: profile.email, wide: true },
  ];
  const more: SummaryItem[] = [
    { key: "dateOfBirth", label: "Date of birth", value: profile.dateOfBirth ? dayText(profile.dateOfBirth) : "", figure: true }, { key: "residence", label: "Country of residence", value: profile.residence },
  ];
  return <>
    <SummaryGrid items={main} variant="flat" aria-label={label} />
    <FormDisclosure summary="More profile fields (DOB, Residence)"><SummaryGrid items={more} variant="flat" aria-label={`${label}, more`} /></FormDisclosure>
  </>;
}

/** The approved CV's portal link, or that there is none yet. The CV is not a field: it updates when the team approves a new version. */
const CvStatus = ({ url }: { url: string }) => (url ? <StatusBadge tone="success" href={url}>CV: Approved</StatusBadge> : <StatusBadge>CV: Not approved yet</StatusBadge>);

/** Issue #769 (Q4): by the link field, the files to upload to YouTube and the how-to, folded. */
function YoutubeUpload({ files }: { files: readonly PlayerDeliverable[] }) {
  return <>
    <DeliveredRows items={files} label="Files for YouTube" statusLabel="Ready" />
    <FormDisclosure summary="How to upload"><ActionSteps label="Upload your video to YouTube, step by step" steps={[...youtubeHowTo(files.some(file => file.item === "yt_cover"))]} /></FormDisclosure>
  </>;
}

/**
 * Issue #702: the Shortlist form's fields, for the player (`/player/shortlist`) and for an admin (the Edit modal on Player Detail). `endpoint` is where Save sends the answers (PUT).
 * The browser runs the server's parser for the inline errors only; the server checks every field again. The notice sits under the button.
 * Issue #769: with `draftUrl` (the player's first fill-in) what is typed is saved as a draft, unchecked. `files` are the approved video's files for YouTube.
 */
export function ShortlistForm({ view, endpoint, audience, submitLabel, onSaved, onCancel, draftUrl, files }: {
  view: ShortlistView; endpoint: string; audience: "player" | "admin"; submitLabel: string; onSaved?: (answers: ShortlistAnswers, saved: { submittedAt: string; text: string }) => unknown; onCancel?: () => void;
  draftUrl?: string; files?: readonly PlayerDeliverable[];
}) {
  const [answers, setAnswers] = useState<ShortlistAnswers>(view.answers), [errors, setErrors] = useState<ShortlistErrors>({});
  const [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null), action = useBusyAction();
  // What is on screen, readable by the draft saver between renders.
  const typed = useRef(view.answers);
  const show = (next: ShortlistAnswers) => { typed.current = next; setAnswers(next); };
  const draft = useShortlistDraft(draftUrl, view.formKey);
  // Back and forward restore the page as it was first served, so the stored draft is read again. The fields are off until it has answered: nothing typed meanwhile can be lost.
  const [read, setRead] = useState<"reading" | "done" | "stale">("reading"), off = !!draftUrl && read !== "done";
  useEffect(() => {
    if (!draftUrl) return;
    let closed = false;
    void fetch(endpoint, { cache: "no-store", signal: AbortSignal.timeout(5000) })
      .then(response => (response.ok ? response.json() as Promise<{ view?: ShortlistView }> : null))
      .catch(() => null)
      .then(body => {
        if (closed) return;
        const next = body?.view;
        // Another account's, child's or video's answers, or a form sent meanwhile: never shown here, and nothing is saved from this page.
        if (next && (next.formKey !== view.formKey || next.submittedAt)) { setRead("stale"); return; }
        if (next) show(next.answers);
        setRead("done");
      });
    return () => { closed = true; };
  }, [draftUrl, endpoint, view.formKey]);
  const set = (patch: Partial<ShortlistAnswers>) => {
    show({ ...typed.current, ...patch });
    draft.saver?.change(typed.current);
    setErrors(current => { const next = { ...current }; for (const key of Object.keys(patch) as ShortlistField[]) delete next[key]; return next; });
    setNotice(null);
  };
  const err = (field: ShortlistField) => errors[field], details = audience === "player" ? "Your details" : "Player details";
  const choices = positionChoices(answers.positions);
  const count = (sections: readonly ShortlistField[]) => sections.filter(field => errors[field]).length;

  async function save() {
    setNotice(null);
    const parsed = parseShortlistAnswers(answers, view);
    if (!parsed.ok) { setErrors(parsed.errors); setNotice({ tone: "error", text: fixText(Object.keys(parsed.errors).length) }); return; }
    await action.run(async () => {
      draft.saver?.hold();
      let sent = false;
      try {
        const response = await fetch(endpoint, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...parsed.answers, formKey: view.formKey, version: view.version }) });
        if (!response.ok) {
          const body = await response.clone().json().catch(() => null) as { errors?: ShortlistErrors } | null;
          if (body?.errors) { setErrors(body.errors); setNotice({ tone: "error", text: fixText(Object.keys(body.errors).length) }); return; }
          setNotice({ tone: "error", text: await failureMessage(response, "Your form could not be saved. Try again.") }); return;
        }
        const saved = await response.json().catch(() => null) as { submittedAt?: string; teamSees?: TeamSees } | null, text = savedLine(saved?.teamSees);
        sent = true;
        show(parsed.answers); setNotice({ tone: "success", text }); await onSaved?.(parsed.answers, { submittedAt: saved?.submittedAt ?? new Date().toISOString(), text });
      } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
      finally { if (!sent) draft.saver?.resume(typed.current); }
    });
  }

  return (
    <form className="shortlist-form fxp-stack" noValidate onSubmit={event => { event.preventDefault(); void save(); }}>
      {off && read === "reading" && <p className="field-help" role="status">Loading your draft…</p>}
      {read === "stale" && <Alert tone="warning" title="Reload the page">This page is out of date, so nothing on it is saved.</Alert>}
      <fieldset className="shortlist-form__fields fxp-stack" disabled={off}>
        <FormSection title={details} description={audience === "player" ? "From your profile. We use these with your answers." : "From the player's profile. Read only here."} card compact
          action={audience === "player" ? <a className="player-link" href={PROFILE_HREF}>Change in Profile <Icon name="arrow-right" size={16} /></a> : undefined}>
          <ProfileBlock profile={view.profile} label={details} />
        </FormSection>
        <FormSection title="Club and contract" card compact errorCount={count(["currentClub", "contractExpiry"])}>
          <Checkbox tile label="I'm a free agent" description="I have no club now" checked={answers.freeAgent} onChange={event => set({ freeAgent: event.target.checked })} />
          {!answers.freeAgent && (
            <div className="wizard-grid">
              <FormField label="Current club" required error={err("currentClub")}>
                <Input name="currentClub" value={answers.currentClub} maxLength={120} autoComplete="off" placeholder="Club name" onChange={event => set({ currentClub: event.target.value })} />
              </FormField>
              <FormField label="Contract expiry date" required error={err("contractExpiry")}>
                <DatePicker name="contractExpiry" value={answers.contractExpiry} yearMenus placeholder="Pick a date" onChange={value => set({ contractExpiry: value })} />
              </FormField>
            </div>
          )}
        </FormSection>
        <FormSection title="Passports and visas" card compact errorCount={count(["passports", "visasHeld", "visaExpiry"])}>
          <CountryPicker id="shortlist-passports" name="passports" label="Passports held" required options={PASSPORT_OPTIONS} max={MAX_PASSPORTS} value={answers.passports} error={err("passports")}
            help="Pick each country you hold a passport for." labelAside={`${answers.passports.length} / ${MAX_PASSPORTS} max`} onChange={value => set({ passports: value })} />
          <Checkbox tile label="I don't hold a visa" checked={answers.noVisa} onChange={event => set({ noVisa: event.target.checked })} />
          {!answers.noVisa && (
            <div className="wizard-grid">
              <FormField label="Visas held" required error={err("visasHeld")} help="The type and the country, for example: US F-1 student visa.">
                <Input name="visasHeld" value={answers.visasHeld} maxLength={200} autoComplete="off" onChange={event => set({ visasHeld: event.target.value })} />
              </FormField>
              <FormField label="Visa expiry date" required error={err("visaExpiry")}>
                <DatePicker name="visaExpiry" value={answers.visaExpiry} yearMenus placeholder="Pick a date" onChange={value => set({ visaExpiry: value })} />
              </FormField>
            </div>
          )}
        </FormSection>
        <FormSection title="Positions and availability" card compact errorCount={count(["positions", "availableDate", "countryPreferences"])}>
          <div className="wizard-field">
            <div className="wizard-field__head">
              <span className="fxp-selection__label">Positions</span>
              <span className="wizard-field__aside">{choices.slots} / {MAX_POSITIONS} slots</span>
            </div>
            <ChipToggleGroup<PositionCode> label="Positions" ordered columns={4} places={choices.places} invalid={!!err("positions")} options={POSITION_OPTIONS} value={answers.positions} disabledReasons={choices.reasons}
              onChange={value => set({ positions: value })} />
            <p className="field-help">{POSITION_HELP}</p>
            {err("positions") && <p className="field-error" role="alert">{err("positions")}</p>}
            {!err("positions") && choices.problem && <Alert tone="warning" title="Fix these positions">{choices.problem}</Alert>}
          </div>
          <div className="wizard-grid">
            <FormField label="Available date" required error={err("availableDate")} help="The first day you can join a club.">
              <DatePicker name="availableDate" value={answers.availableDate} yearMenus placeholder="Pick a date" onChange={value => set({ availableDate: value })} />
            </FormField>
            <CountryPicker id="shortlist-countries" name="countryPreferences" label="Country preferences" required options={PASSPORT_OPTIONS} max={MAX_COUNTRY_PREFERENCES} value={answers.countryPreferences}
              error={err("countryPreferences")} placeholder="Choose the countries" help="The countries you want to play in." labelAside={`${answers.countryPreferences.length} / ${MAX_COUNTRY_PREFERENCES} max`}
              onChange={value => set({ countryPreferences: value })} />
          </div>
        </FormSection>
        <FormSection title="Links" card compact action={<CvStatus url={view.profile.cvUrl} />} errorCount={count(["videoHighlight", "fullMatch", "transfermarkt"])}>
          {!!files?.length && <YoutubeUpload files={files} />}
          {view.newVideo && <Alert tone="warning" title={NEW_VIDEO_LINK}>{view.newVideo.previousLink ? "The team keeps your old link until you save the new one." : "You sent the form before your video was ready."}</Alert>}
          <div className="wizard-grid">
            <FormField label="Video highlight" required={!view.linkLater} markOptional={view.linkLater} wide error={err("videoHighlight")} help={view.linkLater && audience === "player" ? LINK_LATER_HELP : `${YOUTUBE_HINT}.`}>
              <Input name="videoHighlight" type="url" inputMode="url" value={answers.videoHighlight} maxLength={500} placeholder="https://www.youtube.com/watch?v=…" onChange={event => set({ videoHighlight: event.target.value })} />
            </FormField>
            <FormField label="Full match link" markOptional error={err("fullMatch")} help="A link to one full match. Dropbox link is ideal.">
              <Input name="fullMatch" type="url" inputMode="url" value={answers.fullMatch} maxLength={500} placeholder="https://" onChange={event => set({ fullMatch: event.target.value })} />
            </FormField>
            <FormField label="Transfermarkt link" markOptional error={err("transfermarkt")}>
              <Input name="transfermarkt" type="url" inputMode="url" value={answers.transfermarkt} maxLength={500} placeholder="https://www.transfermarkt.com/…" onChange={event => set({ transfermarkt: event.target.value })} />
            </FormField>
          </div>
        </FormSection>
        <SaveRow>
          <Button type="submit" loading={action.busy}>{submitLabel}</Button>
          {onCancel && <Button type="button" variant="secondary" disabled={action.busy} onClick={onCancel}>Cancel</Button>}
        </SaveRow>
      </fieldset>
      {!off && draft.line && <p className="field-help" role="status">{draft.line}</p>}
      {draft.refusal && <Alert tone="warning" title="Draft not saved">{draft.refusal}</Alert>}
      {notice && <Alert tone={notice.tone} title={notice.tone === "error" ? "Not saved" : undefined}>{notice.text}</Alert>}
    </form>
  );
}
const fixText = (count: number) => (count === 1 ? "Fix the field marked above." : `Fix the ${count} fields marked above.`);

/** The saved answers, read only (the staff card). */
export function ShortlistAnswersSummary({ answers, label = "Shortlist answers" }: { answers: ShortlistAnswers; label?: string }) {
  const items: SummaryItem[] = answerRows(answers).map(row => ({
    key: row.field, label: row.label, figure: /Date|date/.test(row.label),
    value: /^https:\/\//.test(row.text) ? <a className="player-link" href={row.text} target="_blank" rel="noopener noreferrer">Open <Icon name="external-link" size={16} /></a> : row.text,
  }));
  return <SummaryGrid items={items} columns={3} aria-label={label} />;
}

/**
 * The player's page body: the form until the first submit (a grandfathered player starts from their earlier answers), then the saved answers with Edit. Saving refreshes the page.
 * Edit, Back and Cancel move focus to the title, which also scrolls the new view to its top. A save does not: its notice is under the button the player pressed.
 * Issue #769: a replacement video opens the form again for its link. `balance` (something still owed) shows under the title once submitted, and a save then moves there.
 */
export function ShortlistFormPage({ view, balance, files }: { view: ShortlistView; balance?: ShortlistBalance | null; files?: readonly PlayerDeliverable[] }) {
  const router = useRouter();
  const [answers, setAnswers] = useState(view.answers), [submittedAt, setSubmittedAt] = useState(view.submittedAt), submitted = !!submittedAt;
  const [editing, setEditing] = useState(!submitted || !!view.newVideo), [saved, setSaved] = useState("");
  const title = useRef<HTMLHeadingElement>(null), toTitle = useRef(false);
  useEffect(() => { if (toTitle.current) { toTitle.current = false; title.current?.focus(); } }, [editing]);
  const show = (edit: boolean) => { toTitle.current = true; setSaved(""); setEditing(edit); };
  const status = submitted ? formStatusLine({ submittedAt, grandfatheredAt: view.grandfatheredAt }) : undefined;
  if (!editing) {
    const shown = view.newVideo && !answers.videoHighlight ? { ...answers, videoHighlight: view.newVideo.previousLink } : answers;
    return (
      <div className="shortlist-page fxp-stack">
        <AnswerHeader title={SHORTLIST_FORM_NAME} titleRef={title} status={status} intro={SHORTLIST_WHY}
          action={<Button type="button" variant="secondary" icon="edit" onClick={() => show(true)}>Edit</Button>} />
        {balance && <><Alert tone="info" title={SHORTLIST_OWING} /><ShortlistBalanceCard balance={balance} /></>}
        <ShortlistSubmitted answers={shown} />
        <SaveRow><Button type="button" variant="secondary" icon="edit" onClick={() => show(true)}>Edit answers</Button></SaveRow>
        {saved && <Alert tone="success">{saved}</Alert>}
      </div>
    );
  }
  return (
    <div className="shortlist-page fxp-stack">
      <AnswerHeader title={submitted ? `Edit ${SHORTLIST_FORM_NAME}` : SHORTLIST_FORM_NAME} titleRef={title} status={status}
        intro={view.newVideo ? <>{NEW_VIDEO_LINK} under Links. Your other answers are kept.<br />{SHORTLIST_WHY}</> : SHORTLIST_WHY}
        back={submitted ? <Button type="button" variant="clear" icon="arrow-left" onClick={() => show(false)}>Back</Button> : undefined} />
      {!submitted && view.grandfatheredAt && <Alert tone="info" title="We copied your earlier answers">You are already on the Shortlist. Check the answers and submit them when you can.</Alert>}
      <ShortlistForm view={{ ...view, answers }} endpoint="/api/player/shortlist" audience="player" submitLabel={submitted ? "Save changes" : "Submit"} onCancel={submitted ? () => show(false) : undefined}
        draftUrl={submitted ? undefined : SHORTLIST_DRAFT_ENDPOINT} files={files}
        onSaved={(next, result) => { toTitle.current = !!balance; setAnswers(next); setSubmittedAt(result.submittedAt); setSaved(result.text); setEditing(false); return router.refreshed(); }} />
    </div>
  );
}
