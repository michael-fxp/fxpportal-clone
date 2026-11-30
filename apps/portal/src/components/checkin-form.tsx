"use client";
import { useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Alert, Button, FormField, Input, MarketHeader, Textarea, UrgentText } from "@fxp/design-system";
import { ANSWER_SAVED, CHECKIN_ACTION, CHECKIN_QUESTIONS, MISSED_LINE, NO_CHECKIN } from "@/lib/checkins";
import type { AnswerErrors, CheckinAnswers } from "@/lib/checkins";
import type { PlayerCheckin } from "@/server/checkins";

type Values = Record<keyof CheckinAnswers, string>;

/**
 * Issue #265: the player's bi-weekly check-in (/player/check-in), in the player theme. The questions come from `lib/checkins.ts`; one solid-gold primary, "Send check-in",
 * with the success or error notice under it. After a miss the warning line shows in red with a dot. Without an open check-in: a short notice only.
 */
export function CheckinForm({ checkin }: { checkin: PlayerCheckin | null }) {
  const router = useRouter();
  return <CheckinFormView checkin={checkin} onSent={() => router.refresh()} />;
}

/** The form without the router (rendered alone in tests). */
export function CheckinFormView({ checkin, onSent }: { checkin: PlayerCheckin | null; onSent: () => void }) {
  const [values, setValues] = useState<Values>({ games: "", minutes: "", news: "", needs: "" });
  const [errors, setErrors] = useState<AnswerErrors>({}), [busy, setBusy] = useState(false), [notice, setNotice] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [sent, setSent] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true); setNotice(null); setErrors({});
    try {
      const response = await fetch("/api/player/check-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(values) });
      const body = await response.json().catch(() => ({})) as { error?: string; errors?: AnswerErrors };
      if (!response.ok) { setErrors(body.errors ?? {}); setNotice({ tone: "error", text: body.error || "Your check-in could not be sent. Try again." }); return; }
      setSent(true); setNotice({ tone: "success", text: ANSWER_SAVED }); onSent();
    } catch { setNotice({ tone: "error", text: "We could not reach the server. Try again." }); }
    finally { setBusy(false); }
  }
  return (
    <div className="fxp-stack">
      <MarketHeader eyebrow="Bi-weekly check-in" title="How are your games going?" />
      {!checkin && !sent ? <Alert tone="info">{NO_CHECKIN}</Alert> : (
        <form className="fxp-stack" onSubmit={event => void submit(event)} noValidate>
          {checkin?.missed && !sent && <p><UrgentText>{MISSED_LINE}</UrgentText></p>}
          {CHECKIN_QUESTIONS.map(question => (
            <FormField key={question.key} label={question.label} help={question.help} error={errors[question.key]} required={question.required} markOptional={!question.required} announce={false}>
              {question.kind === "number"
                ? <Input type="number" inputMode="numeric" min={0} max={question.max} step={1} value={values[question.key]} disabled={sent}
                    onChange={event => setValues(current => ({ ...current, [question.key]: event.target.value }))} />
                : <Textarea rows={3} maxLength={question.max} value={values[question.key]} disabled={sent}
                    onChange={event => setValues(current => ({ ...current, [question.key]: event.target.value }))} />}
            </FormField>
          ))}
          <Button type="submit" loading={busy} disabled={busy || sent}>{CHECKIN_ACTION}</Button>
          {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        </form>
      )}
    </div>
  );
}
