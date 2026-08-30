"use client";

import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  Area, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart,
  ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { PageHeader } from "@/components/page-header";
import {
  Card, CardHeader, CHART, DecisionBadge, ErrorBox, Spinner, Stat, TOOLTIP_STYLE,
  cn, inr, pct, ts,
} from "@/components/ui";
import {
  get, useApi, type FailureCase, type Metrics, type Simulation,
} from "@/lib/api";

export default function MetricsPage() {
  const { data: m, error, loading } = useApi<Metrics>("/metrics");
  const [ret, setRet] = useState(0.44);
  const [ring, setRing] = useState(0.7);
  const [sim, setSim] = useState<Simulation | null>(null);
  const [simBusy, setSimBusy] = useState(false);

  useEffect(() => { if (m) setRet(m.policy.return_hold_threshold); }, [m]);

  useEffect(() => {
    let live = true;
    setSimBusy(true);
    const t = setTimeout(() => {
      get<Simulation>(`/metrics/simulate?return_threshold=${ret}&ring_threshold=${ring}`)
        .then((s) => live && setSim(s))
        .catch(() => {})
        .finally(() => live && setSimBusy(false));
    }, 180);
    return () => { live = false; clearTimeout(t); };
  }, [ret, ring]);

  const sweep = m?.return_risk.sweep ?? [];
  const cm = m?.return_risk.thresholds["0.40"]?.confusion_matrix;

  const importances = useMemo(
    () => (m?.model.feature_importances ?? []).slice(0, 8).map((f) => ({
      name: f.feature, gain: Number(f.gain.toFixed(4)),
    })).reverse(),
    [m]
  );

  if (error) return <div className="shell py-12"><ErrorBox message={error} /></div>;
  if (loading || !m) return <div className="shell py-12"><Spinner label="Loading evaluation" /></div>;

  const ringCm = m.abuse_ring.order_level.confusion_matrix;

  return (
    <div>
      <PageHeader
        eyebrow="The bar"
        title="Honest held-out evaluation"
        lede={
          <>
            Every number on this page comes from{" "}
            <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-[15px] text-ink">ml/metrics.json</code>,
            written by <code className="rounded bg-soft px-1.5 py-0.5 font-mono text-[15px] text-ink">python ml/evaluate.py</code>{" "}
            against {String(m.dataset.heldout_rows)} orders the models have never seen. The
            numbers that are unimpressive are shown anyway.
          </>
        }
        right={
          <span className="inline-flex items-center gap-2 rounded-pill bg-soft px-4 py-2.5 text-[14px] font-medium leading-4 text-ink">
            <span className="h-1.5 w-1.5 rounded-pill bg-allow" />
            Evaluated {ts(m.generated_at)}
          </span>
        }
      />

      <div className="shell space-y-16 py-12">
        {/* ---------------------------------------------- integrity ------------- */}
        <div className="rounded-xl bg-ink p-8 text-white">
          <div className="flex gap-4">
            <CheckCircle2 size={22} className="mt-0.5 shrink-0" />
            <div>
              <h3 className="text-[24px] font-bold leading-8 tracking-tight">Leakage guarantee</h3>
              <p className="mt-3 max-w-3xl text-[16px] leading-6 text-[#efefef]">{m.guarantee}</p>
              <div className="mt-6 flex flex-wrap gap-x-10 gap-y-3 text-[14px] leading-5 text-[#afafaf]">
                <span>Train rows <strong className="font-medium text-white">{String(m.dataset.train_rows)}</strong></span>
                <span>Held-out rows <strong className="font-medium text-white">{String(m.dataset.heldout_rows)}</strong></span>
                <span>Held-out return base rate <strong className="font-medium text-white">{pct(Number(m.dataset.heldout_return_base_rate))}</strong></span>
                <span>Fully held-out ring <strong className="font-medium text-white">{String(m.dataset.fully_held_out_ring)}</strong></span>
                <span>Model <strong className="font-medium text-white">{m.model.return_risk}</strong></span>
              </div>
            </div>
          </div>
        </div>

        {/* ---------------------------------------------- headline -------------- */}
        <section>
          <H2 title="Detector performance" sub="Model quality — measured before any policy is applied" />
          <div className="grid gap-6 md:grid-cols-2 xl:grid-cols-4">
            <Stat label="Ring precision" value={m.abuse_ring.order_level.precision.toFixed(3)} tone="good"
                  sub={`${ringCm.tp} true / ${ringCm.fp} false positive orders`} />
            <Stat label="Ring recall" value={m.abuse_ring.order_level.recall.toFixed(3)} tone="good"
                  sub={`${ringCm.fn} ring order(s) missed · F1 ${m.abuse_ring.order_level.f1.toFixed(3)}`} />
            <Stat label="Return ROC-AUC" value={m.return_risk.roc_auc.toFixed(3)} tone="warn"
                  sub={`Train 5-fold CV ${m.model.train_cv_5fold.roc_auc} — the held-out drop is real, not hidden`} />
            <Stat label="Return PR-AUC" value={m.return_risk.pr_auc.toFixed(3)} tone="warn"
                  sub={`Base rate ${pct(Number(m.dataset.heldout_return_base_rate))} · Brier ${m.return_risk.brier.toFixed(3)}`} />
          </div>
        </section>

        {/* ---------------------------------------------- model vs policy ------- */}
        <section>
          <H2
            title="Model performance is not policy performance"
            sub="A probability is not a decision. These are two different tables and conflating them is how risk teams get surprised."
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader title="Return-Risk Scorer at fixed thresholds"
                          hint="Pure model output thresholded — no ring logic, no policy" />
              <div className="overflow-x-auto">
                <table className="dt">
                  <thead>
                    <tr>
                      <th>Threshold</th><th>Precision</th><th>Recall</th><th>F1</th>
                      <th>TP</th><th>FP</th><th>FN</th><th>TN</th><th>FP cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {Object.entries(m.return_risk.thresholds).map(([t, d]) => (
                      <tr key={t}>
                        <td className="num font-medium">{t}</td>
                        <td className="num">{d.precision.toFixed(3)}</td>
                        <td className="num">{d.recall.toFixed(3)}</td>
                        <td className="num">{d.f1.toFixed(3)}</td>
                        <td className="num font-medium text-allow">{d.confusion_matrix.tp}</td>
                        <td className="num font-medium text-ink">{d.confusion_matrix.fp}</td>
                        <td className="num font-medium text-review">{d.confusion_matrix.fn}</td>
                        <td className="num text-muted">{d.confusion_matrix.tn}</td>
                        <td className="num">{inr(d.fp_cost?.total_inr ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex gap-3 border-t border-line px-6 py-5">
                <Info size={16} className="mt-0.5 shrink-0 text-ink" />
                <p className="text-[14px] leading-5 text-muted">
                  <strong className="text-ink">0.65 flags nothing, and we are showing it anyway.</strong>{" "}
                  A correctly calibrated model on a {pct(Number(m.dataset.heldout_return_base_rate), 0)}{" "}
                  base-rate problem tops out near 0.55 — no held-out order genuinely has a 65%
                  chance of coming back. Rather than quietly deleting the row, the shipped
                  policy picks its operating point from the 75th/90th percentile of calibrated
                  out-of-fold training probabilities: review ≥{" "}
                  <span className="num text-ink">{m.policy.return_review_threshold}</span>, hold ≥{" "}
                  <span className="num text-ink">{m.policy.return_hold_threshold}</span>.
                </p>
              </div>
            </Card>

            <Card>
              <CardHeader title="Shipped policy on the same 80 orders"
                          hint="Ring evidence outranks return probability; friction is mostly reversible" />
              <div className="grid grid-cols-4 gap-px bg-line">
                {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                  <div key={d} className="bg-surface px-3 py-5 text-center">
                    <DecisionBadge decision={d} size="sm" />
                    <div className="num mt-3 text-[32px] font-bold leading-10 text-ink">
                      {m.policy.decision_counts[d] ?? 0}
                    </div>
                  </div>
                ))}
              </div>
              <div className="space-y-3 px-6 py-6">
                <Row k="Friction rate" v={pct(m.policy.friction_rate)} />
                <Row k="Policy false positives" v={`${m.policy.policy_false_positives} good orders`} tone="bad" />
                <Row k="Policy false negatives" v={`${m.policy.policy_false_negatives} bad orders allowed through`} tone="warn" />
                <Row k="Rings caught" v={`${m.abuse_ring.rings_caught} / ${m.abuse_ring.ground_truth_rings_in_heldout}`} tone="good" />
                <Row k="Spurious clusters" v={`${m.abuse_ring.spurious_components.length}`} />
              </div>
            </Card>
          </div>
        </section>

        {/* ---------------------------------------------- FP cost --------------- */}
        <section>
          <H2
            title="False-positive cost, in rupees"
            sub="The number that stops a risk team cranking thresholds to zero. Blocking a good customer is not free."
          />
          <div className="grid gap-6 lg:grid-cols-[1.35fr_1fr]">
            <Card>
              <CardHeader title="Cost vs threshold"
                          hint="Black: margin lost on good orders we frictioned. Blue: margin + logistics lost on returns we missed. Amber dashed: the sum." />
              <div className="h-[310px] px-4 pb-4 pt-6">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={sweep} margin={{ top: 4, right: 12, left: 4, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gfp" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART.ink} stopOpacity={0.14} />
                        <stop offset="100%" stopColor={CHART.ink} stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={CHART.grid} vertical={false} />
                    <XAxis dataKey="threshold" stroke={CHART.mute} fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke={CHART.mute} fontSize={12} tickLine={false} axisLine={false}
                           tickFormatter={(v) => `₹${Math.round(v / 1000)}k`} />
                    <Tooltip content={<MoneyTip />} />
                    <Legend wrapperStyle={{ fontSize: 13, color: CHART.body }} />
                    <ReferenceLine x={m.policy.return_hold_threshold} stroke={CHART.mute} strokeDasharray="4 3"
                                   label={{ value: "shipped", fill: CHART.body, fontSize: 12, position: "top" }} />
                    <Area type="monotone" dataKey="fp_cost_inr" name="FP cost" stroke={CHART.ink}
                          fill="url(#gfp)" strokeWidth={2} />
                    <Line type="monotone" dataKey="missed_return_cost_inr" name="Missed returns"
                          stroke={CHART.hold} strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="net_cost_inr" name="Net cost" stroke={CHART.review}
                          strokeWidth={2} strokeDasharray="5 3" dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader title="At the shipped policy" hint="The bill the merchant actually pays" />
              <div className="px-6 py-6">
                <div className="num text-[52px] font-bold leading-none text-ink">
                  {inr(m.policy.false_positive_cost.total_inr)}
                </div>
                <p className="mt-4 font-mono text-[13px] leading-5 text-muted">
                  {m.policy.false_positive_cost.formula}
                </p>
                <div className="mt-6 space-y-3">
                  <Row k="Good orders frictioned" v={String(m.policy.false_positive_cost.false_positives)} tone="bad" />
                  <Row k="Their average value" v={inr(m.policy.false_positive_cost.avg_order_value)} />
                  <Row k="Margin lost" v={inr(m.policy.false_positive_cost.lost_margin_inr)} />
                  <Row k="Verification spend" v={inr(m.policy.false_positive_cost.verification_cost_inr)} />
                </div>
                <p className="mt-5 text-[13px] leading-5 text-muted">
                  Assumes {pct(m.policy.gross_margin, 0)} gross margin and ₹
                  {m.policy.verification_cost_inr} per OTP verification. A held order that
                  verifies successfully costs only the OTP — which is exactly why the policy
                  prefers holding to blocking.
                </p>
              </div>
            </Card>
          </div>
        </section>

        {/* ---------------------------------------------- tuning ---------------- */}
        <section>
          <H2
            title="Policy tuning — move the threshold, watch the bill"
            sub="Re-applies the policy to stored held-out probabilities. No retraining, no refitting; this is the control a merchant actually gets."
          />
          <Card>
            <div className="grid gap-8 p-6 lg:grid-cols-[1fr_1.25fr]">
              <div className="space-y-8">
                <Slider
                  label="Return-risk hold threshold"
                  value={ret} min={0.15} max={0.8} step={0.01} onChange={setRet}
                  hint={`Shipped: ${m.policy.return_hold_threshold}. Lower = catch more returns, friction more good customers.`}
                />
                <Slider
                  label="Abuse-ring block threshold"
                  value={ring} min={0.3} max={0.95} step={0.01} onChange={setRing}
                  hint={`Shipped: ${m.policy.ring_block_threshold}. Above this a cluster is blocked outright rather than reviewed.`}
                />
                {sim ? (
                  <div className="grid grid-cols-2 gap-3">
                    {(["allow", "review", "hold_for_verification", "block"] as const).map((d) => (
                      <div key={d} className="rounded-xl bg-soft px-4 py-3">
                        <DecisionBadge decision={d} size="sm" />
                        <div className="num mt-2 text-[24px] font-bold leading-8 text-ink">
                          {sim.decision_counts[d]}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className={cn("transition-opacity", simBusy && "opacity-55")}>
                {sim ? (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <Mini label="Precision" value={sim.precision.toFixed(3)} tone="good" />
                      <Mini label="Recall" value={sim.recall.toFixed(3)} tone="warn" />
                      <Mini label="Friction" value={pct(sim.friction_rate)} tone="accent" />
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-3">
                      <Mini label="FP cost" value={inr(sim.false_positive_cost.total_inr)} tone="bad" />
                      <Mini label="Missed returns" value={inr(sim.missed_return_cost_inr)} tone="warn" />
                      <Mini label="Net cost" value={inr(sim.net_cost_inr)} tone="default" />
                    </div>
                    <div className="mt-3 grid grid-cols-4 gap-px overflow-hidden rounded-xl border border-line bg-line">
                      {([["TP", sim.confusion_matrix.tp, "text-allow"],
                         ["FP", sim.confusion_matrix.fp, "text-ink"],
                         ["FN", sim.confusion_matrix.fn, "text-review"],
                         ["TN", sim.confusion_matrix.tn, "text-muted"]] as const).map(([k, v, c]) => (
                        <div key={k} className="bg-surface px-3 py-4 text-center">
                          <div className="text-[13px] leading-4 text-muted">{k}</div>
                          <div className={cn("num mt-2 text-[24px] font-bold leading-8", c)}>{v}</div>
                        </div>
                      ))}
                    </div>
                    <p className="mt-4 text-[13px] leading-5 text-muted">
                      {sim.note} A “positive” here means the order was genuinely a return or a
                      ring member — the thing friction is supposed to catch.
                    </p>
                  </>
                ) : <Spinner label="Simulating" />}
              </div>
            </div>
          </Card>
        </section>

        {/* ---------------------------------------------- curves ---------------- */}
        <section>
          <H2 title="Curves and confusion" sub="Held-out only" />
          <div className="grid gap-6 lg:grid-cols-3">
            <Card>
              <CardHeader title="Precision–Recall" hint={`PR-AUC ${m.return_risk.pr_auc.toFixed(3)}`} />
              <div className="h-[240px] px-4 pb-4 pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={m.return_risk.pr_curve} margin={{ top: 4, right: 10, left: -14, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} />
                    <XAxis dataKey="recall" stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false}
                           type="number" domain={[0, 1]} />
                    <YAxis stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false} domain={[0, 1]} />
                    <ReferenceLine y={Number(m.dataset.heldout_return_base_rate)} stroke={CHART.mute}
                                   strokeDasharray="4 3" />
                    <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={{ color: CHART.body, fontSize: 12 }} />
                    <Line type="monotone" dataKey="precision" stroke={CHART.ink} strokeWidth={2} dot={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader title="ROC" hint={`ROC-AUC ${m.return_risk.roc_auc.toFixed(3)}`} />
              <div className="h-[240px] px-4 pb-4 pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={m.return_risk.roc_curve} margin={{ top: 4, right: 10, left: -14, bottom: 0 }}>
                    <CartesianGrid stroke={CHART.grid} />
                    <XAxis dataKey="fpr" stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false}
                           type="number" domain={[0, 1]} />
                    <YAxis stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false} domain={[0, 1]} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} labelStyle={{ color: CHART.body, fontSize: 12 }} />
                    <Line type="monotone" dataKey="tpr" stroke={CHART.ink} strokeWidth={2} dot={false} />
                    <Line type="monotone" dataKey="fpr" stroke={CHART.mute} strokeWidth={1}
                          strokeDasharray="3 3" dot={false} name="chance" />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card>
              <CardHeader title="Confusion @ 0.40" hint="Return-Risk model, held-out" />
              <div className="grid grid-cols-2 gap-px bg-line">
                {cm ? ([
                  ["True negative", cm.tn, "text-muted", "correctly allowed"],
                  ["False positive", cm.fp, "text-ink", "good orders frictioned"],
                  ["False negative", cm.fn, "text-review", "returns we missed"],
                  ["True positive", cm.tp, "text-allow", "returns caught"],
                ] as const).map(([k, v, c, note]) => (
                  <div key={k} className="bg-surface px-5 py-5">
                    <div className="text-[13px] leading-5 text-muted">{k}</div>
                    <div className={cn("num mt-2 text-[32px] font-bold leading-10", c)}>{v}</div>
                    <div className="mt-1.5 text-[13px] leading-5 text-faint">{note}</div>
                  </div>
                )) : null}
              </div>
            </Card>
          </div>
        </section>

        {/* ---------------------------------------------- ring detail ----------- */}
        <section>
          <H2 title="Ring-level evaluation" sub="Order-level metrics can hide a ring that was half-detected. This is the cluster view." />
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="dt">
                <thead>
                  <tr>
                    <th>Planted ring</th><th>Members in held-out</th><th>Detected as</th>
                    <th>Ring score</th><th>Jaccard</th><th>Member recall</th><th>Caught</th>
                  </tr>
                </thead>
                <tbody>
                  {m.abuse_ring.ring_level.map((r) => (
                    <tr key={r.truth_ring}>
                      <td className="num font-medium">{r.truth_ring}</td>
                      <td className="num">{r.members_in_heldout.length}</td>
                      <td className="num text-muted">{r.detected_ring ?? "—"}</td>
                      <td className="num">{r.ring_score.toFixed(3)}</td>
                      <td className="num">{r.jaccard.toFixed(3)}</td>
                      <td className="num">{r.member_recall.toFixed(3)}</td>
                      <td>
                        {r.caught
                          ? <span className="rounded-pill bg-ink px-2.5 py-1 text-[13px] font-medium leading-4 text-white">Yes</span>
                          : <span className="rounded-pill bg-soft px-2.5 py-1 text-[13px] font-medium leading-4 text-muted">No</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex gap-3 border-t border-line px-6 py-5">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-review" />
              <p className="text-[14px] leading-5 text-muted">
                Jaccard is below 1.0 because the detected cluster contains one order the
                planted ring does not: <strong className="text-ink">ORD_GOOD_042</strong>, a real
                customer who lives five doors from the ring in the same building. The address
                matcher treats “House 157, Park Street” and “House 162, Park Street” as one place. That is
                a genuine false positive, it is why ring precision is{" "}
                {m.abuse_ring.order_level.precision.toFixed(3)} and not 1.000, and it is exactly
                the case the human-override flow exists for.
              </p>
            </div>
          </Card>
        </section>

        {/* ---------------------------------------------- failures -------------- */}
        <section>
          <H2 title="What we got wrong" sub="Real held-out mistakes, listed unedited" />
          <div className="grid gap-6 lg:grid-cols-2">
            <FailureList
              title="False positives"
              subtitle="Good orders the model rated high-risk. Each one costs the merchant a sale."
              icon={<XCircle size={18} className="text-ink" />}
              cases={m.failure_analysis.false_positives}
              tone="block"
            />
            <FailureList
              title="False negatives"
              subtitle="Returns that scored below the threshold and shipped anyway."
              icon={<AlertTriangle size={18} className="text-review" />}
              cases={m.failure_analysis.false_negatives}
              tone="review"
            />
          </div>
          <p className="mt-4 max-w-3xl text-[14px] leading-5 text-muted">{m.failure_analysis.note}</p>
        </section>

        {/* ---------------------------------------------- importances ----------- */}
        <section>
          <H2 title="What the model actually leans on" sub="XGBoost gain importance, from the trained artifact" />
          <Card>
            <div className="h-[280px] px-4 pb-4 pt-6">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={importances} layout="vertical" margin={{ left: 92, right: 20, top: 0, bottom: 0 }}>
                  <CartesianGrid horizontal={false} stroke={CHART.grid} />
                  <XAxis type="number" stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis type="category" dataKey="name" stroke={CHART.body} fontSize={12}
                         width={190} tickLine={false} axisLine={false} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: CHART.cursor }} />
                  <Bar dataKey="gain" fill={CHART.ink} radius={[0, 3, 3, 0]} barSize={15} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>
        </section>

        {/* ---------------------------------------------- limitations ----------- */}
        <section>
          <H2 title="Limitations we are not hiding" sub="Written into ml/metrics.md by the evaluation script itself" />
          <div className="grid gap-6 lg:grid-cols-2">
            {m.limitations.map((l, i) => (
              <div key={i} className="flex gap-4 border-t-2 border-ink pt-5">
                <span className="num shrink-0 text-[14px] font-medium text-ink">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <p className="text-[16px] leading-6 text-muted">{l}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function H2({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="mb-6 max-w-3xl">
      <h2 className="text-[32px] font-bold leading-10 tracking-tight text-ink">{title}</h2>
      <p className="mt-2 text-[16px] leading-6 text-muted">{sub}</p>
    </div>
  );
}

function Row({ k, v, tone = "default" }: { k: string; v: string; tone?: "default" | "good" | "warn" | "bad" }) {
  const dot = { default: "bg-faint", good: "bg-allow", warn: "bg-review", bad: "bg-ink" };
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3 last:border-0">
      <span className="flex items-center gap-2 text-[14px] leading-5 text-muted">
        <span className={cn("h-1.5 w-1.5 rounded-pill", dot[tone])} />
        {k}
      </span>
      <span className="num text-[16px] font-medium leading-5 text-ink">{v}</span>
    </div>
  );
}

function Mini({ label, value, tone }: { label: string; value: string; tone: "default" | "good" | "warn" | "bad" | "accent" }) {
  const dot = { default: "bg-faint", good: "bg-allow", warn: "bg-review", bad: "bg-ink", accent: "bg-hold" };
  return (
    <div className="rounded-xl bg-soft px-4 py-3">
      <div className="flex items-center gap-2">
        <span className={cn("h-1.5 w-1.5 rounded-pill", dot[tone])} />
        <span className="text-[13px] leading-4 text-muted">{label}</span>
      </div>
      <div className="num mt-2 text-[20px] font-bold leading-7 text-ink">{value}</div>
    </div>
  );
}

/** Native range input, restyled to the pill language. The thumb is the black pill. */
function Slider({ label, value, min, max, step, onChange, hint }: {
  label: string; value: number; min: number; max: number; step: number;
  onChange: (v: number) => void; hint: string;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-4">
        <span className="text-[16px] font-medium leading-5 text-ink">{label}</span>
        <span className="num text-[24px] font-bold leading-8 text-ink">{value.toFixed(2)}</span>
      </div>
      <input
        type="range" min={min} max={max} step={step} value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-4 h-1.5 w-full cursor-pointer appearance-none rounded-pill bg-line accent-black"
      />
      <p className="mt-3 text-[13px] leading-5 text-muted">{hint}</p>
    </div>
  );
}

function FailureList({ title, subtitle, icon, cases, tone }: {
  title: string; subtitle: string; icon: React.ReactNode; cases: FailureCase[]; tone: "block" | "review";
}) {
  return (
    <Card>
      <CardHeader title={<span className="flex items-center gap-2">{icon}{title}</span>} hint={subtitle} />
      <div className="divide-y divide-line">
        {cases.map((c) => (
          <div key={c.order_id} className="px-6 py-5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="num text-[16px] font-medium text-ink">{c.order_id}</span>
              <span className={cn("num inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-[13px] leading-4",
                tone === "block" ? "bg-ink text-white" : "bg-soft text-ink")}>
                p={c.return_prob.toFixed(3)}
              </span>
              <DecisionBadge decision={c.decision} size="sm" />
              <span className="text-[13px] text-muted">{inr(c.order_value)} · {c.payment_method}</span>
              <span className="text-[13px] text-faint">{c.city_state}</span>
            </div>
            <ul className="mt-3 space-y-1.5">
              {c.reasons.slice(0, 3).map((r, i) => (
                <li key={i} className="flex gap-2.5 text-[14px] leading-5 text-muted">
                  <span className="mt-2 h-1 w-1 shrink-0 rounded-pill bg-faint" />
                  {r}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!cases.length ? (
          <div className="px-6 py-12 text-center text-[14px] leading-5 text-muted">
            None at this threshold.
          </div>
        ) : null}
      </div>
    </Card>
  );
}

function MoneyTip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-line bg-surface px-4 py-3 shadow-pop">
      <div className="num mb-2 text-[13px] font-medium text-ink">threshold {label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-6 text-[13px] leading-5">
          <span className="flex items-center gap-2 text-muted">
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: p.stroke }} />
            {p.name}
          </span>
          <span className="num text-ink">{inr(p.value)}</span>
        </div>
      ))}
    </div>
  );
}
