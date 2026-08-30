"use client";

import { Download, Link2, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { PageHeader } from "@/components/page-header";
import {
  Card, CardHeader, DecisionBadge, Drawer, Empty, ErrorBox, Input, KV, Section,
  Select, SignalChip, Spinner, cn, ts,
} from "@/components/ui";
import { API, useApi, type AuditRecord } from "@/lib/api";

const EVENTS = [
  { v: "", label: "All events" },
  { v: "score", label: "score" },
  { v: "override", label: "override" },
  { v: "verify_request", label: "verify_request" },
  { v: "verify_confirm", label: "verify_confirm" },
  { v: "money_action", label: "money_action" },
  { v: "ring_action", label: "ring_action" },
  { v: "evidence", label: "evidence" },
  { v: "policy_update", label: "policy_update" },
];

export default function AuditPage() {
  const [event, setEvent] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<AuditRecord | null>(null);

  const { data, error, loading } = useApi<{
    count: number;
    records: AuditRecord[];
    chain: { ok: boolean; records: number; lines: number; broken_at: string | null };
  }>(`/audit?limit=1500${event ? `&event=${event}` : ""}`, [event]);

  const rows = useMemo(() => {
    const r = data?.records ?? [];
    if (!q.trim()) return r;
    const s = q.toLowerCase();
    return r.filter((x) =>
      JSON.stringify(x).toLowerCase().includes(s)
    );
  }, [data, q]);

  const overrides = (data?.records ?? []).filter((r) => r.event === "override");

  return (
    <div>
      <PageHeader
        eyebrow="Accountability"
        title="Audit trail"
        lede={
          <>
            Every risk and money decision is written twice — to an append-only
            <code className="mx-1.5 rounded bg-soft px-1.5 py-0.5 font-mono text-[15px] text-ink">audit/audit.jsonl</code>
            hash chain and to a queryable table. Each record carries the exact feature
            vector, the reasons, the policy version, the model version and the actor.
          </>
        }
        right={
          <a
            href={`${API}/audit/export`}
            className="inline-flex h-10 items-center gap-2 rounded-pill bg-soft px-4 text-[16px] font-medium leading-5 text-ink transition-colors hover:bg-line"
          >
            <Download size={15} /> Export JSONL
          </a>
        }
      />

      <div className="shell space-y-6 py-12">
        {error ? <ErrorBox message={error} /> : null}

        <div className="grid gap-6 md:grid-cols-3">
          <div className={cn(
            "rounded-xl p-6",
            data?.chain.ok ? "bg-ink text-white" : "border border-line bg-surface"
          )}>
            <div className="flex items-center gap-2.5">
              <ShieldCheck size={18} />
              <span className="text-[16px] font-medium leading-5">
                {data?.chain.ok ? "Hash chain intact" : "Chain broken"}
              </span>
            </div>
            <p className={cn("mt-3 text-[14px] leading-5",
                             data?.chain.ok ? "text-[#afafaf]" : "text-muted")}>
              {data?.chain.records ?? 0} chained records verified end to end. Each line
              embeds a hash of the previous line, so a deleted or edited entry shows up as
              a break — {data?.chain.broken_at ?? "none found"}.
            </p>
          </div>
          <Card className="p-6">
            <div className="text-[14px] leading-5 text-muted">Records</div>
            <div className="num mt-4 text-[32px] font-bold leading-10 text-ink">
              {data?.count ?? 0}
            </div>
            <p className="mt-3 text-[14px] leading-5 text-muted">
              score · money_action · verify · override · ring_action · evidence
            </p>
          </Card>
          <Card className="p-6">
            <div className="text-[14px] leading-5 text-muted">Human overrides</div>
            <div className="num mt-4 text-[32px] font-bold leading-10 text-ink">
              {overrides.length}
            </div>
            <p className="mt-3 text-[14px] leading-5 text-muted">
              {overrides.length
                ? `Latest: ${overrides[0].order_id} by ${overrides[0].overridden_by}`
                : "No overrides recorded yet"}
            </p>
          </Card>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Select value={event} onChange={(e) => setEvent(e.target.value)}>
            {EVENTS.map((e) => <option key={e.v} value={e.v}>{e.label}</option>)}
          </Select>
          <Input
            className="w-80"
            placeholder="Search order id, reason, reviewer, audit id…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <span className="text-[14px] leading-5 text-muted">{rows.length} records</span>
        </div>

        <Card className="overflow-hidden">
          <div className="max-h-[calc(100vh-380px)] overflow-auto">
            <table className="dt">
              <thead>
                <tr>
                  <th className="w-[110px]">Audit ID</th>
                  <th className="w-[118px]">Timestamp</th>
                  <th className="w-[116px]">Order</th>
                  <th className="w-[116px]">Event</th>
                  <th className="w-[108px]">Decision</th>
                  <th>Reasons</th>
                  <th className="w-[74px]">Policy</th>
                  <th className="w-[132px]">Actor</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.audit_id} className="cursor-pointer" onClick={() => setOpen(r)}>
                    <td className="num text-[13px] text-muted">{r.audit_id}</td>
                    <td className="num text-[13px] text-muted">{ts(r.ts)}</td>
                    <td className="num">{r.order_id}</td>
                    <td>
                      <span className={cn(
                        "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[13px] leading-4",
                        r.event === "override" ? "bg-ink font-medium text-white"
                          : r.event === "money_action" ? "bg-soft font-medium text-ink"
                          : "bg-soft text-muted"
                      )}>
                        {r.event}
                      </span>
                    </td>
                    <td><DecisionBadge decision={r.decision} size="sm" /></td>
                    <td className="max-w-0">
                      <span className="block truncate text-[13px] text-muted">
                        {r.reasons?.join(" · ")}
                      </span>
                    </td>
                    <td className="num text-[13px] text-faint">{r.policy_version}</td>
                    <td className="text-[13px]">
                      {r.overridden_by
                        ? <span className="font-medium text-ink">{r.overridden_by}</span>
                        : <span className="text-muted">{r.actor}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {loading ? <Spinner label="Loading audit trail" /> : null}
            {!loading && !rows.length ? <Empty>No audit records match.</Empty> : null}
          </div>
        </Card>
      </div>

      <RecordDrawer record={open} onClose={() => setOpen(null)} />
    </div>
  );
}

function RecordDrawer({ record, onClose }: { record: AuditRecord | null; onClose: () => void }) {
  if (!record) return null;
  const feats = Object.entries(record.features ?? {});
  return (
    <Drawer
      open={record !== null}
      onClose={onClose}
      width={640}
      title={
        <span className="flex items-center gap-3">
          <span className="font-mono">{record.audit_id}</span>
          <DecisionBadge decision={record.decision} size="sm" />
        </span>
      }
      subtitle={`${record.event} · ${ts(record.ts)} · order ${record.order_id}`}
    >
      {record.overridden_by ? (
        <div className="mb-8 rounded-xl bg-ink p-6 text-white">
          <div className="text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-[#afafaf]">
            Human override recorded
          </div>
          <p className="mt-3 text-[16px] leading-6">
            <strong className="font-medium">{record.overridden_by}</strong>{" "}
            {record.override_reason}
          </p>
          <p className="mt-3 text-[13px] leading-5 text-[#afafaf]">
            The superseded record was never edited — this decision was appended above it.
          </p>
        </div>
      ) : null}

      <Section title="Reasons">
        <ul className="space-y-2">
          {(record.reasons ?? []).map((r, i) => (
            <li key={i} className="flex gap-3 rounded-xl bg-soft px-4 py-3">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-pill bg-ink" />
              <span className="text-[14px] leading-5 text-ink">{r}</span>
            </li>
          ))}
        </ul>
      </Section>

      {record.signals?.length ? (
        <Section title="Signals at decision time">
          <div className="flex flex-wrap gap-2">
            {record.signals.map((s, i) => <SignalChip key={i} signal={s} />)}
          </div>
        </Section>
      ) : null}

      <Section title="Provenance">
        <Card className="px-5 py-2">
          <KV k="Order" v={
            <Link href={`/batch`} className="font-medium text-ink underline underline-offset-4">
              {record.order_id}
            </Link>
          } />
          <KV k="Event" v={record.event} />
          <KV k="Actor" v={record.actor} />
          <KV k="Policy version" v={record.policy_version} mono />
          <KV k="Model version" v={record.model_version} mono />
          <KV k="Input hash" v={<span className="text-[13px]">{record.input_hash ?? "—"}</span>} mono />
          {record.evidence_path ? <KV k="Evidence" v={record.evidence_path} mono /> : null}
        </Card>
      </Section>

      {feats.length ? (
        <Section title={`Feature vector (${feats.length} features, exactly as scored)`}>
          <Card className="px-5 py-2">
            {feats.map(([k, v]) => <KV key={k} k={k} v={String(v)} mono />)}
          </Card>
        </Section>
      ) : null}

      {Object.keys(record.detail ?? {}).length ? (
        <Section title="Detail">
          <pre className="overflow-x-auto rounded-xl bg-soft p-4 font-mono text-[13px] leading-5 text-ink">
            {JSON.stringify(record.detail, null, 2)}
          </pre>
        </Section>
      ) : null}

      <p className="mt-6 flex items-start gap-2.5 text-[13px] leading-5 text-muted">
        <Link2 size={14} className="mt-0.5 shrink-0" />
        This record embeds a hash of the line before it in audit.jsonl. Reconstructing the
        decision needs nothing but this record — not the model.
      </p>
    </Drawer>
  );
}
