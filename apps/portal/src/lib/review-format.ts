import type { ProofSender } from "@/server/payment-flow";
import { longDateTime } from "./dates";

/** A locked FX rate as the approval page shows it: 2 decimals (0.839337 reads 0.84). The stored rate keeps its full precision. */
export const rateLabel = (rate: string) => { const value = Number(rate); return Number.isFinite(value) ? value.toFixed(2) : rate; };
/** A time as the review page writes it, or "Not yet" for a step that has not happened. */
export const when = (iso: string | null) => iso ? longDateTime(iso) : "Not yet";
/** Issue #502 (PR B): who sent a proof, as the payment line says it ("Parent ticked they sent …"). */
export const proofSenderLabel = (sentBy: ProofSender) => sentBy === "parent" ? "Parent" : "Player";
/** Issue #502 (PR B): the reject notice names who was told. A parent's proof: the parent who sent it, and the player. */
export const rejectedNotice = (sentBy: ProofSender) => sentBy === "parent" ? "Proof rejected. The parent who sent it and the player were told why." : "Proof rejected. The player was told why.";
/** Issue #363: the save message names the convert task when Revolut money in another currency was recorded. */
export const revolutNote = (done: string, revolut: boolean, currency: string) => revolut && currency !== "EUR" ? `${done} A convert task is open: convert it in Revolut, then enter the EUR amount. The tolerance check runs on it.` : done;
