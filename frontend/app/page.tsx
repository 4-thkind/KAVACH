"use client";

import { ArrowRight, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import {
  Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { PageHeader } from "@/components/page-header";
import {
  Card, CardHeader, CHART, DECISION_META, DecisionBadge, Empty, ErrorBox, inr, pct,
  RiskMeter, Spinner, Stat, TestModeBadge, ts, Why,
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
    <div>
      <PageHeader
        eyebrow="Track 2 · AI Risk Manager"
        title="Explainable defense against abuse-driven margin loss"
        lede={
          <>
            Indian D2C merchants lose 5–15% of margin to COD return abuse, coordinated
            rings and chargebacks. Kavach covers the whole lifecycle — ring detection
            before checkout, return-risk scoring before dispatch, OTP verification
            instead of blunt blocking, and chargeback evidence after.
          </>
        }
        right={
          <TestModeBadge
            mode={health.data?.money_adapter.razorpay_enabled ? "Razorpay test mode" : "Test mode"}
          />
        }
      />

      <div className="shell space-y-16 py-12">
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
            <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
              <Stat
                label="Ring precision / recall"
                value={`${m.abuse_ring.order_level.precision.toFixed(2)} / ${m.abuse_ring.order_level.recall.toFixed(2)}`}
                tone="good"
                sub={
                  <>
                    Order-level F1 {m.abuse_ring.order_level.f1.toFixed(2)}. Caught{" "}
                    {m.abuse_ring.rings_caught}/{m.abuse_ring.ground_truth_rings_in_heldout}{" "}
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
                    Deliberately not 0.95 — the generator encodes genuinely noisy
                    behaviour. Brier {m.return_risk.brier.toFixed(3)}.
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
                    <span className="font-mono text-[13px]">
                      {m.policy.false_positive_cost.formula}
                    </span>
                  </>
                }
              />
              <Stat
                label="Friction rate"
                value={pct(m.policy.friction_rate, 1)}
                tone="accent"
                sub="Share of held-out orders that were not silently allowed. Everything else ships untouched."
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
          <div className="grid gap-6 lg:grid-cols-[1.55fr_1fr]">
            <Card className="overflow-hidden">
              <CardHeader
                title="Decision mix"
                hint="Blunt blocking is the last resort — most friction is a hold or a review, both reversible"
                right={
                  <span className="whitespace-nowrap text-[14px] leading-5 text-muted">
                    {inr(counts.atRisk)} of GMV under friction
                  </span>
                }
              />
              <div className="grid grid-cols-2 gap-px bg-line sm:grid-cols-4">
                {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                  <div key={d} className="bg-surface px-5 py-5">
                    <DecisionBadge decision={d} size="sm" />
                    <div className="mt-4 text-[32px] font-bold leading-10 tabular-nums text-ink">
                      {counts.c[d]}
                    </div>
                    <p className="mt-2 text-[13px] leading-5 text-muted">
                      {DECISION_META[d].blurb}
                    </p>
                  </div>
                ))}
              </div>
              <div className="h-[170px] px-4 pb-4 pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={(["allow", "review", "hold_for_verification", "block"] as const).map((d) => ({
                      name: DECISION_META[d].label, value: counts.c[d], key: d,
                    }))}
                    layout="vertical"
                    margin={{ left: 4, right: 16, top: 4, bottom: 0 }}
                  >
                    <CartesianGrid horizontal={false} stroke={CHART.grid} />
                    <XAxis type="number" stroke={CHART.mute} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis type="category" dataKey="name" stroke={CHART.body} fontSize={12} interval={0}
                           width={64} tickLine={false} axisLine={false} />
                    <Tooltip content={<ChartTip />} cursor={{ fill: CHART.cursor }} />
                    <Bar dataKey="value" radius={[0, 3, 3, 0]} barSize={18}>
                      {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                        <Cell key={d} fill={BAR_COLORS[d]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <CardHeader
                title="Abuse rings detected"
                hint="Connected components over shared phone / device / VPA / fuzzy address"
                right={
                  <Link href="/ring" className="whitespace-nowrap text-[14px] font-medium leading-5 text-ink underline underline-offset-4">
                    All rings
                  </Link>
                }
              />
              <div className="divide-y divide-line">
                {(rings.data?.rings ?? []).slice(0, 4).map((r) => (
                  <Link
                    key={r.ring_id}
                    href={`/ring/${r.ring_id}`}
                    className="flex items-center gap-4 px-5 py-4 transition-colors hover:bg-soft"
                  >
                    <ShieldAlert size={18} className="shrink-0 text-ink" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="font-mono text-[15px] font-medium text-ink">{r.ring_id}</span>
                        <span className="text-[14px] text-muted">{r.size} orders</span>
                        <span className="text-[14px] text-faint">· {inr(r.total_value)}</span>
                      </div>
                      <p className="mt-1 truncate text-[13px] leading-5 text-muted">
                        {Object.keys(r.signals).length} shared signal type(s) ·{" "}
                        {r.span_hours.toFixed(1)}h burst · {pct(r.cod_ratio, 0)} COD
                      </p>
                    </div>
                    <RiskMeter value={r.ring_score} width={40} />
                    <ArrowRight size={15} className="shrink-0 text-faint" />
                  </Link>
                ))}
                {!rings.data?.rings.length && !rings.loading ? (
                  <div className="px-5 py-12 text-center text-[16px] text-muted">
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
            <div className="max-h-[420px] overflow-auto">
              <table className="dt">
                <thead>
                  <tr>
                    <th className="w-[120px]">Audit ID</th>
                    <th className="w-[130px]">When</th>
                    <th className="w-[120px]">Order</th>
                    <th className="w-[120px]">Event</th>
                    <th className="w-[130px]">Decision</th>
                    <th>Primary reason</th>
                    <th className="w-[140px]">Actor</th>
                  </tr>
                </thead>
                <tbody>
                  {(audit.data?.records ?? []).map((r) => (
                    <tr key={r.audit_id}>
                      <td className="num text-[13px] text-muted">{r.audit_id}</td>
                      <td className="num text-[13px] text-muted">{ts(r.ts)}</td>
                      <td className="num">{r.order_id}</td>
                      <td>
                        <span className="rounded-pill bg-soft px-2.5 py-1 text-[13px] leading-4 text-muted">
                          {r.event}
                        </span>
                      </td>
                      <td><DecisionBadge decision={r.decision} size="sm" /></td>
                      <td className="max-w-0">
                        <div className="flex items-center gap-3">
                          <span className="truncate text-[13px] text-muted">{r.reasons?.[0]}</span>
                          <Why reasons={r.reasons} />
                        </div>
                      </td>
                      <td className="text-[13px]">
                        {r.overridden_by ? (
                          <span className="font-medium text-ink">{r.overridden_by}</span>
                        ) : (
                          <span className="text-muted">{r.actor}</span>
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
          <SectionTitle
            title="The lifecycle Kavach covers"
            sub="One class of loss: merchant margin lost to abuse and returns"
          />
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            {LIFECYCLE.map((s, i) => (
              <Card key={s.title} className="flex flex-col p-6">
                <div className="flex items-center gap-3">
                  <span className="flex h-7 w-7 items-center justify-center rounded-pill bg-ink font-mono text-[13px] font-medium text-white">
                    {i + 1}
                  </span>
                  <span className="text-[13px] font-medium uppercase leading-5 tracking-[0.08em] text-muted">
                    {s.stage}
                  </span>
                </div>
                <h3 className="mt-5 text-[20px] font-bold leading-7 tracking-tight text-ink">{s.title}</h3>
                <p className="mt-3 flex-1 text-[14px] leading-5 text-muted">{s.body}</p>
                <Link
                  href={s.href}
                  className="mt-6 inline-flex w-fit items-center gap-2 rounded-pill bg-soft px-4 py-2.5 text-[14px] font-medium leading-4 text-ink transition-colors hover:bg-line"
                >
                  {s.cta}
                </Link>
              </Card>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------- honest limits ---------- */}
        {m ? (
          <section className="rounded-xl bg-ink p-8 text-white md:p-12">
            <h3 className="max-w-2xl text-[32px] font-bold leading-10 tracking-tight">
              Where this is honest about being wrong
            </h3>
            <p className="mt-4 max-w-3xl text-[18px] leading-6 text-[#efefef]">{m.guarantee}</p>
            <div className="mt-8 grid gap-6 md:grid-cols-2">
              {m.limitations.slice(0, 4).map((l, i) => (
                <div key={i} className="border-t border-[#4b4b4b] pt-4">
                  <p className="text-[14px] leading-5 text-[#afafaf]">{l}</p>
                </div>
              ))}
            </div>
            <Link
              href="/metrics"
              className="mt-10 inline-flex items-center gap-2 rounded-pill bg-white px-5 py-3 text-[16px] font-medium leading-5 text-ink transition-colors hover:bg-[#efefef]"
            >
              See every false positive and false negative
              <ArrowRight size={16} />
            </Link>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/* Severity ramp — the one place hue survives, at print weights. */
const BAR_COLORS: Record<string, string> = {
  allow: CHART.allow,
  review: CHART.review,
  hold_for_verification: CHART.hold,
  block: CHART.block,
};

const LIFECYCLE = [
  {
    stage: "Pre-transaction", title: "Abuse-Ring Sentinel",
    body: "Graph connectivity over shared phone, device fingerprint, UPI VPA and fuzzy-matched address. A ring is invisible per-order and obvious as a cluster.",
    href: "/ring", cta: "See the graph",
  },
  {
    stage: "Pre-dispatch", title: "Return-Risk Scorer",
    body: "Calibrated XGBoost over leakage-safe rolling features. Outputs a real probability, plus the three SHAP drivers behind it in plain English.",
    href: "/batch", cta: "Score a batch",
  },
  {
    stage: "Verification", title: "Bounded hold & release",
    body: "High-risk orders are held, not killed. Mock OTP with a 10-minute expiry and a 2-attempt stopping rule; success auto-releases for dispatch.",
    href: "/verify", cta: "Run the OTP flow",
  },
  {
    stage: "Post-transaction", title: "Chargeback evidence",
    body: "For disputed prepaid orders, assemble invoice, courier proof, comms log and the pre-dispatch risk decision into a submittable PDF packet.",
    href: "/batch", cta: "Generate a packet",
  },
];

function SectionTitle({ title, sub, href, cta }: {
  title: string; sub: string; href?: string; cta?: string;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="max-w-2xl">
        <h2 className="text-[32px] font-bold leading-10 tracking-tight text-ink">{title}</h2>
        <p className="mt-2 text-[16px] leading-6 text-muted">{sub}</p>
      </div>
      {href ? (
        <Link
          href={href}
          className="inline-flex items-center gap-2 rounded-pill bg-ink px-4 py-2.5 text-[16px] font-medium leading-5 text-white transition-colors hover:bg-elevated"
        >
          {cta}
        </Link>
      ) : null}
    </div>
  );
}

function ChartTip({ active, payload }: { active?: boolean; payload?: { payload: { name: string; value: number } }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-2.5 shadow-pop">
      <div className="text-[14px] leading-5 text-ink">
        <span className="font-medium">{p.name}</span>{" "}
        <span className="font-mono text-muted">{p.value} orders</span>
      </div>
    </div>
  );
}
