import type { ReactNode } from "react";
import { CopyValue } from "./copy-button";
import { BankRouteTabs, BankRows } from "./bank-route-tabs";
import type { BankRoute } from "./bank-route-tabs";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { cx } from "./utils";

/**
 * Payment screen blocks (portal plan 0108): the price with its saving line, and the bank details per currency. Plain markup, no state, so they render on the server.
 * The words come from the caller; these blocks only lay them out.
 */

/** The price a player pays, large, with the saving line under it ("You save €130 on the standard price of €2,630.") and optional rows such as a split. */
export function PriceWithSaving({ label, price, saving, rows = [], className }: {
  label: string; price: string;
  /** The saving line under the price. Optional: without it only the label and the price show (the portal's agreed price has no saving, issue #174). */
  saving?: ReactNode;
  /** Label and value lines under the saving, for example the split amounts. */
  rows?: readonly { label: string; value: ReactNode }[];
  className?: string;
}) {
  return (
    <div className={cx("ds-price", className)}>
      <span className="ds-price__label">{label}</span>
      <strong className="ds-price__value fxp-figure">{price}</strong>
      {saving ? <span className="ds-price__saving"><Icon name="tag" size={14} /> {saving}</span> : null}
      {rows.length > 0 && (
        <dl className="ds-price__rows">
          {rows.map(row => <div key={row.label} className="ds-price__row"><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
        </dl>
      )}
    </div>
  );
}

export type BankAccountBlock = {
  currency: string;
  /** The label and value of each detail, in display order. Empty values are left out. */
  rows: readonly { label: string; value: string }[];
  /** The amount or amounts to transfer in this currency, when known. */
  amounts?: readonly string[];
  /** The player's own currency: shown first-class, with a "Your currency" mark. */
  primary?: boolean;
  /**
   * Issue #428: a currency FXP receives two ways (EUR by SEPA and by SWIFT). With two or more, the block shows them in tabs (`BankRouteTabs`) in place of `rows`, opening on `route`.
   */
  routes?: readonly BankRoute[]; route?: string;
};
/** Issue #428: an account's rows, or its routes in tabs. `id` keeps the tab ids apart when several blocks are on the page. */
export function BankAccountRows({ account, id }: { account: BankAccountBlock; id: string }) {
  return account.routes && account.routes.length > 0 ? <BankRouteTabs routes={account.routes} initial={account.route} id={id} /> : <BankRows rows={account.rows} />;
}

/** Bank details per currency, in the order given, and the payment reference to quote. */
export function BankDetailsList({ accounts, reference, referenceLabel = "Payment reference", referenceHelp, emptyText = "Bank details are not available yet. Contact FXP.", id: idPrefix = "bank-list" }: {
  accounts: readonly BankAccountBlock[]; reference: string; referenceLabel?: string; referenceHelp?: ReactNode; emptyText?: string;
  /** Issue #428: the prefix of the route tabs' ids; give each list on a page its own. */ id?: string;
}) {
  return (
    <div className="ds-bank">
      <div className="ds-bank__reference">
        <span className="ds-bank__reference-label">{referenceLabel}</span>
        <CopyValue className="ds-bank__reference-value" value={reference} label={referenceLabel} />
        {referenceHelp && <span className="ds-bank__reference-help">{referenceHelp}</span>}
      </div>
      {accounts.length === 0 && <p className="ds-bank__empty">{emptyText}</p>}
      {accounts.map(account => (
        <section key={account.currency} className={cx("ds-bank__account", account.primary && "ds-bank__account--primary")} aria-label={`${account.currency} bank details`}>
          <header className="ds-bank__head">
            <Icon name="bank" size={16} />
            <strong>{account.currency}</strong>
            {account.primary && <span className="ds-bank__mark">Your currency</span>}
          </header>
          {account.amounts && account.amounts.length > 0 && <p className="ds-bank__amount">{account.amounts.map((amount, index) => <CopyValue key={`${index}-${amount}`} value={amount} label={account.amounts!.length > 1 ? `amount ${index + 1}` : "amount"} kind="amount" />)}</p>}
          <BankAccountRows account={account} id={`${idPrefix}-${account.currency}-route`} />
        </section>
      ))}
    </div>
  );
}

/**
 * A payment's result (UI refresh, "Payment sent"): one icon, a short title, one next-step line, a details card and one primary action. The words come from the caller.
 */
export function PaymentResult({ icon = "check-circle", tone = "success", title, line, details, terms, action, align = "center", celebrate = false, children }: {
  icon?: IconName; /** Issue #185: `expired` for an offer that ended (the icon in the error colour). */ tone?: "success" | "pending" | "expired"; /** `start`: left-aligned, for a step inside a page (the player portal). */ align?: "center" | "start"; title: string; line: ReactNode; details: { label: string; value: ReactNode }[]; action?: ReactNode;
  /** Issue #181: more content between the line and the receipt (the "You're in" next steps). */ children?: ReactNode;
  /** Issue #300: the celebratory moment ("You're in"): in the player frame the icon sits in a brushed ring with a gold glow, as on the Live screen. */ celebrate?: boolean;
  /**
   * Issue #309: a short panel between the details and the action ("If reopened" / "Same price, 24 hours" on Released), with an optional line under it. In the player frame
   * the panel has the gold hairline, so it is the screen's one highlighted surface.
   */
  terms?: { label: string; value: ReactNode; note?: ReactNode };
}) {
  return (
    <section className={cx("ds-result", `ds-result--${tone}`, align === "start" && "ds-result--start", celebrate && "ds-result--celebrate")} aria-label={title}>
      <span className="ds-result__icon" aria-hidden="true"><Icon name={icon} size={28} /></span>
      <h1 className="ds-result__title ds-display">{title}</h1>
      <p className="ds-result__line">{line}</p>
      {children && <div className="ds-result__extra">{children}</div>}
      <dl className="ds-result__details">
        {details.map(row => <div key={row.label} className="ds-result__row"><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
      </dl>
      {terms && (
        <div className="ds-result__terms">
          <p className="ds-result__terms-panel"><span className="ds-result__terms-label">{terms.label}</span><strong className="ds-result__terms-value">{terms.value}</strong></p>
          {terms.note && <p className="ds-result__terms-note">{terms.note}</p>}
        </div>
      )}
      {action && <div className="ds-result__action">{action}</div>}
    </section>
  );
}
