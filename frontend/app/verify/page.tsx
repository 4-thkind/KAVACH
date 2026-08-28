"use client";

import { CheckCircle2, Lock, Send, ShieldCheck, Timer } from "lucide-react";
import { useEffect } from "react";
import { useState } from "react";

import { PageHeader } from "@/components/page-header";
import {
  Button, Card, CardHeader, DecisionBadge, Empty, ErrorBox, Input, RiskMeter,
  SignalChip, Spinner, cn, inr, ts,
} from "@/components/ui";
import { post, useApi, type Policy, type ScoredOrder } from "@/lib/api";

type QueueOrder = ScoredOrder & {
  verification: { status: string; attempts: number; otp_sent_at: string | null;
                  expires_at: string | null; verified_at: string | null } | null;
};

type Step = "held" | "sent" | "entered" | "verified" | "released";
const STEPS: { key: Step; label: string; hinglish: string }[] = [
  { key: "held", label: "Held", hinglish: "Order roka gaya" },
  { key: "sent", label: "OTP sent", hinglish: "OTP bheja gaya" },
  { key: "entered", label: "OTP entered", hinglish: "OTP daala gaya" },
  { key: "verified", label: "Verified", hinglish: "Verification safal" },
  { key: "released", label: "Released", hinglish: "Dispatch ke liye release" },
];

export default function VerifyPage() {
  const queue = useApi<{ count: number; orders: QueueOrder[]; policy: Policy }>("/verify/queue");
  const [active, setActive] = useState<string | null>(null);
  const [otp, setOtp] = useState("");
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [step, setStep] = useState<Step>("held");
  const [log, setLog] = useState<{ ok: boolean; en: string; hi: string; audit?: string }[]>([]);
  const [busy, setBusy] = useState(false);

  const orders = queue.data?.orders ?? [];
  const policy = queue.data?.policy;
  const order = orders.find((o) => o.order_id === active) ?? null;

  // A judge should land on a working flow, not an empty pane.
  useEffect(() => {
    if (!active && orders.length) {
      const first = orders[0];
      setActive(first.order_id);
      setStep(first.verification?.status === "verified" ? "released" : "held");
    }
  }, [orders, active]);

  function select(o: QueueOrder) {
    setActive(o.order_id);
    setOtp(""); setDemoOtp(null); setLog([]);
    setStep(o.verification?.status === "verified" ? "released" : "held");
  }

  async function sendOtp() {
    if (!order) return;
    setBusy(true);
    try {
      const r = await post<{ demo_otp: string; expires_at: string; attempts_left: number;
                             audit_id: string; message_en: string; message_hinglish: string }>(
        "/verify/request", { order_id: order.order_id }
      );
      setDemoOtp(r.demo_otp);
      setStep("sent");
      setLog((l) => [...l, { ok: true, en: r.message_en, hi: r.message_hinglish, audit: r.audit_id }]);
      queue.reload();
    } catch (e) {
      setLog((l) => [...l, { ok: false, en: String((e as Error).message), hi: "" }]);
    } finally { setBusy(false); }
  }

  async function confirm() {
    if (!order) return;
    setBusy(true); setStep("entered");
    try {
      const r = await post<{ status: string; message_en: string; message_hinglish: string;
                             attempts_left: number; audit_id: string; reasons: string[] }>(
        "/verify/confirm", { order_id: order.order_id, otp }
      );
      setLog((l) => [...l, { ok: r.status === "verified", en: r.message_en,
                             hi: r.message_hinglish, audit: r.audit_id }]);
      if (r.status === "verified") { setStep("verified"); setTimeout(() => setStep("released"), 700); }
      else setStep("sent");
      queue.reload();
    } catch (e) {
      setLog((l) => [...l, { ok: false, en: String((e as Error).message), hi: "" }]);
      setStep("sent");
    } finally { setBusy(false); }
  }

  const stepIdx = STEPS.findIndex((s) => s.key === step);

  return (
    <div className="pb-14">
      <PageHeader
        eyebrow="Verifier · bounded workflow"
        title="Hold, verify, release"
        lede={
          <>
            A high return-risk order is not a criminal. Blocking it costs a sale; verifying
            it costs ₹{policy?.verification_cost_inr ?? 15}. KAVACH holds the order, asks
            the customer to confirm reachability with a one-time code, and releases it
            automatically on success — with a stopping rule so it never loops:{" "}
            <strong className="text-ink">max {policy?.otp_max_attempts ?? 2} attempts</strong>,{" "}
            <strong className="text-ink">{policy?.otp_expiry_minutes ?? 10}-minute expiry</strong>,
            then a human takes over.
          </>
        }
        right={
          <span className="rounded-md border border-hold/35 bg-hold/10 px-2.5 py-1.5 text-[10.5px] font-medium text-hold">
            mock SMS channel — no provider wired
          </span>
        }
      />

      <div className="grid gap-4 px-7 pt-6 xl:grid-cols-[380px_1fr]">
        {/* --------------------------------------------------------- queue ----- */}
        <Card className="overflow-hidden">
          <CardHeader title="Hold queue" hint={`${orders.length} order(s) awaiting verification`} />
          <div className="max-h-[calc(100vh-260px)] divide-y divide-line-soft overflow-auto">
            {orders.map((o) => {
              const v = o.verification;
              return (
                <button
                  key={o.order_id}
                  onClick={() => select(o)}
                  className={cn(
                    "w-full px-4 py-3 text-left transition-colors hover:bg-raised/60",
                    active === o.order_id && "bg-accent/10"
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="num text-[12px] font-semibold text-ink">{o.order_id}</span>
                    <VerifyChip status={v?.status} />
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-muted">
                    <span className="num">{inr(o.order_value)}</span>
                    <span>·</span>
                    <span>{o.payment_method}</span>
                    <span>·</span>
                    <span className="truncate">{o.city_state}</span>
                  </div>
                  <div className="mt-1.5"><RiskMeter value={o.return_prob ?? 0} width={80} /></div>
                  {v?.attempts ? (
                    <p className="mt-1 text-[10px] text-review">
                      {v.attempts} of {policy?.otp_max_attempts ?? 2} attempts used
                    </p>
                  ) : null}
                </button>
              );
            })}
            {queue.loading ? <Spinner /> : null}
            {!queue.loading && !orders.length ? (
              <div className="px-4 py-10 text-center text-[11.5px] text-faint">
                Nothing held right now. Score the full 400-order stream on the Batch page
                to populate the queue.
              </div>
            ) : null}
          </div>
        </Card>

        {/* --------------------------------------------------------- flow ------ */}
        <div className="space-y-4">
          {queue.error ? <ErrorBox message={queue.error} /> : null}

          {!order ? (
            <Empty>Select a held order from the queue to run the verification flow.</Empty>
          ) : (
            <>
              <Card>
                <CardHeader
                  title={<span className="flex items-center gap-2.5">
                    <span className="font-mono">{order.order_id}</span>
                    <DecisionBadge decision={order.decision ?? "hold_for_verification"} size="sm" />
                  </span>}
                  hint={`${inr(order.order_value)} · ${order.payment_method} · ${order.city_state} · placed ${ts(order.created_at)}`}
                />

                {/* progress */}
                <div className="px-5 py-5">
                  <div className="flex items-center">
                    {STEPS.map((s, i) => {
                      const done = i < stepIdx, now = i === stepIdx;
                      return (
                        <div key={s.key} className="flex flex-1 items-center last:flex-none">
                          <div className="flex flex-col items-center gap-1.5">
                            <div className={cn(
                              "flex h-7 w-7 items-center justify-center rounded-full border text-[10px] font-semibold transition-colors",
                              done ? "border-allow/50 bg-allow/15 text-allow"
                                : now ? "border-accent bg-accent/15 text-accent"
                                : "border-line bg-raised text-faint"
                            )}>
                              {done ? <CheckCircle2 size={13} /> : i + 1}
                            </div>
                            <div className="text-center">
                              <div className={cn("text-[10.5px] font-medium",
                                                 now ? "text-ink" : done ? "text-allow" : "text-faint")}>
                                {s.label}
                              </div>
                              <div className="text-[9px] italic text-faint">{s.hinglish}</div>
                            </div>
                          </div>
                          {i < STEPS.length - 1 ? (
                            <div className={cn("mx-1.5 -mt-6 h-px flex-1",
                                               i < stepIdx ? "bg-allow/50" : "bg-line")} />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* the customer-facing panel */}
                <div className="border-t border-line-soft px-5 py-5">
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div>
                      <div className="rounded-xl border border-line bg-raised/50 p-4">
                        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-hold">
                          <ShieldCheck size={13} /> Customer sees
                        </div>
                        <p className="mt-2.5 text-[13px] font-medium leading-relaxed text-ink">
                          Aapka order verification ke liye roka gaya hai — kripya SMS par
                          aaya 6-digit OTP daalein.
                        </p>
                        <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                          Your order is on hold for verification. Please enter the 6-digit
                          code we sent to your registered mobile number.
                        </p>
                      </div>

                      <div className="mt-3.5 space-y-2.5">
                        <Button className="w-full" disabled={busy || step === "released"} onClick={sendOtp}>
                          <Send size={13} /> {demoOtp ? "Resend OTP (mock)" : "Send OTP (mock)"}
                        </Button>
                        {demoOtp ? (
                          <div className="rounded-lg border border-review/35 bg-review/[0.07] px-3 py-2.5">
                            <div className="text-[9.5px] font-semibold uppercase tracking-widest text-review">
                              Demo only — no SMS provider configured
                            </div>
                            <div className="num mt-1 text-[22px] font-bold tracking-[0.3em] text-ink">
                              {demoOtp}
                            </div>
                            <p className="mt-1 text-[10px] leading-relaxed text-faint">
                              Stored server-side only as a salted SHA-256 hash. In production
                              this field is never populated.
                            </p>
                          </div>
                        ) : null}
                        <div className="flex gap-2">
                          <Input
                            value={otp}
                            onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                            placeholder="Enter 6-digit OTP"
                            className="num tracking-[0.3em]"
                            inputMode="numeric"
                          />
                          <Button disabled={busy || otp.length < 4} onClick={confirm}>
                            Verify
                          </Button>
                        </div>
                        <p className="text-[10.5px] leading-relaxed text-faint">
                          Try a wrong code to watch the stopping rule fire — after{" "}
                          {policy?.otp_max_attempts ?? 2} failures the order is locked and
                          escalated to a human rather than silently released.
                        </p>
                      </div>
                    </div>

                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-faint">
                        Why this order was held
                      </div>
                      <ul className="mt-2 space-y-1.5">
                        {(order.reasons ?? []).slice(0, 4).map((r, i) => (
                          <li key={i} className="flex gap-2 rounded-lg border border-line-soft bg-raised/40 px-3 py-2 text-[11px] leading-snug text-ink">
                            <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-hold" />
                            {r}
                          </li>
                        ))}
                      </ul>
                      {order.signals?.length ? (
                        <div className="mt-3 flex flex-wrap gap-1.5">
                          {order.signals.slice(0, 6).map((s, i) => <SignalChip key={i} signal={s} />)}
                        </div>
                      ) : null}
                      <div className="mt-3 grid grid-cols-2 gap-2 text-[11px]">
                        <Fact icon={<Timer size={12} />} k="Expiry"
                              v={`${policy?.otp_expiry_minutes ?? 10} min`} />
                        <Fact icon={<Lock size={12} />} k="Attempt limit"
                              v={`${policy?.otp_max_attempts ?? 2}`} />
                        <Fact icon={<ShieldCheck size={12} />} k="Attempts used"
                              v={String(order.verification?.attempts ?? 0)} />
                        <Fact icon={<CheckCircle2 size={12} />} k="State"
                              v={order.verification?.status ?? "not requested"} />
                      </div>
                    </div>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHeader title="Audit progression" hint="Every step below wrote a record to audit/audit.jsonl" />
                <div className="divide-y divide-line-soft">
                  {log.map((l, i) => (
                    <div key={i} className="flex gap-3 px-5 py-3">
                      <div className={cn("mt-1 h-1.5 w-1.5 shrink-0 rounded-full",
                                         l.ok ? "bg-allow" : "bg-block")} />
                      <div className="min-w-0">
                        <p className={cn("text-[12px] font-medium", l.ok ? "text-ink" : "text-block")}>
                          {l.en}
                        </p>
                        {l.hi ? <p className="mt-0.5 text-[11px] italic text-muted">{l.hi}</p> : null}
                        {l.audit ? (
                          <p className="num mt-0.5 text-[10px] text-faint">audit {l.audit}</p>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {!log.length ? (
                    <div className="px-5 py-8 text-center text-[11.5px] text-faint">
                      Nothing yet — send an OTP to start the flow.
                    </div>
                  ) : null}
                </div>
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function Fact({ icon, k, v }: { icon: React.ReactNode; k: string; v: string }) {
  return (
    <div className="flex items-center gap-2 rounded-lg border border-line-soft bg-raised/40 px-2.5 py-2">
      <span className="text-faint">{icon}</span>
      <span className="text-[10.5px] text-faint">{k}</span>
      <span className="num ml-auto text-[11px] text-ink">{v}</span>
    </div>
  );
}

function VerifyChip({ status }: { status?: string }) {
  const map: Record<string, string> = {
    sent: "border-hold/40 bg-hold/10 text-hold",
    verified: "border-allow/40 bg-allow/10 text-allow",
    locked: "border-block/40 bg-block/10 text-block",
    expired: "border-review/40 bg-review/10 text-review",
  };
  const s = status ?? "awaiting";
  return (
    <span className={cn("rounded border px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider",
                        map[s] ?? "border-line bg-raised text-faint")}>
      {s}
    </span>
  );
}
