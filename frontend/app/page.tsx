"use client";

import { ArrowRight, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { PageHeader } from "@/components/page-header";
import {
  Card, CardHeader, DECISION_META, DecisionBadge, Empty, ErrorBox, inr, KV, pct,
  RiskMeter, Spinner, Stat, TestModeBadge, ts, Why, cn,
} from "@/components/ui";
import {
  useApi, type AuditRecord, type Health, type Metrics, type Ring, type ScoredOrder,
} from "@/lib/api";

export default function Overview() {
  const metrics = useApi<Metrics>("/metrics");
  const orders = useApi<{ count: number; orders: ScoredOrder[] }>("/orders");
  const audit = useApi<{ records: AuditRecord[]; chain: { ok: boolean; records: number } }>(
    "/audit?limit=12"
  );
  const rings = useApi<{ rings: Ring[] }>("/rings");
  const health = useApi<Health>("/health");

  const counts = useMemo(() => {
    const o = orders.data?.orders ?? [];
    const c: Record<string, number> = {
      allow: 0, review: 0, hold_for_verification: 0, block: 0, unscored: 0,
    };
    let atRisk = 0;
    for (const r of o) {
      if (!r.decision) c.unscored++;
      else c[r.decision]++;
      if (r.decision && r.decision !== "allow") atRisk += r.order_value;
    }
    return { c, total: o.length, atRisk };
  }, [orders.data]);

  const m = metrics.data;
  const err = metrics.error ?? orders.error;

  return (
    <div className="pb-14">
      <PageHeader
        eyebrow="Track 2 · AI Risk Manager"
        title="KAVACH — explainable defense against abuse-driven margin loss"
        lede={
          <>
            Indian D2C merchants lose 5–15% of margin to COD return abuse, coordinated
            rings and chargebacks. KAVACH covers the whole lifecycle —{" "}
            <strong className="text-ink">ring detection before checkout</strong>,{" "}
            <strong className="text-ink">return-risk scoring before dispatch</strong>,{" "}
            <strong className="text-ink">OTP verification instead of blunt blocking</strong>, and{" "}
            <strong className="text-ink">chargeback evidence after</strong> — with every decision
            explained, audit-logged and priced in rupees.
          </>
        }
        right={<TestModeBadge mode={health.data?.money_adapter.razorpay_enabled ? "Razorpay Test Mode" : "Test Mode"} />}
      />

      <div className="space-y-6 px-7 pt-6">
        {err ? <ErrorBox message={err} /> : null}

        {/* ---------------------------------------------- held-out headline ------ */}
        <section>
          <SectionTitle
            title="Held-out performance"
            sub={
              m
                ? `Measured on ${m.dataset.heldout_rows} orders the models never saw · evaluated ${ts(m.generated_at)}`
                : "Run python ml/evaluate.py"
            }
            href="/metrics"
            cta="Full evaluation"
          />
          {metrics.loading ? (
            <Spinner />
          ) : m ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              <Stat
                label="Ring precision / recall"
                value={`${m.abuse_ring.order_level.precision.toFixed(2)} / ${m.abuse_ring.order_level.recall.toFixed(2)}`}
                tone="good"
                sub={
                  <>
                    Order-level F1 {m.abuse_ring.order_level.f1.toFixed(2)}. Caught{" "}
                    <strong className="text-ink">
                      {m.abuse_ring.rings_caught}/{m.abuse_ring.ground_truth_rings_in_heldout}
                    </strong>{" "}
                    planted ring(s), {m.abuse_ring.spurious_components.length} spurious cluster(s).
                  </>
                }
              />
              <Stat
                label="Return-risk AUC / PR-AUC"
                value={`${m.return_risk.roc_auc.toFixed(2)} / ${m.return_risk.pr_auc.toFixed(2)}`}
                tone="warn"
                sub={
                  <>
                    Deliberately not 0.95 — the generator encodes genuinely noisy behaviour.{" "}
                    <span className="text-faint">Brier {m.return_risk.brier.toFixed(3)}.</span>
                  </>
                }
              />
              <Stat
                label="False-positive cost"
                value={inr(m.policy.false_positive_cost.total_inr)}
                tone="bad"
                sub={
                  <>
                    {m.policy.policy_false_positives} good orders frictioned.{" "}
                    <span className="font-mono text-[10.5px] text-faint">
                      {m.policy.false_positive_cost.formula}
                    </span>
                  </>
                }
              />
              <Stat
                label="Friction rate"
                value={pct(m.policy.friction_rate, 1)}
                tone="accent"
                sub={
                  <>
                    Share of held-out orders that were not silently allowed. Everything else
                    ships untouched.
                  </>
                }
              />
            </div>
          ) : (
            <Empty>
              No metrics yet — run <code className="mx-1 font-mono text-ink">python ml/evaluate.py</code>
            </Empty>
          )}
        </section>

        {/* ---------------------------------------------- live batch health ------ */}
        <section>
          <SectionTitle
            title="Current order stream"
            sub={`${counts.total} orders in the merchant console (320 train + 80 held-out), scored by the live engine`}
            href="/batch"
            cta="Open batch console"
          />
          <div className="grid gap-3 lg:grid-cols-[1.55fr_1fr]">
            <Card>
              <CardHeader
                title="Decision mix"
                hint="Blunt blocking is the last resort — most friction is a hold or a review, both reversible"
                right={
                  <span className="text-[11px] text-muted">
                    <span className="text-block">{inr(counts.atRisk)}</span> of GMV under friction
                  </span>
                }
              />
              <div className="grid grid-cols-2 gap-px bg-line-soft sm:grid-cols-4">
                {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                  <div key={d} className="bg-surface px-4 py-4">
                    <DecisionBadge decision={d} size="sm" />
                    <div className="mt-2.5 font-mono text-[24px] font-semibold leading-none tabular-nums text-ink">
                      {counts.c[d]}
                    </div>
                    <p className="mt-1.5 text-[10.5px] leading-snug text-faint">
                      {DECISION_META[d].blurb}
                    </p>
                  </div>
                ))}
              </div>
              <div className="h-[150px] px-3 pb-3 pt-2">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(["allow", "review", "hold_for_verification", "block"] as const).map((d) => ({
                      name: DECISION_META[d].label, value: counts.c[d], key: d,
                    }))}
                    layout="vertical"
                    margin={{ left: 4, right: 16, top: 4, bottom: 0 }}
                  >
                    <CartesianGrid horizontal={false} stroke="#1C2542" />
                    <XAxis type="number" stroke="#5C6884" fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="name" stroke="#8C9AB6" fontSize={10} interval={0}
                           width={64} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: "#3D7BFF12" }} />
                    <Bar dataKey="value" radius={[0, 3, 3, 0]} barSize={16}>
                      {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                        <Cell key={d} fill={BAR_COLORS[d]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader
                title="Abuse rings detected"
                hint="Connected components over shared phone / device / VPA / fuzzy address"
                right={
                  <Link href="/ring" className="text-[11px] text-accent hover:underline">
                    All rings →
                  </Link>
                }
              />
              <div className="divide-y divide-line-soft">
                {(rings.data?.rings ?? []).slice(0, 4).map((r) => (
                  <Link
                    key={r.ring_id}
                    href={`/ring/${r.ring_id}`}
                    className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-raised/60"
                  >
                    <ShieldAlert size={16} className="shrink-0 text-block" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[12.5px] font-semibold text-ink">{r.ring_id}</span>
                        <span className="text-[11px] text-muted">{r.size} orders</span>
                        <span className="text-[11px] text-faint">· {inr(r.total_value)}</span>
                      </div>
                      <p className="mt-0.5 truncate text-[10.5px] text-faint">
                        {Object.keys(r.signals).length} shared signal type(s) ·{" "}
                        {r.span_hours.toFixed(1)}h burst · {pct(r.cod_ratio, 0)} COD
                      </p>
                    </div>
                    <RiskMeter value={r.ring_score} width={40} />
                    <ArrowRight size={13} className="shrink-0 text-faint" />
                  </Link>
                ))}
                {!rings.data?.rings.length && !rings.loading ? (
                  <div className="px-4 py-8 text-center text-[12px] text-faint">
                    No rings detected — seed the demo state first.
                  </div>
                ) : null}
              </div>
            </Card>
          </div>
        </section>

        {/* ---------------------------------------------- recent audit ----------- */}
        <section>
          <SectionTitle
            title="Recent audit events"
            sub={
              audit.data?.chain
                ? `Append-only hash chain · ${audit.data.chain.records} records · ${
                    audit.data.chain.ok ? "integrity verified" : "CHAIN BROKEN"
                  }`
                : "audit/audit.jsonl + audit_logs table"
            }
            href="/audit"
            cta="Full audit trail"
          />
          <Card className="overflow-hidden">
            <div className="max-h-[380px] overflow-auto">
              <table className="dt">
                <thead>
                  <tr>
                    <th className="w-[110px]">Audit ID</th>
                    <th className="w-[120px]">When</th>
                    <th className="w-[110px]">Order</th>
                    <th className="w-[112px]">Event</th>
                    <th className="w-[112px]">Decision</th>
                    <th>Primary reason</th>
                    <th className="w-[126px]">Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {(audit.data?.records ?? []).map((r) => (
                    <tr key={r.audit_id}>
                      <td className="num text-[11px] text-muted">{r.audit_id}</td>
                      <td className="num text-[11px] text-muted">{ts(r.ts)}</td>
                      <td className="num text-[11.5px]">{r.order_id}</td>
                      <td>
                        <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-[10px] text-muted">
                          {r.event}
                        </span>
                      </td>
                      <td><DecisionBadge decision={r.decision} size="sm" /></td>
                      <td className="max-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[11.5px] text-muted">{r.reasons?.[0]}</span>
                          <Why reasons={r.reasons} />
                        </div>
                      </td>
                      <td className="text-[11px]">
                        {r.overridden_by ? (
                          <span className="text-verified">👤 {r.overridden_by}</span>
                        ) : (
                          <span className="text-faint">{r.actor}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {audit.loading ? <Spinner /> : null}
            </div>
          </Card>
        </section>

        {/* ---------------------------------------------- how it works ----------- */}
        <section>
          <SectionTitle title="The lifecycle KAVACH covers" sub="One class of loss: merchant margin lost to abuse and returns" />
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
            {LIFECYCLE.map((s, i) => (
              <Card key={s.title} className="p-4">
                <div className="flex items-center gap-2">
                  <span className={cn("flex h-5 w-5 items-center justify-center rounded font-mono text-[10px] font-bold", s.chip)}>
                    {i + 1}
                  </span>
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-faint">{s.stage}</span>
                </div>
                <h3 className="mt-2.5 text-[13px] font-semibold text-ink">{s.title}</h3>
                <p className="mt-1.5 text-[11.5px] leading-relaxed text-muted">{s.body}</p>
                <Link href={s.href} className="mt-3 inline-flex items-center gap-1 text-[11px] text-accent hover:underline">
                  {s.cta} <ArrowRight size={11} />
                </Link>
              </Card>
            ))}
          </div>
        </section>

        {m ? (
          <Card className="p-5">
            <h3 className="text-[13px] font-semibold text-ink">Where this is honest about being wrong</h3>
            <p className="mt-1.5 max-w-4xl text-[12px] leading-relaxed text-muted">{m.guarantee}</p>
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              {m.limitations.slice(0, 4).map((l, i) => (
                <div key={i} className="flex gap-2.5 rounded-lg border border-line-soft bg-raised/40 p-3">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-review" />
                  <p className="text-[11.5px] leading-relaxed text-muted">{l}</p>
                </div>
              ))}
            </div>
            <Link href="/metrics" className="mt-3.5 inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline">
              See every false positive and false negative <ArrowRight size={12} />
            </Link>
          </Card>
        ) : null}
      </div>
    </div>
  );
}

const BAR_COLORS: Record<string, string> = {
  allow: "#22C55E", review: "#F0A72B", hold_for_verification: "#38BDF8", block: "#F04A5A",
};

const LIFECYCLE = [
  {
    stage: "Pre-transaction", title: "Abuse-Ring Sentinel",
    body: "Graph connectivity over shared phone, device fingerprint, UPI VPA and fuzzy-matched address. A ring is invisible per-order and obvious as a cluster.",
    href: "/ring", cta: "See the graph", chip: "bg-block/15 text-block",
  },
  {
    stage: "Pre-dispatch", title: "Return-Risk Scorer",
    body: "Calibrated XGBoost over leakage-safe rolling features. Outputs a real probability, plus the three SHAP drivers behind it in plain English.",
    href: "/batch", cta: "Score a batch", chip: "bg-review/15 text-review",
  },
  {
    stage: "Verification", title: "Bounded hold & release",
    body: "High-risk orders are held, not killed. Mock OTP with a 10-minute expiry and a 2-attempt stopping rule; success auto-releases for dispatch.",
    href: "/verify", cta: "Run the OTP flow", chip: "bg-hold/15 text-hold",
  },
  {
    stage: "Post-transaction", title: "Chargeback evidence",
    body: "For disputed prepaid orders, assemble invoice, courier proof, comms log and the pre-dispatch risk decision into a submittable PDF packet.",
    href: "/batch", cta: "Generate a packet", chip: "bg-verified/15 text-verified",
  },
];

function SectionTitle({ title, sub, href, cta }: {
  title: string; sub: string; href?: string; cta?: string;
}) {
  return (
    <div className="mb-2.5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-[14px] font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 text-[11.5px] text-faint">{sub}</p>
      </div>
      {href ? (
        <Link href={href} className="inline-flex items-center gap-1 text-[11.5px] text-accent hover:underline">
          {cta} <ArrowRight size={12} />
        </Link>
      ) : null}
    </div>
  );
}

function ChartTip({ active, payload }: { active?: boolean; payload?: { payload: { name: string; value: number } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg border border-line bg-surface px-2.5 py-1.5 shadow-pop">
      <div className="text-[11px] text-ink">
        <span className="font-semibold">{p.name}</span>{" "}
        <span className="font-mono text-muted">{p.value} orders</span>
      </div>
    </div>
  );
}
