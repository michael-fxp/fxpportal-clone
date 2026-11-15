"use client";
import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button, Card, ManualSteps, Modal, RecordDataTable } from "@fxp/design-system";
import type { Manual } from "@/data/manual/types";

/**
 * The User Manual page (plan 0101): a table of the manuals and, for the one named in `?open=<id>`, a modal with its steps. A click on the row or on Open, or Enter on the row,
 * adds `?open=<id>` to the history, so Back closes the modal and the link can be shared. Close (Escape, the close button, the backdrop) removes `?open` and puts the focus
 * back on the row. An unknown id shows the table with no modal.
 */
export function ManualIndex({ manuals }: { manuals: readonly Manual[] }) {
  const router = useRouter(), pathname = usePathname(), params = useSearchParams();
  const openId = params.get("open"), manual = manuals.find(item => item.id === openId);
  const pushed = useRef(false), last = useRef<string | null>(null), table = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (manual) { last.current = manual.id; return; }
    if (!last.current) return;
    const title = manuals.find(item => item.id === last.current)?.title;
    last.current = null;
    if (title) table.current?.querySelector<HTMLElement>(`tr[aria-label="${CSS.escape(`Open ${title}`)}"]`)?.focus();
  }, [manual, manuals]);

  const open = (id: string) => { pushed.current = true; router.push(`${pathname}?open=${encodeURIComponent(id)}`, { scroll: false }); };
  const close = () => {
    if (pushed.current) { pushed.current = false; router.back(); }
    else router.replace(pathname, { scroll: false });
  };

  return (
    <div className="admin-grid">
      <h1>User Manual</h1>
      <Card>
        <div ref={table}>
          <RecordDataTable label="Manuals" rows={[...manuals]} rowKey={row => row.id} pageSize={manuals.length || 1} onPageSizeChange={() => {}} pageSizeOptions={[manuals.length || 1]}
            recordNoun={["manual", "manuals"]} onRowClick={row => open(row.id)} rowLabel={row => `Open ${row.title}`}
            columns={[
              { key: "title", header: "Feature", render: row => <strong>{row.title}</strong> },
              { key: "summary", header: "Summary", render: row => <span className="manual-summary">{row.summary}</span> },
              { key: "lastChecked", header: "Last checked", render: row => row.lastChecked },
            ]}
            rowActions={row => <Button type="button" variant="secondary" size="small" icon="book" aria-label={`Open ${row.title} manual`} onClick={() => open(row.id)}>Open</Button>} />
        </div>
      </Card>
      {manual && (
        <Modal open size="lg" title={manual.title} description={<>{manual.summary} Last checked: {manual.lastChecked}.</>} onClose={close}>
          <ManualSteps steps={manual.sections} />
        </Modal>
      )}
    </div>
  );
}
