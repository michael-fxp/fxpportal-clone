"use client";
import { useRouter } from "next/navigation";
import { Button, Card, RecordDataTable } from "@fxp/design-system";
import type { Manual } from "@/data/manual/types";

/**
 * The User Manual page (plans 0101 and 0103): a table of the manuals. A click on the row or on Open, or Enter on the row, goes to the page of the manual at `/manual/<id>`.
 * Back returns to the table.
 */
export function ManualIndex({ manuals }: { manuals: readonly Manual[] }) {
  const router = useRouter();
  const open = (id: string) => router.push(`/manual/${encodeURIComponent(id)}`);
  return (
    <div className="admin-grid">
      <h1>User Manual</h1>
      <Card>
        <RecordDataTable label="Manuals" rows={[...manuals]} rowKey={row => row.id} pageSize={manuals.length || 1} onPageSizeChange={() => {}} pageSizeOptions={[manuals.length || 1]}
          recordNoun={["manual", "manuals"]} onRowClick={row => open(row.id)} rowLabel={row => `Open ${row.title}`}
          columns={[
            { key: "title", header: "Feature", render: row => <strong>{row.title}</strong> },
            { key: "summary", header: "Summary", render: row => <span className="manual-summary">{row.summary}</span> },
            { key: "lastChecked", header: "Last checked", render: row => row.lastChecked },
          ]}
          rowActions={row => <Button type="button" variant="secondary" size="small" icon="book" aria-label={`Open ${row.title} manual`} onClick={() => open(row.id)}>Open</Button>} />
      </Card>
    </div>
  );
}
