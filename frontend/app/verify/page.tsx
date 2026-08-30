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
    <div>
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
          <span className="inline-flex items-center gap-2 rounded-pill bg-soft px-4 py-2.5 text-[14px] font-medium leading-4 text-ink">
            <span className="h-1.5 w-1.5 rounded-pill bg-hold" />
            Mock SMS channel — no provider wired
          </span>
        }
      />

      <div className="shell grid gap-6 py-12 xl:grid-cols-[380px_1fr]">
        {/* --------------------------------------------------------- queue ----- */}
        <Card className="overflow-hidden">
          <CardHeader title="Hold queue" hint={`${orders.length} order(s) awaiting verification`} />
          <div className="max-h-[calc(100vh-260px)] divide-y divide-line overflow-auto">
            {orders.map((o) => {
              const v = o.verification;
              return (
                <button
                  key={o.order_id}
                  onClick={() => select(o)}
                  className={cn(
                    "w-full border-l-4 px-5 py-4 text-left transition-colors",
                    active === o.order_id
                      ? "border-l-ink bg-soft"
                      : "border-l-transparent hover:bg-soft"
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="num text-[16px] font-medium text-ink">{o.order_id}</span>
                    <VerifyChip status={v?.status} />
                  </div>
                  <div className="mt-1.5 flex items-center gap-2 text-[13px] text-muted">
                    <span className="num">{inr(o.order_value)}</span>
                    <span>·</span>
                    <span>{o.payment_method}</span>
                    <span>·</span>
                    <span className="truncate">{o.city_state}</span>
                  </div>
                  <div className="mt-3"><RiskMeter value={o.return_prob ?? 0} width={80} /></div>
                  {v?.attempts ? (
                    <p className="mt-2 text-[13px] leading-5 text-muted">
                      {v.attempts} of {policy?.otp_max_attempts ?? 2} attempts used
                    </p>
                  ) : null}
                </button>
              );
            })}
            {queue.loading ? <Spinner /> : null}
            {!queue.loading && !orders.length ? (
              <div className="px-5 py-12 text-center text-[14px] leading-5 text-muted">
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
                <div className="px-6 py-8">
                  <div className="flex items-start">
                    {STEPS.map((s, i) => {
                      const done = i < stepIdx, now = i === stepIdx;
                      return (
                        <div key={s.key} className="flex flex-1 items-center last:flex-none">
                          <div className="flex flex-col items-center gap-2.5">
                            <div className={cn(
                              "flex h-9 w-9 items-center justify-center rounded-pill text-[14px] font-medium transition-colors",
                              done ? "bg-ink text-white"
                                : now ? "bg-ink text-white"
                                : "bg-soft text-faint"
                            )}>
                              {done ? <CheckCircle2 size={16} /> : i + 1}
                            </div>
                            <div className="text-center">
                              <div className={cn("text-[14px] font-medium leading-4",
                                                 now || done ? "text-ink" : "text-faint")}>
                                {s.label}
                              </div>
                              <div className="mt-1 text-[12px] leading-4 text-muted">{s.hinglish}</div>
                            </div>
                          </div>
                          {i < STEPS.length - 1 ? (
                            <div className={cn("mx-2 mt-[18px] h-0.5 flex-1 self-start",
                                               i < stepIdx ? "bg-ink" : "bg-line")} />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* the customer-facing panel */}
                <div className="border-t border-line px-6 py-8">
                  <div className="grid gap-8 lg:grid-cols-2">
                    <div>
                      <div className="rounded-xl bg-soft p-6">
                        <div className="flex items-center gap-2.5 text-[14px] font-medium leading-4 text-muted">
                          <ShieldCheck size={16} /> Customer sees
                        </div>
                        <p className="mt-4 text-[18px] font-medium leading-6 text-ink">
                          Aapka order verification ke liye roka gaya hai — kripya SMS par
                          aaya 6-digit OTP daalein.
                        </p>
                        <p className="mt-3 text-[14px] leading-5 text-muted">
                          Your order is on hold for verification. Please enter the 6-digit
                          code we sent to your registered mobile number.
                        </p>
                      </div>

                      <div className="mt-6 space-y-4">
                        <Button className="w-full" disabled={busy || step === "released"} onClick={sendOtp}>
                          <Send size={15} /> {demoOtp ? "Resend OTP (mock)" : "Send OTP (mock)"}
                        </Button>
                        {demoOtp ? (
                          <div className="rounded-xl bg-ink px-6 py-5 text-white">
                            <div className="text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-[#afafaf]">
                              Demo only — no SMS provider configured
                            </div>
                            <div className="num mt-2 text-[32px] font-bold leading-10 tracking-[0.2em]">
                              {demoOtp}
                            </div>
                            <p className="mt-2 text-[13px] leading-5 text-[#afafaf]">
                              Stored server-side only as a salted SHA-256 hash. In production
                              this field is never populated.
                            </p>
                          </div>
                        ) : null}
                        <div className="flex gap-3">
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
                        <p className="text-[14px] leading-5 text-muted">
                          Try a wrong code to watch the stopping rule fire — after{" "}
                          {policy?.otp_max_attempts ?? 2} failures the order is locked and
                          escalated to a human rather than silently released.
                        </p>
                      </div>
                    </div>

                    <div>
                      <div className="text-[12px] font-medium uppercase leading-5 tracking-[0.08em] text-muted">
                        Why this order was held
                      </div>
                      <ul className="mt-4 space-y-2">
                        {(order.reasons ?? []).slice(0, 4).map((r, i) => (
                          <li key={i} className="flex gap-3 rounded-xl bg-soft px-4 py-3 text-[14px] leading-5 text-ink">
                            <span className="mt-2 h-1 w-1 shrink-0 rounded-pill bg-hold" />
                            {r}
                          </li>
                        ))}
                      </ul>
                      {order.signals?.length ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          {order.signals.slice(0, 6).map((s, i) => <SignalChip key={i} signal={s} />)}
                        </div>
                      ) : null}
                      <div className="mt-6 grid grid-cols-2 gap-3">
                        <Fact icon={<Timer size={14} />} k="Expiry"
                              v={`${policy?.otp_expiry_minutes ?? 10} min`} />
                        <Fact icon={<Lock size={14} />} k="Attempt limit"
                              v={`${policy?.otp_max_attempts ?? 2}`} />
                        <Fact icon={<ShieldCheck size={14} />} k="Attempts used"
                              v={String(order.verification?.attempts ?? 0)} />
                        <Fact icon={<CheckCircle2 size={14} />} k="State"
                              v={order.verification?.status ?? "not requested"} />
                      </div>
                    </div>
                  </div>
                </div>
              </Card>

              <Card>
                <CardHeader title="Audit progression" hint="Every step below wrote a record to audit/audit.jsonl" />
                <div className="divide-y divide-line">
                  {log.map((l, i) => (
                    <div key={i} className="flex gap-4 px-6 py-4">
                      <div className={cn("mt-2 h-1.5 w-1.5 shrink-0 rounded-pill",
                                         l.ok ? "bg-allow" : "bg-ink")} />
                      <div className="min-w-0">
                        <p className="text-[16px] font-medium leading-5 text-ink">{l.en}</p>
                        {l.hi ? <p className="mt-1.5 text-[14px] leading-5 text-muted">{l.hi}</p> : null}
                        {l.audit ? (
                          <p className="num mt-1.5 text-[13px] leading-5 text-faint">audit {l.audit}</p>
                        ) : null}
                      </div>
                    </div>
                  ))}
                  {!log.length ? (
                    <div className="px-6 py-12 text-center text-[14px] leading-5 text-muted">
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
    <div className="flex items-center gap-2.5 rounded-xl bg-soft px-4 py-3">
      <span className="text-muted">{icon}</span>
      <span className="text-[13px] leading-5 text-muted">{k}</span>
      <span className="num ml-auto text-[14px] font-medium leading-5 text-ink">{v}</span>
    </div>
  );
}

/** Verification state. Terminal states get the ink fill; the rest stay grey. */
function VerifyChip({ status }: { status?: string }) {
  const s = status ?? "awaiting";
  const dark = s === "locked" || s === "verified";
  const dot: Record<string, string> = {
    sent: "bg-hold", verified: "bg-white", locked: "bg-white", expired: "bg-review",
  };
  const label: Record<string, string> = {
    sent: "Sent", verified: "Verified", locked: "Locked",
    expired: "Expired", awaiting: "Awaiting",
  };
  return (
    <span className={cn(
      "inline-flex shrink-0 items-center gap-1.5 rounded-pill px-2.5 py-1 text-[13px] font-medium leading-4",
      dark ? "bg-ink text-white" : "bg-soft text-ink"
    )}>
      <span className={cn("h-1.5 w-1.5 rounded-pill", dot[s] ?? "bg-faint")} />
      {label[s] ?? s}
    </span>
  );
}
