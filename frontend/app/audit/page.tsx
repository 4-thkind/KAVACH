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
    <div className="pb-14">
      <PageHeader
        eyebrow="Accountability"
        title="Audit trail"
        lede={
          <>
            Every risk and money decision is written twice — to an append-only
            <code className="mx-1 rounded bg-raised px-1 py-0.5 font-mono text-[11px] text-ink">audit/audit.jsonl</code>
            hash chain and to a queryable table. Each record carries the exact feature
            vector, the reasons, the policy version, the model version and the actor, so a
            decision stays reconstructable long after the model is retrained.
          </>
        }
        right={
          <a
            href={`${API}/audit/export`}
            className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-line bg-raised px-3.5 text-[12.5px] text-muted hover:text-ink"
          >
            <Download size={13} /> Export JSONL
          </a>
        }
      />

      <div className="space-y-4 px-7 pt-6">
        {error ? <ErrorBox message={error} /> : null}

        <div className="grid gap-3 md:grid-cols-3">
          <Card className={cn("p-4", data?.chain.ok ? "border-allow/30" : "border-block/40")}>
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className={data?.chain.ok ? "text-allow" : "text-block"} />
              <span className="text-[12.5px] font-semibold text-ink">
                {data?.chain.ok ? "Hash chain intact" : "Chain broken"}
              </span>
            </div>
            <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
              {data?.chain.records ?? 0} chained records verified end to end. Each line
              embeds a hash of the previous line, so a deleted or edited entry shows up as
              a break — {data?.chain.broken_at ?? "none found"}.
            </p>
          </Card>
          <Card className="p-4">
            <div className="text-[10.5px] uppercase tracking-widest text-faint">Records</div>
            <div className="num mt-1.5 text-[26px] font-semibold leading-none text-ink">
              {data?.count ?? 0}
            </div>
            <p className="mt-1.5 text-[11px] text-muted">
              score · money_action · verify · override · ring_action · evidence
            </p>
          </Card>
          <Card className="p-4">
            <div className="text-[10.5px] uppercase tracking-widest text-faint">Human overrides</div>
            <div className="num mt-1.5 text-[26px] font-semibold leading-none text-verified">
              {overrides.length}
            </div>
            <p className="mt-1.5 text-[11px] text-muted">
              {overrides.length
                ? `Latest: ${overrides[0].order_id} by ${overrides[0].overridden_by}`
                : "No overrides recorded yet"}
            </p>
          </Card>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Select value={event} onChange={(e) => setEvent(e.target.value)}>
            {EVENTS.map((e) => <option key={e.v} value={e.v}>{e.label}</option>)}
          </Select>
          <Input
            className="w-80"
            placeholder="Search order id, reason, reviewer, audit id…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <span className="text-[11.5px] text-faint">{rows.length} records</span>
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
                    <td className="num text-[11px] text-muted">{r.audit_id}</td>
                    <td className="num text-[11px] text-muted">{ts(r.ts)}</td>
                    <td className="num text-[11.5px]">{r.order_id}</td>
                    <td>
                      <span className={cn(
                        "rounded border px-1.5 py-0.5 text-[10px]",
                        r.event === "override" ? "border-verified/40 bg-verified/10 text-verified"
                          : r.event === "money_action" ? "border-accent/35 bg-accent/10 text-accent"
                          : "border-line bg-raised text-muted"
                      )}>
                        {r.event}
                      </span>
                    </td>
                    <td><DecisionBadge decision={r.decision} size="sm" /></td>
                    <td className="max-w-0">
                      <span className="block truncate text-[11.5px] text-muted">
                        {r.reasons?.join(" · ")}
                      </span>
                    </td>
                    <td className="num text-[11px] text-faint">{r.policy_version}</td>
                    <td className="text-[11px]">
                      {r.overridden_by
                        ? <span className="text-verified">👤 {r.overridden_by}</span>
                        : <span className="text-faint">{r.actor}</span>}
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
        <span className="flex items-center gap-2.5">
          <span className="font-mono">{record.audit_id}</span>
          <DecisionBadge decision={record.decision} size="sm" />
        </span>
      }
      subtitle={`${record.event} · ${ts(record.ts)} · order ${record.order_id}`}
    >
      {record.overridden_by ? (
        <div className="mb-5 rounded-lg border border-verified/35 bg-verified/[0.07] p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-widest text-verified">
            Human override recorded
          </div>
          <p className="mt-1.5 text-[12px] leading-relaxed text-ink">
            <strong>{record.overridden_by}</strong> {record.override_reason}
          </p>
          <p className="mt-1.5 text-[10.5px] text-faint">
            The superseded record was never edited — this decision was appended above it.
          </p>
        </div>
      ) : null}

      <Section title="Reasons">
        <ul className="space-y-1.5">
          {(record.reasons ?? []).map((r, i) => (
            <li key={i} className="flex gap-2.5 rounded-lg border border-line-soft bg-raised/40 px-3 py-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span className="text-[11.5px] leading-relaxed text-ink">{r}</span>
            </li>
          ))}
        </ul>
      </Section>

      {record.signals?.length ? (
        <Section title="Signals at decision time">
          <div className="flex flex-wrap gap-1.5">
            {record.signals.map((s, i) => <SignalChip key={i} signal={s} />)}
          </div>
        </Section>
      ) : null}

      <Section title="Provenance">
        <Card className="px-3.5 py-1">
          <KV k="Order" v={
            <Link href={`/batch`} className="text-accent hover:underline">{record.order_id}</Link>
          } />
          <KV k="Event" v={record.event} />
          <KV k="Actor" v={record.actor} />
          <KV k="Policy version" v={record.policy_version} mono />
          <KV k="Model version" v={record.model_version} mono />
          <KV k="Input hash" v={<span className="text-[10.5px]">{record.input_hash ?? "—"}</span>} mono />
          {record.evidence_path ? <KV k="Evidence" v={record.evidence_path} mono /> : null}
        </Card>
      </Section>

      {feats.length ? (
        <Section title={`Feature vector (${feats.length} features, exactly as scored)`}>
          <Card className="px-3.5 py-1">
            {feats.map(([k, v]) => <KV key={k} k={k} v={String(v)} mono />)}
          </Card>
        </Section>
      ) : null}

      {Object.keys(record.detail ?? {}).length ? (
        <Section title="Detail">
          <pre className="overflow-x-auto rounded-lg border border-line-soft bg-raised/40 p-3 font-mono text-[10.5px] leading-relaxed text-muted">
            {JSON.stringify(record.detail, null, 2)}
          </pre>
        </Section>
      ) : null}

      <p className="mt-4 flex items-start gap-2 text-[10.5px] leading-relaxed text-faint">
        <Link2 size={12} className="mt-0.5 shrink-0" />
        This record embeds a hash of the line before it in audit.jsonl. Reconstructing the
        decision needs nothing but this record — not the model.
      </p>
    </Drawer>
  );
}
