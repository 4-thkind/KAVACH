"use client";

import { ArrowRight, ShieldAlert } from "lucide-react";
import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import {
  Card, Empty, ErrorBox, RiskMeter, Spinner, StatusChip, inr, pct,
} from "@/components/ui";
import { useApi, type Ring } from "@/lib/api";

const SIGNAL_LABEL: Record<string, string> = {
  phone: "phone", device_id: "device", vpa: "UPI VPA", address_fuzzy: "address",
};

export default function RingsIndex() {
  const { data, error, loading } = useApi<{ count: number; rings: Ring[] }>("/rings");

  return (
    <div className="pb-14">
      <PageHeader
        eyebrow="Abuse-Ring Sentinel"
        title="Detected clusters"
        lede={
          <>
            A ring is invisible one order at a time. Nodes are orders; edges are shared
            identifiers — exact phone, device fingerprint or UPI VPA, plus addresses that
            fuzzy-match above 85% inside the same pincode. Components of three or more that
            burst inside 48 hours become candidates.
          </>
        }
      />

      <div className="space-y-4 px-7 pt-6">
        {error ? <ErrorBox message={error} /> : null}
        {loading ? <Spinner label="Detecting" /> : null}

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {(data?.rings ?? []).map((r) => (
            <Link key={r.ring_id} href={`/ring/${r.ring_id}`}>
              <Card className="group h-full p-4 transition-colors hover:border-accent/45">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <ShieldAlert size={16} className="text-block" />
                    <span className="font-mono text-[14px] font-semibold text-ink">{r.ring_id}</span>
                  </div>
                  <StatusChip status={r.status} reviewer={r.reviewed_by} />
                </div>

                <div className="mt-3"><RiskMeter value={r.ring_score} width={132} /></div>

                <dl className="mt-3.5 grid grid-cols-2 gap-y-2 text-[11.5px]">
                  <Metric k="Members" v={`${r.size} orders`} />
                  <Metric k="Exposure" v={inr(r.total_value)} />
                  <Metric k="Burst window" v={`${r.span_hours.toFixed(1)} h`} />
                  <Metric k="COD share" v={pct(r.cod_ratio, 0)} />
                </dl>

                <div className="mt-3 flex flex-wrap gap-1">
                  {Object.entries(r.signals ?? {}).map(([k, v]) => (
                    <span key={k} className="rounded border border-line bg-raised px-1.5 py-0.5 text-[10px] text-muted">
                      {SIGNAL_LABEL[k] ?? k} ×{v.length}
                    </span>
                  ))}
                </div>

                <p className="mt-3 line-clamp-2 text-[11px] leading-relaxed text-faint">
                  {r.reasons?.[0]}
                </p>
                <span className="mt-3 inline-flex items-center gap-1 text-[11.5px] text-accent group-hover:underline">
                  Open graph <ArrowRight size={12} />
                </span>
              </Card>
            </Link>
          ))}
        </div>

        {!loading && !data?.rings.length ? (
          <Empty>
            No rings detected yet — run{" "}
            <code className="mx-1 font-mono text-ink">python scripts/seed_db.py</code> or score a batch.
          </Empty>
        ) : null}
      </div>
    </div>
  );
}

function Metric({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-widest text-faint">{k}</dt>
      <dd className="num mt-0.5 text-[12.5px] text-ink">{v}</dd>
    </div>
  );
}

