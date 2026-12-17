"use client";
import { useState } from "react";
import { Card, DetailHeader, StatusBadge } from "@fxp/design-system";
import { PaymentTaskList } from "./payment-task-list";
import type { TaskAnswer } from "./payment-task-list";
import type { PaymentTaskView } from "@/server/payment-tasks";
import type { AirwallexWeb } from "@/lib/airwallex-links";

/** Issue #344: the Payment tasks page. The open list follows each action's answer; a task just done moves to "Done recently". */
export function PaymentTasksBoard({ initial, approver, tolerance, airwallex = null }: { initial: { open: PaymentTaskView[]; done: PaymentTaskView[] }; approver: boolean; tolerance: string; airwallex?: AirwallexWeb | null }) {
  const [open, setOpen] = useState(initial.open), [done, setDone] = useState(initial.done);
  const onAnswer = (answer: TaskAnswer) => {
    if (!answer.tasks) return;
    const still = new Set(answer.tasks.map(task => task.id)), closed = open.filter(task => !still.has(task.id)).map(task => ({ ...task, status: "done" as const }));
    setOpen(answer.tasks);
    if (closed.length) setDone(current => [...closed, ...current.filter(task => !closed.some(gone => gone.id === task.id))]);
  };
  return (
    <div className="admin-grid">
      <DetailHeader title="Payment tasks" meta={[`Tolerance ${tolerance}`, approver ? "You are the funds approver" : "Funds reviewer"]}
        badges={<StatusBadge tone={open.length ? "warning" : "success"}>{open.length ? `${open.length} open` : "All done"}</StatusBadge>} />
      <p className="muted">Payments the portal could not finish by itself. A task stays open until someone does it. Short payments: the player and the payer are emailed the balance at once; the funds approver can override. Over payments: the funds approver records a refund or keeps it as credit. Convert tasks: enter the EUR amount. Airwallex deposits the portal could not match or accept by itself: match them to a player, record them with the EUR amount, or mark them handled.</p>
      <PaymentTaskList tasks={open} approver={approver} onAnswer={onAnswer} airwallex={airwallex} />
      {done.length > 0 && (
        <Card>
          <h2>Done recently</h2>
          <PaymentTaskList tasks={done} approver={approver} onAnswer={onAnswer} airwallex={airwallex} />
        </Card>
      )}
    </div>
  );
}
