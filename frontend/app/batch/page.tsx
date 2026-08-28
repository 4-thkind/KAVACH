"use client";

import {
  ArrowDown, ArrowUp, Download, FileText, Play, Upload,
} from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";

import { OrderDrawer } from "@/components/order-drawer";
import { PageHeader } from "@/components/page-header";
import {
  Button, Card, CardHeader, DECISION_META, DecisionBadge, Empty, ErrorBox, Input,
  RiskMeter, Select, Spinner, TestModeBadge, Why, cn, inr, pct, ts,
} from "@/components/ui";
import { API, post, postForm, useApi, type Decision, type ScoredOrder } from "@/lib/api";

type BatchOut = {
  count: number;
  source: string;
  scored_at: string;
  decision_counts: Record<string, number>;
  results: ScoredOrder[];
  rings: { ring_id: string; size: number; ring_score: number }[];
};

type SortKey = "risk_score" | "return_prob" | "order_value" | "created_at" | "order_id";

const FILTERS: { key: string; label: string }[] = [
  { key: "all", label: "All" },
  { key: "friction", label: "Any friction" },
  { key: "review", label: "Review" },
  { key: "hold_for_verification", label: "Held" },
  { key: "block", label: "Blocked" },
  { key: "ring", label: "Ring linked" },
  { key: "chargeback", label: "Charged back" },
];

export default function BatchPage() {
  const seeded = useApi<{ count: number; orders: ScoredOrder[] }>("/orders");
  const [batch, setBatch] = useState<BatchOut | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [dataset, setDataset] = useState("heldout");
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<SortKey>("risk_score");
  const [asc, setAsc] = useState(false);
  const [selected, setSelected] = useState<ScoredOrder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const rows = batch?.results ?? seeded.data?.orders ?? [];
  const sourceLabel = batch
    ? batch.source
    : `database · ${seeded.data?.count ?? 0} seeded orders`;

  const runBatch = useCallback(async (ds: string) => {
    setBusy(true); setNote(null);
    try {
      const out = await post<BatchOut>(`/score/batch?dataset=${ds}&persist=true`);
      setBatch(out);
      setNote({
        ok: true,
        text: `Scored ${out.count} orders from ${out.source} — ${out.rings.length} ring(s) detected. Every row wrote an audit record.`,
      });
      seeded.reload();
    } catch (e) {
      setNote({ ok: false, text: String((e as Error).message) });
    } finally { setBusy(false); }
  }, [seeded]);

  async function upload(file: File) {
    setBusy(true); setNote(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const out = await postForm<BatchOut>("/score/batch", fd);
      setBatch(out);
      setNote({ ok: true, text: `Scored ${out.count} uploaded orders from ${file.name}.` });
      seeded.reload();
    } catch (e) {
      setNote({ ok: false, text: String((e as Error).message) });
    } finally { setBusy(false); }
  }

  async function bulkEvidence() {
    const targets = rows.filter((r) => r.label_chargeback === 1).slice(0, 12);
    if (!targets.length) { setNote({ ok: false, text: "No charged-back orders in this view." }); return; }
    setBusy(true);
    let n = 0;
    for (const t of targets) {
      try { await post(`/evidence/${t.order_id}`); n++; } catch { /* keep going */ }
    }
    setBusy(false);
    setNote({ ok: true, text: `Generated ${n} chargeback evidence packet(s) into evidence/. Open one from any row.` });
  }

  const shown = useMemo(() => {
    let out = rows.filter((r) => {
      if (filter === "friction") return r.decision && r.decision !== "allow";
      if (filter === "ring") return r.is_ring;
      if (filter === "chargeback") return r.label_chargeback === 1;
      if (filter !== "all") return r.decision === filter;
      return true;
    });
    if (q.trim()) {
      const s = q.toLowerCase();
      out = out.filter((r) =>
        [r.order_id, r.city_state, r.pincode, r.payment_method, r.ring_id, r.customer_id,
         ...(r.reasons ?? [])].join(" ").toLowerCase().includes(s)
      );
    }
    return [...out].sort((a, b) => {
      const va = a[sort] ?? 0, vb = b[sort] ?? 0;
      const c = va < vb ? -1 : va > vb ? 1 : 0;
      return asc ? c : -c;
    });
  }, [rows, filter, q, sort, asc]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { allow: 0, review: 0, hold_for_verification: 0, block: 0 };
    for (const r of rows) if (r.decision) c[r.decision]++;
    return c;
  }, [rows]);

  return (
    <div className="pb-14">
      <PageHeader
        eyebrow="Detector"
        title="Batch scoring console"
        lede={
          <>
            Score the 80-row held-out set (the exact rows behind every number on the
            Metrics page), the 320-row training stream, or upload your own CSV. Ring
            detection runs across the whole cohort, so linked orders surface together.
          </>
        }
        right={<TestModeBadge />}
      />

      <div className="space-y-4 px-7 pt-6">
        {seeded.error ? <ErrorBox message={seeded.error} /> : null}

        {/* ------------------------------------------------------- controls ---- */}
        <Card>
          <CardHeader
            title="Run a scoring batch"
            hint={`Current view: ${sourceLabel}`}
            right={
              <div className="flex items-center gap-2">
                {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                  <span key={d} className="flex items-center gap-1.5 text-[11px] text-muted">
                    <span className={cn("h-1.5 w-1.5 rounded-full", DECISION_META[d].dot)} />
                    <span className="num">{counts[d]}</span>
                  </span>
                ))}
              </div>
            }
          />
          <div className="flex flex-wrap items-center gap-2 px-5 py-3.5">
            <Select value={dataset} onChange={(e) => setDataset(e.target.value)}>
              <option value="heldout">Held-out set (80 rows · never trained on)</option>
              <option value="train">Training set (320 rows)</option>
              <option value="all">Full stream (400 rows)</option>
              <option value="db">Everything currently in the database</option>
            </Select>
            <Button disabled={busy} onClick={() => runBatch(dataset)}>
              <Play size={13} /> {busy ? "Scoring…" : "Score batch"}
            </Button>
            <span className="mx-1 h-5 w-px bg-line" />
            <input
              ref={fileRef}
              type="file"
              accept=".csv"
              className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ""; }}
            />
            <Button variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
              <Upload size={13} /> Upload CSV
            </Button>
            <Button variant="outline" disabled={busy} onClick={bulkEvidence}>
              <FileText size={13} /> Generate chargeback evidence
            </Button>
            <a
              href={`${API}/audit/export`}
              className="inline-flex h-8.5 items-center gap-1.5 rounded-lg border border-line bg-raised px-3.5 text-[12.5px] text-muted hover:text-ink"
            >
              <Download size={13} /> Audit JSONL
            </a>
            {batch ? (
              <Button variant="ghost" onClick={() => { setBatch(null); setNote(null); }}>
                Back to database view
              </Button>
            ) : null}
          </div>
          {note ? (
            <div className={cn(
              "border-t px-5 py-2.5 text-[11.5px]",
              note.ok ? "border-allow/25 bg-allow/[0.06] text-allow"
                      : "border-block/25 bg-block/[0.06] text-block"
            )}>
              {note.text}
            </div>
          ) : null}
          <p className="border-t border-line-soft px-5 py-2.5 text-[10.5px] leading-relaxed text-faint">
            CSV needs at minimum <code className="font-mono text-muted">order_id, order_value, payment_method</code>.
            Anything else you supply — phone, device_id, vpa, address_text, pincode, created_at,
            items, ship_distance_km — feeds more signals. Missing fields simply contribute nothing.
          </p>
        </Card>

        {/* ------------------------------------------------------- filters ----- */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <button
                key={f.key}
                onClick={() => setFilter(f.key)}
                className={cn(
                  "rounded-lg border px-2.5 py-1.5 text-[11.5px] transition-colors",
                  filter === f.key
                    ? "border-accent/50 bg-accent/12 text-ink"
                    : "border-line bg-surface text-muted hover:text-ink"
                )}
              >
                {f.label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-2">
            <Input
              className="w-64"
              placeholder="Search order, city, pincode, reason…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <span className="text-[11.5px] text-faint">{shown.length} rows</span>
          </div>
        </div>

        {/* ------------------------------------------------------- table ------- */}
        <Card className="overflow-hidden">
          <div className="max-h-[calc(100vh-330px)] overflow-auto">
            <table className="dt">
              <thead>
                <tr>
                  <Th k="order_id" {...{ sort, asc, setSort, setAsc }} className="w-[124px]">Order</Th>
                  <Th k="created_at" {...{ sort, asc, setSort, setAsc }} className="w-[112px]">Placed</Th>
                  <Th k="order_value" {...{ sort, asc, setSort, setAsc }} className="w-[104px]">Value</Th>
                  <th className="w-[104px]">Method</th>
                  <Th k="return_prob" {...{ sort, asc, setSort, setAsc }} className="w-[124px]">Return risk</Th>
                  <th className="w-[112px]">Ring</th>
                  <Th k="risk_score" {...{ sort, asc, setSort, setAsc }} className="w-[104px]">Risk</Th>
                  <th className="w-[104px]">Decision</th>
                  <th>Top reason</th>
                  <th className="w-[84px]"></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr
                    key={r.order_id}
                    className={cn("cursor-pointer", selected?.order_id === r.order_id && "is-selected")}
                    onClick={() => setSelected(r)}
                  >
                    <td className="num text-[11.5px] font-medium">
                      {r.order_id}
                      {r.label_chargeback === 1 ? (
                        <span className="ml-1.5 rounded bg-verified/15 px-1 py-px text-[9px] font-semibold text-verified">CB</span>
                      ) : null}
                    </td>
                    <td className="num text-[11px] text-muted">{ts(r.created_at)}</td>
                    <td className="num text-[11.5px]">{inr(r.order_value)}</td>
                    <td>
                      <span className={cn(
                        "rounded border px-1.5 py-0.5 text-[10px]",
                        r.payment_method === "COD"
                          ? "border-review/35 bg-review/10 text-review"
                          : "border-line bg-raised text-muted"
                      )}>
                        {r.payment_method}
                      </span>
                    </td>
                    <td><RiskMeter value={r.return_prob ?? 0} width={48} /></td>
                    <td>
                      {r.is_ring ? (
                        <Link
                          href={`/ring/${r.ring_id}`}
                          onClick={(e) => e.stopPropagation()}
                          className="num text-[11px] text-block hover:underline"
                        >
                          {r.ring_id} · {(r.ring_score ?? 0).toFixed(2)}
                        </Link>
                      ) : (
                        <span className="text-[11px] text-faint">—</span>
                      )}
                    </td>
                    <td><RiskMeter value={r.risk_score ?? 0} width={44} /></td>
                    <td>{r.decision ? <DecisionBadge decision={r.decision} size="sm" /> : <span className="text-[11px] text-faint">unscored</span>}</td>
                    <td className="max-w-0">
                      <span className="block truncate text-[11.5px] text-muted">{r.reasons?.[0] ?? "—"}</span>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <Why reasons={r.reasons ?? []} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {seeded.loading && !rows.length ? <Spinner label="Loading orders" /> : null}
            {!seeded.loading && !shown.length ? (
              <Empty>
                Nothing matches this filter. Try “All”, or run{" "}
                <code className="mx-1 font-mono text-ink">python scripts/seed_db.py</code>
              </Empty>
            ) : null}
          </div>
        </Card>

        <p className="text-[11px] leading-relaxed text-faint">
          Click any row for the full decision: exact feature vector, ranked model
          contributions, contributing signals, and the override / verify / evidence
          actions — each of which appends to the audit chain.
        </p>
      </div>

      <OrderDrawer
        order={selected}
        open={selected !== null}
        onClose={() => setSelected(null)}
        onChanged={() => seeded.reload()}
      />
    </div>
  );
}

function Th({ k, sort, asc, setSort, setAsc, children, className }: {
  k: SortKey; sort: SortKey; asc: boolean;
  setSort: (k: SortKey) => void; setAsc: (a: boolean) => void;
  children: React.ReactNode; className?: string;
}) {
  const active = sort === k;
  return (
    <th className={className}>
      <button
        className={cn("inline-flex items-center gap-1 hover:text-ink", active && "text-ink")}
        onClick={() => (active ? setAsc(!asc) : (setSort(k), setAsc(false)))}
      >
        {children}
        {active ? (asc ? <ArrowUp size={10} /> : <ArrowDown size={10} />) : null}
      </button>
    </th>
  );
}
