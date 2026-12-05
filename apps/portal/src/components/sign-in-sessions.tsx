"use client";
import { useEffect, useState } from "react";
import { Card, Dropdown, Icon, RecordDataTable, SectionCard, ToneChip } from "@fxp/design-system";
import type { DataTableColumn } from "@fxp/design-system";
import { failureMessage } from "@/lib/http";
import { relativeSignInTime, SIGN_IN_PAGE_SIZE, SIGN_IN_RANGES } from "@/lib/sign-in-sessions";
import type { SignInRange, SignInRecord } from "@/lib/sign-in-sessions";

export function SignInSessions({ sectionValue }: { sectionValue?: string } = {}) {
  const [range, setRange] = useState<SignInRange>("1h"), [page, setPage] = useState(1), [pageSize, setPageSize] = useState(SIGN_IN_PAGE_SIZE), [retry, setRetry] = useState(0);
  const [data, setData] = useState<{ rows: SignInRecord[]; total: number }>({ rows: [], total: 0 });
  const [loading, setLoading] = useState(true), [error, setError] = useState(""), [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(timer); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError("");
    (async () => {
      try {
        const response = await fetch(`/api/sign-in-sessions?range=${range}&page=${page}&pageSize=${pageSize}`, { signal: controller.signal });
        if (!response.ok) throw new Error(await failureMessage(response, "Sign-in history could not be loaded."));
        const result = await response.json() as typeof data;
        if (!controller.signal.aborted) { setData(result); setNow(Date.now()); }
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Sign-in history could not be loaded.");
      } finally { if (!controller.signal.aborted) setLoading(false); }
    })();
    return () => controller.abort();
  }, [range, page, pageSize, retry]);
  const columns: DataTableColumn<SignInRecord>[] = [
    { key: "location", header: "Location", render: row => row.location },
    { key: "device", header: "Device", render: row => row.device },
    { key: "ip", header: "IP Address", render: row => row.ip_address },
    { key: "time", header: "Time", render: row => <span className="ds-table-date"><Icon name="clock" size={16} /><time dateTime={row.created_at} title={new Date(row.created_at).toLocaleString()}>{relativeSignInTime(row.created_at, now)}</time></span> },
    { key: "status", header: "Status", render: row => <span className="ds-table-status sign-in-status" data-status={row.status}>{row.status === "success" ? "Success" : "Failure"}</span> },
  ];

  const rangeSelect = (
    <Dropdown
      className="sign-in-range"
      aria-label="Sign-in time range"
      value={range}
      options={Object.entries(SIGN_IN_RANGES).map(([value, label]) => ({ value, label }))}
      onChange={value => { setRange(value as SignInRange); setPage(1); }}
    />
  );

  const table = (
    <RecordDataTable
      label="Sign in Sessions"
      columns={columns}
      rows={data.rows}
      rowKey={row => row.id}
      page={page}
      pages={Math.max(1, Math.ceil(data.total / pageSize))}
      total={data.total}
      pageSize={pageSize}
      onPageSizeChange={size => { setPageSize(size); setPage(1); }}
      recordNoun={["attempt", "attempts"]}
      onPageChange={setPage}
      loading={loading}
      error={error}
      onRetry={() => setRetry(value => value + 1)}
      emptyMessage="No sign-in attempts in this period."
    />
  );

  if (sectionValue) {
    const badge = <ToneChip tone="neutral" mono>{data.total} {data.total === 1 ? "attempt" : "attempts"}</ToneChip>;
    return (
      <SectionCard
        id="settings-sessions"
        value={sectionValue}
        className="sign-in-card"
        title="Sign in Sessions"
        badge={badge}
        description="Recent portal sign-in attempts and IP logs."
      >
        <div className="settings-sessions__bar">{rangeSelect}</div>
        {table}
      </SectionCard>
    );
  }

  return (
    <Card className="users-table-card sign-in-card">
      <div className="sign-in-heading">
        <h2>Sign in Sessions</h2>
        {rangeSelect}
      </div>
      {table}
    </Card>
  );
}
