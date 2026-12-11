"use client";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import { PLAYER_PAYMENT_TARGET } from "@/lib/payment-target";
import type { PaymentTarget } from "@/lib/payment-target";

/** Issue #502 (PR B): the payment screen's routes for the forms under it (`@/lib/payment-target`). The player's unless /parent provides the parent's for one child. */
const PaymentTargetContext = createContext<PaymentTarget>(PLAYER_PAYMENT_TARGET);
export const usePaymentTarget = () => useContext(PaymentTargetContext);
export function PaymentTargetProvider({ value, children }: { value: PaymentTarget; children: ReactNode }) {
  return <PaymentTargetContext.Provider value={value}>{children}</PaymentTargetContext.Provider>;
}
