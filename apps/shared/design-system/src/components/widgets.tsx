"use client";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { ActionMenu } from "./action-menu";
import type { ActionMenuItem } from "./action-menu";
import { Button } from "./button";
import { Switch } from "./controls";
import { StatusChip } from "./dashboard";
import type { Tone } from "./dashboard";
import { AvatarGroup } from "./people";
import type { Person } from "./people";
import { UploadDropzone } from "./upload-dropzone";
import type { ChartTone } from "./charts";
import { cx } from "./utils";
import { Progress as ProgressPrimitive } from "./ui/progress";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

/** Headline figure in a card. `tone="accent"` uses the gold tint for the card the eye should land on first. */
export function KpiCard({ label, value, icon, delta, tone = "neutral", href }: {
  label: string; value: string; icon: IconName; delta?: { value: string; direction: "up" | "down" }; tone?: "neutral" | "accent"; href?: string;
}) {
  const body = (
    <>
      <span className="ds-kpi__icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
      <span className="ds-kpi__label">{label}</span>
      <strong className="ds-kpi__value">{value}</strong>
      {delta && (
        <em className="ds-kpi__delta" data-direction={delta.direction}>
          <Icon name={delta.direction === "up" ? "trend-up" : "trend-down"} size={14} />
          {delta.value}<span className="sr-only">{delta.direction === "up" ? " increase" : " decrease"}</span>
        </em>
      )}
    </>
  );
  return href
    ? <a className="ds-kpi" data-tone={tone} href={href}>{body}</a>
    : <article className="ds-kpi" data-tone={tone}>{body}</article>;
}

/** Row of KPI cards that wraps to two columns on tablets and one on phones. */
export function KpiRow({ children }: { children: ReactNode }) {
  return <div className="ds-kpi-row">{children}</div>;
}

/** Project card: name and icon, due date, team, a progress meter and a task count. */
export function ProjectCard({ title, icon, dueDate, team, progress, completed, total, status }: {
  title: string; icon: IconName; dueDate: string; team: readonly Person[]; progress: number; completed: number; total: number;
  status?: { label: string; tone: Tone };
}) {
  const percent = Math.round(progress);
  return (
    <article className="ds-project">
      <header>
        <span className="ds-project__icon" aria-hidden="true"><Icon name={icon} size={20} /></span>
        <div>
          <h3>{title}</h3>
          <p>Due {dueDate}</p>
        </div>
        {status && <StatusChip tone={status.tone}>{status.label}</StatusChip>}
      </header>
      <div className="ds-project__team"><AvatarGroup people={team} max={3} /></div>
      <div className="ds-project__progress">
        <ProgressPrimitive className="ds-meter" aria-label={`${title} progress`} value={Math.min(100, Math.max(0, percent))} aria-valuenow={percent} indicator={<span />} indicatorStyle={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
        <div className="ds-project__figures">
          <span><b>{completed}</b> / {total} total tasks</span>
          <span>{percent}%</span>
        </div>
      </div>
    </article>
  );
}

/** Feature card with an illustration slot, a short message and actions. */
export function PromoCard({ title, text, illustration, actions }: { title: string; text: string; illustration?: ReactNode; actions?: ReactNode }) {
  const titleId = useId();
  return (
    <section className="ds-promo" aria-labelledby={titleId}>
      {illustration && <div className="ds-promo__art" aria-hidden="true">{illustration}</div>}
      <h2 id={titleId}>{title}</h2>
      <p>{text}</p>
      {actions && <div className="ds-promo__actions">{actions}</div>}
    </section>
  );
}

/**
 * Illustration for `PromoCard`, drawn with CSS shapes and Phosphor icons. Demo artwork only: pass your own through the
 * `illustration` slot of `PromoCard` when a product image exists.
 */
export function PromoArtwork({ primary = "Project plan", secondary = "Delivered" }: { primary?: string; secondary?: string }) {
  return (
    <div className="ds-artwork" role="img" aria-label={`Illustration of a phone showing ${primary.toLowerCase()} and ${secondary.toLowerCase()}`}>
      <div className="ds-artwork__device" aria-hidden="true">
        <span className="ds-artwork__bar" />
        <div className="ds-artwork__card"><Icon name="folder" size={18} /><span><i /><i /></span></div>
        <div className="ds-artwork__card"><Icon name="target" size={18} /><span><i /><i /></span></div>
        <div className="ds-artwork__card"><Icon name="check-circle" size={18} /><span><i /><i /></span></div>
      </div>
      <span className="ds-artwork__chip ds-artwork__chip--a" aria-hidden="true"><Icon name="bolt" size={16} />{primary}</span>
      <span className="ds-artwork__chip ds-artwork__chip--b" aria-hidden="true"><Icon name="check-circle" size={16} />{secondary}</span>
    </div>
  );
}

/** Connected service rows, each with an on/off switch. A monogram stands in for a brand mark. */
export function ConnectedAccounts({ accounts, onChange, notice, label = "Connected accounts" }: {
  accounts: readonly { id: string; name: string; description: string; monogram: string; connected: boolean }[];
  onChange: (id: string, connected: boolean) => void; notice?: ReactNode; label?: string;
}) {
  return (
    <section className="ds-accounts" aria-label={label}>
      <h2>{label}</h2>
      {notice && <p className="ds-accounts__notice"><Icon name="check-circle" size={16} />{notice}</p>}
      <ul>
        {accounts.map(account => (
          <li key={account.id}>
            <span className="ds-accounts__mark" aria-hidden="true">{account.monogram}</span>
            <div><strong id={`acc-${account.id}`}>{account.name}</strong><p>{account.description}</p></div>
            <Switch checked={account.connected} label={`${account.name} connected`} onChange={next => onChange(account.id, next)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Product delivery list: thumbnail, name, recipient, status and a row menu. */
export function DeliveryList({ items, label = "Product delivery", menu, empty = "No deliveries yet." }: {
  items: readonly { id: string; name: string; recipient: string; status: { label: string; tone: Tone }; image?: string }[];
  label?: string; menu?: (item: { id: string; name: string }) => readonly ActionMenuItem[]; empty?: string;
}) {
  return (
    <section className="ds-delivery" aria-label={label}>
      <header><h2>{label}</h2></header>
      {items.length === 0 ? <p className="ds-rail__empty">{empty}</p> : <ul>
        {items.map(item => (
          <li key={item.id}>
            <span className="ds-delivery__thumb" aria-hidden="true">{item.image ? <img src={item.image} alt="" /> : <Icon name="assets" size={20} />}</span>
            <div><strong>{item.name}</strong><p>To: {item.recipient}</p></div>
            <StatusChip tone={item.status.tone}>{item.status.label}</StatusChip>
            {menu && <ActionMenu label={`Actions for ${item.name}`} items={menu(item)}><Icon name="more" size={18} /></ActionMenu>}
          </li>
        ))}
      </ul>}
    </section>
  );
}

/** Latest files: name, size, date, owner and a download link. */
export function FileList({ files, label = "Latest files", empty = "No files yet. Upload one to get started." }: {
  files: readonly { id: string; name: string; size: string; date: string; owner: string; href: string; kind?: IconName }[]; label?: string; empty?: string;
}) {
  return (
    <section className="ds-files" aria-label={label}>
      <h2>{label}</h2>
      {files.length === 0 ? <p className="ds-rail__empty">{empty}</p> : <ul>
        {files.map(file => (
          <li key={file.id}>
            <Icon name={file.kind ?? "requests"} size={18} />
            <div><strong>{file.name}</strong><p>{file.size} · {file.date} · {file.owner}</p></div>
            <a className="ds-files__download" href={file.href} download aria-label={`Download ${file.name}`}><Icon name="download" size={16} /></a>
          </li>
        ))}
      </ul>}
    </section>
  );
}

/** Upload drop zone with a button that opens the file picker. Uses `UploadDropzone`, so limits and errors match the rest of the system. */
export function FileUploadCard({ label = "Upload files", accept = "*/*", maxFiles = 5, onChange, onUpload }: {
  label?: string; accept?: string; maxFiles?: number; onChange?: (files: File[]) => void;
  /** Called with the chosen files when the Upload button is pressed. The design system does not send files itself. */
  onUpload?: (files: File[]) => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  return (
    <section className="ds-upload-card" aria-label={label}>
      <UploadDropzone label="Files to upload" accept={accept} maxFiles={maxFiles} prompt="Drop files here or choose files" help="Up to 5 files. Nothing is sent until you choose Upload."
        value={files} onChange={next => { setFiles(next); onChange?.(next); }} />
      <div className="ds-upload-card__actions">
        <Button variant="secondary" size="small" type="button" disabled={files.length === 0} onClick={() => onUpload?.(files)}>Upload {files.length > 0 ? `${files.length} file${files.length === 1 ? "" : "s"}` : ""}</Button>
      </div>
    </section>
  );
}

/** Week strip with a list of the selected day's events. Days are a shadcn/Radix ToggleGroup (one checked at a time). */
export function DatedActivity({ days, selected, onSelect, events, label = "What's on the road" }: {
  days: readonly { key: string; weekday: string; day: number; hasEvents?: boolean }[]; selected: string; onSelect: (key: string) => void;
  events: readonly { id: string; dayKey: string; title: string; time: string; person?: Person }[]; label?: string;
}) {
  const today = events.filter(event => event.dayKey === selected);
  return (
    <section className="ds-dated" aria-label={label}>
      <h2>{label}</h2>
      <ToggleGroup type="single" className="ds-dated__week" aria-label="Choose a day" value={selected} onValueChange={key => { if (key) onSelect(key); }}>
        {days.map(day => (
          <ToggleGroupItem key={day.key} value={day.key} className="ds-dated__day">
            <span>{day.weekday}</span><b>{day.day}</b>{day.hasEvents && <i aria-hidden="true" />}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      {today.length === 0
        ? <p className="ds-dated__empty">Nothing planned for this day.</p>
        : <ol>{today.map(event => (
          <li key={event.id}>
            {event.person && <AvatarGroup people={[event.person]} max={1} />}
            <div><strong>{event.title}</strong><time>{event.time}</time></div>
          </li>
        ))}</ol>}
    </section>
  );
}

/** One count in a `StatBand`. `onSelect` makes the band a row of toggle buttons (`selected` sets `aria-pressed`), for example a count that opens its list. */
export type StatBandItem = { label: string; value: string; tone?: ChartTone; onSelect?: () => void; selected?: boolean };
/** Strip of counts with a tinted background, for example sign-in totals. With `onSelect` on the items, each count is a button; `label` names the group. */
export function StatBand({ items, label }: { items: readonly StatBandItem[]; label?: string }) {
  if (items.some(item => item.onSelect)) return (
    <div className="ds-stat-band ds-stat-band--select" role="group" aria-label={label}>
      {items.map(item => (
        <button key={item.label} type="button" data-tone={item.tone} aria-pressed={!!item.selected} onClick={item.onSelect} disabled={!item.onSelect}>
          <span className="ds-stat-band__label">{item.label}</span><strong className="ds-stat-band__value">{item.value}</strong>
        </button>
      ))}
    </div>
  );
  return (
    <dl className="ds-stat-band">
      {items.map(item => <div key={item.label} data-tone={item.tone}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}
    </dl>
  );
}

/** Page grid: a main column and a right rail. The rail moves under the main column below 1180 px. */
export function DashboardLayout({ main, rail }: { main: ReactNode; rail?: ReactNode }) {
  return (
    <div className={cx("ds-layout", !!rail && "has-rail")}>
      <div className="ds-layout__main">{main}</div>
      {rail}
    </div>
  );
}

/** Responsive grid of cards: each column is at least `min` px wide, so cards reflow without breakpoints in the caller. */
export function CardGrid({ children, min = 260 }: { children: ReactNode; min?: number }) {
  return <div className="ds-card-grid" style={{ ["--card-min" as string]: `${min}px` }}>{children}</div>;
}
