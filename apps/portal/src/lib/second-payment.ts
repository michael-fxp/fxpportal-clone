import { VIDEO_DUE_DAYS, addDays, secondDueOn } from "./payment-plan";
import type { SecondDueInput } from "./payment-plan";
import { PROGRAM_PAUSE_DAYS } from "./opportunities";

export const REMINDER_EVERY_DAYS = 3;
/** The 3-day reminders end this many days after the first one; then a person calls the payer. */
export const REMINDERS_LAST_DAYS = 28;
/** With no finished video and no date, staff are asked to agree one this many days after the first funds; with an approved video and still no date, at once. */
export const SECOND_DATE_TASK_DAYS = 42;
/** The card also shows from this many days before the due date: the reminder that goes out then links to it. */
const ASK_DAYS_BEFORE = 7;

export type SecondFacts = {
  /** `dueInput(plan)`: the agreed date, the first funds and the video approval. */
  due: SecondDueInput;
  /** A 2-payment Split with no instalment schedule. A Custom plan keeps its visible card and its 7-day and 1-day reminders: none of the rules below change it. */
  plain: boolean;
  /** The instalment is recorded in full. */
  paid: boolean;
  partPaid: boolean;
  proof: "none" | "waiting" | "rejected";
  /** A highlight video was finished at any time, before or after the approval was recorded. */
  videoDone: boolean;
  /** A funds reviewer set the date. */
  dateSet: boolean;
  remindersOff: boolean;
  /** Issue #762: the player chose to pay early ("Pay the rest now" on Home). It shows the card; reminders and tasks do not read it. */
  payEarly: boolean;
  /** An agreed hold or a paused player. */
  held: boolean;
  /**
   * `first` and `last`: the days of the first and latest 3-day reminders for this due date (a claimed one counts unless it is recorded as not sent; `last` is the delivery day when
   * later). `any`: the day of the latest second-payment email of any kind.
   */
  sent: { first: string | null; last: string | null; any: string | null };
  /** The player's day (YYYY-MM-DD). */
  today: string;
};

export type SecondNow = {
  dueOn: string | null;
  /** The "Second payment" card shows to the player and the parent. */
  card: boolean;
  /** The payer reminder to send now. */
  reminder: "second_7d" | "second_1d" | "second_3d" | null;
  /** The staff task that should exist now. */
  task: "second_date" | "call_payer" | null;
  /**
   * No reminder may reach the payer while this holds, on any day or channel: the payment is recorded, a proof waits, or (a plain Split) the reminders are off, the player is on
   * hold or paused, or the program is paused. The one-email-a-day limit is not part of it.
   */
  stopped: boolean;
};

/**
 * Issue #758: what is true now about a second payment (or a Custom plan's instalment now payable). The payment screen, the job and the staff review all read this, so the
 * rules live here only. A finished or recorded-before-release video never gets 3-day reminders: they need `due.videoApprovedOn`.
 */
export function secondPaymentNow(facts: SecondFacts): SecondNow {
  const { due, plain, paid, proof, sent, today } = facts;
  const dueOn = secondDueOn(due), approved = due.videoApprovedOn ?? null;
  /** A date someone or the old rules fixed, as against one that only follows the video. */
  const agreed = !due.followsVideo || !!due.splitDueDate;
  // A plan that follows the video has its video once that approval is recorded: an older video of the same player is not it.
  const videoDone = !!approved || (!due.followsVideo && facts.videoDone);
  const card = !plain || paid || videoDone || facts.dateSet || facts.payEarly || facts.partPaid || proof !== "none" || (!!dueOn && today >= addDays(dueOn, -ASK_DAYS_BEFORE));
  if (paid) return { dueOn, card, reminder: null, task: null, stopped: true };

  const programPaused = !!dueOn && today >= addDays(dueOn, PROGRAM_PAUSE_DAYS);
  const stopped = proof === "waiting" || (plain && (facts.remindersOff || facts.held || programPaused));
  let reminder: SecondNow["reminder"] = null;
  if (dueOn && !stopped && !(plain && sent.any === today)) {
    if (agreed && today >= addDays(dueOn, -ASK_DAYS_BEFORE) && today < addDays(dueOn, -1)) reminder = "second_7d";
    if (agreed && today === addDays(dueOn, -1)) reminder = "second_1d";
    if (plain && approved) {
      // Never before the agreed date or the approval, whichever is later.
      const from = !agreed ? addDays(dueOn, -VIDEO_DUE_DAYS) : dueOn > approved ? dueOn : approved;
      if (today >= addDays(from, REMINDER_EVERY_DAYS) && (!sent.first || today < addDays(sent.first, REMINDERS_LAST_DAYS))
        && (!sent.last || today >= addDays(sent.last, REMINDER_EVERY_DAYS))) reminder = "second_3d";
    }
  }

  let task: SecondNow["task"] = null;
  // Approved with no date: an older plan whose payer was to pick one. The terms are the owner's, so no date is made up: a person agrees it.
  if (plain && !dueOn && due.firstFundsOn && (approved || (!videoDone && today >= addDays(due.firstFundsOn, SECOND_DATE_TASK_DAYS)))) task = "second_date";
  if (plain && sent.first && proof !== "waiting" && !facts.remindersOff && !facts.held && (today >= addDays(sent.first, REMINDERS_LAST_DAYS) || programPaused)) task = "call_payer";
  return { dueOn, card, reminder, task, stopped };
}
