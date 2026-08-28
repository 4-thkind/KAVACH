"use client";

import { FileText, Gavel, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import {
  Button, Card, DecisionBadge, Drawer, Input, KV, RiskMeter, Section, SignalChip,
  inr2, pct, ts,
} from "@/components/ui";
import { API, post, type ScoredOrder } from "@/lib/api";

/**
 * Order detail slide-over: the exact features, the ranked model contributions, the
 * reasons, and the actions a reviewer can take. This is where "explainable" stops
 * being a claim and becomes a screen.
 */
export function OrderDrawer({ order, open, onClose, onChanged }: {
  order: ScoredOrder | null;
  open: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [reviewer, setReviewer] = useState("ops.riya");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  if (!order) return null;

  const contribs = (order.top_contributions ?? []).slice(0, 8);
  const maxAbs = Math.max(0.001, ...contribs.map((c) => Math.abs(c.contribution)));

  async function act(kind: "override" | "verify" | "evidence", newDecision?: string) {
    if (!order) return;
    setBusy(kind);
    setMsg(null);
    try {
      if (kind === "override") {
        if (reason.trim().length < 3) throw new Error("A written justification is required");
        const r = await post<{ audit_id: string }>("/audit/override", {
          order_id: order.order_id, new_decision: newDecision, reason, reviewer,
        });
        setMsg({ ok: true, text: `Override recorded as ${r.audit_id}. Original decision retained.` });
      } else if (kind === "verify") {
        const r = await post<{ demo_otp?: string }>("/verify/request", { order_id: order.order_id });
        setMsg({ ok: true, text: `OTP dispatched (mock). Demo code ${r.demo_otp}. Complete it on the Verify page.` });
      } else {
        const r = await post<{ files: { pdf: string | null; json: string } }>(
          `/evidence/${order.order_id}`
        );
        setMsg({ ok: true, text: `Evidence packet written to ${r.files.pdf ?? r.files.json}` });
      }
      onChanged?.();
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={660}
      title={
        <span className="flex items-center gap-2.5">
          <span className="font-mono">{order.order_id}</span>
          <DecisionBadge decision={order.decision} size="sm" />
          {order.label_chargeback ? (
            <span className="rounded border border-verified/40 bg-verified/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-wider text-verified">
              charged back
            </span>
          ) : null}
        </span>
      }
      subtitle={`${order.city_state} · ${order.payment_method} · ${inr2(order.order_value)} · ${ts(order.created_at)}`}
    >
      <Section title="Risk">
        <div className="grid grid-cols-2 gap-3">
          <Card className="p-3.5">
            <div className="text-[10px] uppercase tracking-widest text-faint">Return probability</div>
            <div className="mt-2"><RiskMeter value={order.return_prob} width={110} /></div>
            <p className="mt-2 text-[10.5px] leading-snug text-faint">
              Calibrated — read it as “this many orders in a hundred like this come back”.
            </p>
          </Card>
          <Card className="p-3.5">
            <div className="text-[10px] uppercase tracking-widest text-faint">Ring linkage</div>
            {order.is_ring ? (
              <>
                <div className="mt-2"><RiskMeter value={order.ring_score} width={110} /></div>
                <Link href={`/ring/${order.ring_id}`} className="mt-2 inline-block text-[11px] text-accent hover:underline">
                  Open {order.ring_id} graph →
                </Link>
              </>
            ) : (
              <p className="mt-3 text-[11.5px] text-muted">
                Not linked to any detected cluster.
              </p>
            )}
          </Card>
        </div>
      </Section>

      <Section title={`Why this decision (${order.reasons?.length ?? 0} reasons)`}>
        <ul className="space-y-1.5">
          {(order.reasons ?? []).map((r, i) => (
            <li key={i} className="flex gap-2.5 rounded-lg border border-line-soft bg-raised/40 px-3 py-2">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
              <span className="text-[11.5px] leading-relaxed text-ink">{r}</span>
            </li>
          ))}
        </ul>
      </Section>

      {order.signals?.length ? (
        <Section title="Contributing signals">
          <div className="flex flex-wrap gap-1.5">
            {order.signals.map((s, i) => <SignalChip key={i} signal={s} />)}
          </div>
        </Section>
      ) : null}

      {contribs.length ? (
        <Section title="Model contributions (exact SHAP values)">
          <div className="space-y-1.5">
            {contribs.map((c) => {
              const w = (Math.abs(c.contribution) / maxAbs) * 100;
              const pos = c.contribution > 0;
              return (
                <div key={c.feature} className="flex items-center gap-2.5">
                  <span className="w-[190px] shrink-0 truncate font-mono text-[10.5px] text-muted">
                    {c.feature}
                  </span>
                  <span className="w-11 shrink-0 text-right font-mono text-[10.5px] text-faint">
                    {Number.isInteger(c.value) ? c.value : c.value.toFixed(2)}
                  </span>
                  <div className="flex h-3.5 flex-1 items-center">
                    <div className="flex w-1/2 justify-end">
                      {!pos ? <div className="h-1.5 rounded-l-full bg-allow/70" style={{ width: `${w}%` }} /> : null}
                    </div>
                    <div className="h-3 w-px bg-line" />
                    <div className="w-1/2">
                      {pos ? <div className="h-1.5 rounded-r-full bg-block/75" style={{ width: `${w}%` }} /> : null}
                    </div>
                  </div>
                  <span className={`w-14 shrink-0 text-right font-mono text-[10.5px] ${pos ? "text-block" : "text-allow"}`}>
                    {c.contribution > 0 ? "+" : ""}{c.contribution.toFixed(3)}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[10.5px] text-faint">
            Red pushes the return probability up, green pushes it down. Values are the
            booster’s exact per-feature contributions, not an approximation.
          </p>
        </Section>
      ) : null}

      {order.features ? (
        <Section title="Feature vector at scoring time">
          <Card className="px-3.5 py-1">
            {Object.entries(order.features).map(([k, v]) => (
              <KV key={k} k={k} v={String(v)} mono />
            ))}
          </Card>
        </Section>
      ) : null}

      <Section title="Order record">
        <Card className="px-3.5 py-1">
          <KV k="Customer" v={order.customer_id ?? "—"} mono />
          <KV k="Phone (masked)" v={order.phone ?? "—"} mono />
          <KV k="UPI VPA" v={order.vpa || "—"} mono />
          <KV k="Shipping address" v={order.address_text ?? "—"} />
          <KV k="Pincode" v={order.pincode} mono />
          <KV k="Audit ID" v={order.audit_id ?? "—"} mono />
          {order.label_return !== undefined ? (
            <KV
              k="Ground truth"
              v={
                <span className="text-[11px]">
                  returned={order.label_return} · ring={order.label_abuse_ring} · chargeback=
                  {order.label_chargeback}
                </span>
              }
              mono
            />
          ) : null}
        </Card>
      </Section>

      <Section title="Actions — every one of these is audit logged">
        <div className="space-y-2.5">
          <div className="grid grid-cols-2 gap-2">
            <Input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Reviewer name" />
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Justification (required to override)" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="success" disabled={busy !== null} onClick={() => act("override", "allow")}>
              <Gavel size={13} /> Override → ALLOW
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => act("override", "review")}>
              Override → REVIEW
            </Button>
            <Button variant="danger" disabled={busy !== null} onClick={() => act("override", "block")}>
              Override → BLOCK
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => act("verify")}>
              <ShieldCheck size={13} /> Send OTP
            </Button>
            <Button variant="outline" disabled={busy !== null} onClick={() => act("evidence")}>
              <FileText size={13} /> Build evidence packet
            </Button>
            <a
              href={`${API}/evidence/${order.order_id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-8.5 items-center rounded-lg border border-line bg-raised px-3.5 text-[12.5px] text-muted hover:text-ink"
            >
              Open packet PDF
            </a>
          </div>
          {msg ? (
            <p className={`text-[11.5px] ${msg.ok ? "text-allow" : "text-block"}`}>{msg.text}</p>
          ) : null}
          <p className="text-[10.5px] leading-relaxed text-faint">
            An override never edits history. The original machine decision is retained and
            stamped with your name; a new record carrying the new decision is appended to
            the chain.
          </p>
        </div>
      </Section>
    </Drawer>
  );
}
