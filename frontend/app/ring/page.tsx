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
    <div>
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

      <div className="shell space-y-6 py-12">
        {error ? <ErrorBox message={error} /> : null}
        {loading ? <Spinner label="Detecting" /> : null}

        <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-3">
          {(data?.rings ?? []).map((r) => (
            <Link key={r.ring_id} href={`/ring/${r.ring_id}`} className="group">
              <Card className="flex h-full flex-col p-6 transition-shadow group-hover:shadow-card">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <ShieldAlert size={18} className="text-ink" />
                    <span className="font-mono text-[20px] font-bold leading-7 tracking-tight text-ink">
                      {r.ring_id}
                    </span>
                  </div>
                  <StatusChip status={r.status} reviewer={r.reviewed_by} />
                </div>

                <div className="mt-5"><RiskMeter value={r.ring_score} width={132} /></div>

                <dl className="mt-6 grid grid-cols-2 gap-y-4">
                  <Metric k="Members" v={`${r.size} orders`} />
                  <Metric k="Exposure" v={inr(r.total_value)} />
                  <Metric k="Burst window" v={`${r.span_hours.toFixed(1)} h`} />
                  <Metric k="COD share" v={pct(r.cod_ratio, 0)} />
                </dl>

                <div className="mt-6 flex flex-wrap gap-2">
                  {Object.entries(r.signals ?? {}).map(([k, v]) => (
                    <span key={k} className="rounded-pill bg-soft px-3 py-1.5 text-[13px] leading-4 text-ink">
                      {SIGNAL_LABEL[k] ?? k} ×{v.length}
                    </span>
                  ))}
                </div>

                <p className="mt-5 line-clamp-2 flex-1 text-[14px] leading-5 text-muted">
                  {r.reasons?.[0]}
                </p>
                <span className="mt-6 inline-flex w-fit items-center gap-2 rounded-pill bg-ink px-4 py-2.5 text-[14px] font-medium leading-4 text-white transition-colors group-hover:bg-elevated">
                  Open graph <ArrowRight size={14} />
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
      <dt className="text-[13px] leading-5 text-muted">{k}</dt>
      <dd className="num mt-1 text-[16px] font-medium leading-5 text-ink">{v}</dd>
    </div>
  );
}

