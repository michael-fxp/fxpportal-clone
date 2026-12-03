"use client";
import { useState } from "react";
import type { ReactNode } from "react";
import { CopyValue } from "./copy-button";
import { copyKindFor } from "./copy-kind";
import { Tabs } from "./navigation";
import type { BankAccountBlock } from "./payment-blocks";

/** The primary account's currency, or the first account's; "" without accounts. */
function defaultBankCurrency(accounts: readonly BankAccountBlock[]): string {
  return (accounts.find(account => account.primary) ?? accounts[0])?.currency ?? "";
}

/** Issue #354: the currency whose panel shows. The active one when it is in `accounts`, else the primary or the first, so the tabs never hide every panel. */
export function shownBankCurrency(accounts: readonly BankAccountBlock[], active: string | undefined): string {
  return active && accounts.some(account => account.currency === active) ? active : defaultBankCurrency(accounts);
}

/**
 * Bank details by currency in tabs (portal UI refresh): the reference once, then one tab per currency. The player's own currency opens first. Each panel shows the amount to send
 * in that currency and the account rows. Every panel is in the page; only the chosen one shows.
 */
export function BankAccountTabs({ accounts, reference, referenceLabel = "Payment reference", referenceHelp, emptyText = "Bank details are not available yet. Contact FXP.", id = "bank-tabs", active: chosen, onActiveChange }: {
  accounts: readonly BankAccountBlock[]; reference: string; referenceLabel?: string; referenceHelp?: ReactNode; emptyText?: string; id?: string;
  /** Controlled: the chosen currency and its change handler. Without them the tabs keep their own state. */
  active?: string; onActiveChange?: (currency: string) => void;
}) {
  const [own, setOwn] = useState(defaultBankCurrency(accounts));
  // Issue #354: the state is set once, at mount. When the accounts change (the payment wizard's "Pay in another currency") the chosen currency may be gone; show one anyway.
  const active = shownBankCurrency(accounts, chosen ?? own), setActive = (value: string) => { setOwn(value); onActiveChange?.(value); };
  return (
    <div className="ds-bank">
      <div className="ds-bank__reference">
        <span className="ds-bank__reference-label">{referenceLabel}</span>
        <CopyValue className="ds-bank__reference-value" value={reference} label={referenceLabel} />
        {referenceHelp && <span className="ds-bank__reference-help">{referenceHelp}</span>}
      </div>
      {accounts.length === 0 ? <p className="ds-bank__empty">{emptyText}</p> : <>
        {accounts.length > 1 && <Tabs tabs={accounts.map(account => ({ value: account.currency, label: account.currency }))} active={active} onChange={setActive} id={id} panelId={`${id}-panel`} label="Currency" />}
        {accounts.map(account => (
          <section key={account.currency} id={account.currency === active ? `${id}-panel` : undefined} role={accounts.length > 1 ? "tabpanel" : undefined} aria-label={`${account.currency} bank details`}
            hidden={account.currency !== active} className="ds-bank__account ds-bank__account--tab">
            {account.amounts?.[0] && <p className="ds-bank__send"><span>Send</span><CopyValue value={account.amounts[0]} label="amount" kind="amount"><strong>{account.amounts[0]}</strong></CopyValue></p>}
            <dl className="ds-bank__rows">
              {account.rows.filter(row => row.value).map(row => <div key={row.label} className="ds-bank__row"><dt>{row.label}</dt><dd><CopyValue value={row.value} label={row.label} kind={copyKindFor(row.label)} /></dd></div>)}
            </dl>
          </section>
        ))}
      </>}
    </div>
  );
}
