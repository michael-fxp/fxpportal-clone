"use client";
import { useState } from "react";
import { CopyValue } from "./copy-button";
import { copyKindFor } from "./copy-kind";
import { Tabs } from "./navigation";

/** Issue #428: one way to pay into a currency (EUR "From the EU (SEPA)" or "From outside the EU (SWIFT)"): its tab label and its own account rows. */
export type BankRoute = { value: string; label: string; rows: readonly { label: string; value: string }[] };

/** Issue #428: the route whose panel shows: `active` when it is one of `routes`, else the first. "" without routes. */
export function shownBankRoute(routes: readonly BankRoute[], active: string | undefined): string {
  return active && routes.some(route => route.value === active) ? active : routes[0]?.value ?? "";
}

/** One account's rows, each with its own copy button. Empty values are left out. */
export function BankRows({ rows }: { rows: readonly { label: string; value: string }[] }) {
  return (
    <dl className="ds-bank__rows">
      {rows.filter(row => row.value).map(row => <div key={row.label} className="ds-bank__row"><dt>{row.label}</dt><dd><CopyValue value={row.value} label={row.label} kind={copyKindFor(row.label)} /></dd></div>)}
    </dl>
  );
}

/**
 * Issue #428: the accounts of one currency in tabs, for a currency FXP receives two ways (EUR by SEPA and by SWIFT). Opens on `initial` (the player's default, by country);
 * the player can switch. Each panel keeps its copy buttons; the amount and the payment reference stay above the tabs, the same for every route. With one route: its rows, no tabs.
 */
export function BankRouteTabs({ routes, initial, id = "bank-route", label = "Where you pay from" }: { routes: readonly BankRoute[]; initial?: string; id?: string; label?: string }) {
  const [chosen, setChosen] = useState(() => shownBankRoute(routes, initial));
  const active = shownBankRoute(routes, chosen);
  if (routes.length < 2) return <BankRows rows={routes[0]?.rows ?? []} />;
  return (
    <div className="ds-bank__routes">
      <Tabs tabs={routes.map(route => ({ value: route.value, label: route.label }))} active={active} onChange={setChosen} id={id} panelId={`${id}-panel`} label={label} variant="underline" />
      {routes.map(route => (
        <div key={route.value} className="ds-bank__route" role="tabpanel" id={route.value === active ? `${id}-panel` : undefined} aria-labelledby={`${id}-tab-${route.value}`} hidden={route.value !== active}>
          <BankRows rows={route.rows} />
        </div>
      ))}
    </div>
  );
}
