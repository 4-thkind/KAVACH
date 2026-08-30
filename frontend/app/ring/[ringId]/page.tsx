"use client";

import { ArrowLeft, Check, ShieldAlert } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import ReactFlow, {
  Background, BackgroundVariant, Controls, Handle, Position,
  type Edge, type Node, type NodeProps,
} from "reactflow";
import "reactflow/dist/style.css";
import {
  Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";

import { OrderDrawer } from "@/components/order-drawer";
import { PageHeader } from "@/components/page-header";
import {
  Button, Card, CardHeader, CHART, DecisionBadge, ErrorBox, Input, RiskMeter, Spinner,
  StatusChip, cn, inr, ts,
} from "@/components/ui";
import { post, useApi, type Ring, type ScoredOrder } from "@/lib/api";

/**
 * Edge colour encodes WHICH signal linked two orders — the whole point of the view, and
 * the one place four hues coexist. Print weights, so they sit on white without shouting.
 */
const EDGE_STYLE: Record<string, { color: string; label: string; dash?: string }> = {
  phone: { color: "#000000", label: "phone" },
  device_id: { color: "#1f4f8f", label: "device" },
  address_fuzzy: { color: "#8a5a00", label: "address", dash: "5 3" },
  vpa: { color: "#5b3d8f", label: "UPI VPA" },
};

export default function RingPage({ params }: { params: { ringId: string } }) {
  const { data: ring, error, loading, reload } = useApi<Ring>(`/rings/${params.ringId}`);
  const [selected, setSelected] = useState<ScoredOrder | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const [reviewer, setReviewer] = useState("ops.riya");
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const { nodes, edges } = useMemo(() => buildGraph(ring, focus), [ring, focus]);

  async function verdict(v: "confirmed_abuse" | "dismissed_fp") {
    setBusy(true); setMsg(null);
    try {
      const r = await post<{ audit_id: string; members_affected: number }>(
        `/rings/${params.ringId}/action`, { verdict: v, reviewer, note }
      );
      setMsg({
        ok: true,
        text: v === "confirmed_abuse"
          ? `Confirmed as abuse by ${reviewer}. ${r.members_affected} members stay blocked. Audit ${r.audit_id}.`
          : `Dismissed as a false positive by ${reviewer}. ${r.members_affected} member orders released for dispatch. Audit ${r.audit_id}.`,
      });
      reload();
    } catch (e) {
      setMsg({ ok: false, text: String((e as Error).message) });
    } finally { setBusy(false); }
  }

  if (error) return <div className="shell py-12"><ErrorBox message={error} /></div>;
  if (loading || !ring) return <div className="shell py-12"><Spinner label="Building graph" /></div>;

  const timeline = (ring.timeline ?? []).map((t, i) => ({
    idx: i + 1,
    order_id: t.order_id,
    label: t.order_id.replace("ORD_", ""),
    value: t.order_value,
    at: t.created_at,
  }));

  return (
    <div>
      <PageHeader
        eyebrow="Abuse-Ring Sentinel"
        title={`${ring.ring_id} — ${ring.size} linked orders, ${inr(ring.total_value)} exposure`}
        lede={
          <>
            Every edge below is a concrete shared identifier, not a similarity score you
            have to trust. Hover a node to isolate its links; click one to open the full
            decision for that order.
          </>
        }
        right={
          <div className="flex items-center gap-3">
            <StatusChip status={ring.status} reviewer={ring.reviewed_by} />
            <Link
              href="/ring"
              className="inline-flex h-10 items-center gap-2 rounded-pill bg-soft px-4 text-[16px] font-medium leading-5 text-ink transition-colors hover:bg-line"
            >
              <ArrowLeft size={15} /> All rings
            </Link>
          </div>
        }
      />

      <div className="shell grid items-start gap-6 py-12 xl:grid-cols-[1.6fr_1fr]">
        {/* ------------------------------------------------------- the graph --- */}
        <div className="space-y-6">
        <Card className="overflow-hidden">
          <CardHeader
            title="Shared-signal graph"
            hint={`${ring.edges?.length ?? 0} links across ${Object.keys(ring.signals ?? {}).length} signal type(s)`}
            right={
              <div className="flex flex-wrap items-center gap-4">
                {Object.entries(EDGE_STYLE).map(([k, s]) => (
                  <span key={k} className="flex items-center gap-2 text-[13px] leading-5 text-muted">
                    <svg width="18" height="4">
                      <line x1="0" y1="2" x2="18" y2="2" stroke={s.color} strokeWidth="2.5"
                            strokeDasharray={s.dash} />
                    </svg>
                    {s.label}
                  </span>
                ))}
              </div>
            }
          />
          <div className="h-[560px] bg-base">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              fitView
              fitViewOptions={{ padding: 0.22 }}
              minZoom={0.35}
              maxZoom={2}
              proOptions={{ hideAttribution: true }}
              onNodeMouseEnter={(_, n) => setFocus(n.id)}
              onNodeMouseLeave={() => setFocus(null)}
              onNodeClick={(_, n) => {
                const o = ring.nodes?.find((x) => x.order_id === n.id);
                if (o) setSelected(o as ScoredOrder);
              }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#e2e2e2" />
              <Controls showInteractive={false} position="bottom-left" />
            </ReactFlow>
          </div>
          <div className="border-t border-line px-6 py-4 text-[13px] leading-5 text-muted">
            Node colour is the order’s decision; the bar underneath each node is its return
            probability. A node with no incident edge of a given colour simply does not share
            that identifier.
          </div>
        </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Member orders" hint="Click a row for the full decision record" />
        <div className="max-h-[420px] overflow-auto">
          <table className="dt">
            <thead>
              <tr>
                <th className="w-[120px]">Order</th>
                <th className="w-[112px]">Placed</th>
                <th className="w-[96px]">Value</th>
                <th className="w-[92px]">Method</th>
                <th className="w-[124px]">Return risk</th>
                <th className="w-[104px]">Decision</th>
                <th>Address</th>
                <th className="w-[92px]">Pincode</th>
              </tr>
            </thead>
            <tbody>
              {(ring.nodes ?? []).map((n) => (
                <tr key={n.order_id} className="cursor-pointer" onClick={() => setSelected(n as ScoredOrder)}>
                  <td className="num font-medium">{n.order_id}</td>
                  <td className="num text-[13px] text-muted">{ts(n.created_at)}</td>
                  <td className="num">{inr(n.order_value)}</td>
                  <td className="text-[13px] text-muted">{n.payment_method}</td>
                  <td><RiskMeter value={n.return_prob ?? 0} width={48} /></td>
                  <td>{n.decision ? <DecisionBadge decision={n.decision} size="sm" /> : "—"}</td>
                  <td className="text-[13px] text-muted">{n.address_text}</td>
                  <td className="num text-[13px] text-muted">{n.pincode}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

        </div>

        {/* ------------------------------------------------------- side panel --- */}
        <div className="space-y-6">
          <Card>
            <CardHeader title="Ring score" hint="Transparent arithmetic — no model in this number" />
            <div className="px-6 py-6">
              <div className="flex items-baseline gap-4">
                <span className="font-mono text-[52px] font-bold leading-none tabular-nums text-ink">
                  {ring.ring_score.toFixed(2)}
                </span>
                <span className="text-[14px] leading-5 text-muted">
                  block threshold 0.70 · review 0.50
                </span>
              </div>
              <div className="mt-6 space-y-3">
                {Object.entries(ring.score_breakdown ?? {}).map(([k, v]) => (
                  <div key={k} className="flex items-center gap-3">
                    <span className="w-[120px] shrink-0 text-[13px] capitalize leading-5 text-muted">
                      {k.replace(/_/g, " ")}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-pill bg-line">
                      <div className="h-full rounded-pill bg-ink"
                           style={{ width: `${(v / ring.ring_score) * 100}%` }} />
                    </div>
                    <span className="num w-12 text-right text-[13px] text-ink">{v.toFixed(3)}</span>
                  </div>
                ))}
              </div>
              <p className="mt-5 text-[13px] leading-5 text-muted">
                0.35·size + 0.25·COD share + 0.25·burst velocity + 0.15·signal diversity.
                A merchant ops lead can audit this by hand.
              </p>
            </div>
          </Card>

          <Card>
            <CardHeader title="Why this is a ring" />
            <ul className="divide-y divide-line">
              {(ring.reasons ?? []).map((r, i) => (
                <li key={i} className="flex gap-3 px-6 py-4">
                  <ShieldAlert size={16} className="mt-0.5 shrink-0 text-ink" />
                  <span className="text-[14px] leading-5 text-ink">{r}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <CardHeader title="Shared signals" hint="Which orders share exactly what" />
            <div className="space-y-5 px-6 py-6">
              {Object.entries(ring.signals ?? {}).map(([kind, members]) => (
                <div key={kind}>
                  <div className="flex items-center gap-2.5">
                    <span className="h-2 w-2 rounded-pill"
                          style={{ background: EDGE_STYLE[kind]?.color ?? CHART.body }} />
                    <span className="text-[16px] font-medium leading-5 text-ink">
                      {EDGE_STYLE[kind]?.label ?? kind}
                    </span>
                    <span className="text-[14px] leading-5 text-muted">{members.length} orders</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {members.map((m) => (
                      <span key={m}
                            className="num rounded-pill bg-soft px-2.5 py-1 text-[13px] leading-4 text-ink">
                        {m}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Burst timeline" hint={`${ring.span_hours.toFixed(1)}h from first to last order`} />
            <div className="h-[170px] px-4 pb-4 pt-4">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={timeline} margin={{ top: 4, right: 8, left: -14, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="label" stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke={CHART.mute} fontSize={11} tickLine={false} axisLine={false}
                         tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                  <Tooltip
                    cursor={{ fill: CHART.cursor }}
                    content={({ active, payload }) =>
                      active && payload?.length ? (
                        <div className="rounded-xl border border-line bg-surface px-4 py-2.5 text-[13px] shadow-pop">
                          <div className="num font-medium text-ink">{payload[0].payload.order_id}</div>
                          <div className="text-muted">{inr(payload[0].payload.value)}</div>
                          <div className="text-faint">{ts(payload[0].payload.at)}</div>
                        </div>
                      ) : null
                    }
                  />
                  <Bar dataKey="value" fill={CHART.ink} radius={[2, 2, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Card>

          <Card>
            <CardHeader title="Human verdict" hint="The machine flags; a person decides" />
            <div className="space-y-4 px-6 py-6">
              <Input value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="Reviewer" />
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note (recorded in the audit trail)" />
              <div className="flex flex-wrap gap-3">
                <Button size="sm" variant="danger" disabled={busy} onClick={() => verdict("confirmed_abuse")}>
                  <ShieldAlert size={14} /> Mark as abuse
                </Button>
                <Button size="sm" variant="success" disabled={busy} onClick={() => verdict("dismissed_fp")}>
                  <Check size={14} /> Dismiss as false positive
                </Button>
              </div>
              {msg ? (
                <p className={cn("rounded-xl px-4 py-3 text-[14px] leading-5",
                                 msg.ok ? "bg-soft text-ink" : "bg-ink text-white")}>
                  {msg.text}
                </p>
              ) : null}
              <p className="text-[13px] leading-5 text-muted">
                Dismissing releases every member order for dispatch and records who did it
                and why. That is the escape hatch a merchant needs before enabling any
                automated block.
              </p>
            </div>
          </Card>
        </div>
      </div>


      <OrderDrawer order={selected} open={selected !== null} onClose={() => setSelected(null)} onChanged={reload} />
    </div>
  );
}

// ---------------------------------------------------------------- graph build ----
function buildGraph(ring: Ring | null, focus: string | null) {
  if (!ring) return { nodes: [] as Node[], edges: [] as Edge[] };
  const members = ring.members ?? [];
  const byId = new Map((ring.nodes ?? []).map((n) => [n.order_id, n]));

  // Radial layout: chronological around a circle, so the burst reads clockwise.
  const R = Math.max(210, 40 * members.length / 2);
  const ordered = (ring.nodes ?? []).map((n) => n.order_id);
  const list = ordered.length ? ordered : members;

  const neighbours = new Set<string>();
  if (focus) {
    neighbours.add(focus);
    for (const e of ring.edges ?? []) {
      if (e.source === focus) neighbours.add(e.target);
      if (e.target === focus) neighbours.add(e.source);
    }
  }

  const nodes: Node[] = list.map((id, i) => {
    const a = (i / list.length) * 2 * Math.PI - Math.PI / 2;
    const o = byId.get(id);
    return {
      id,
      type: "order",
      position: { x: Math.cos(a) * R + R + 60, y: Math.sin(a) * R + R + 30 },
      data: {
        order_id: id,
        decision: o?.decision ?? "review",
        value: o?.order_value ?? 0,
        prob: o?.return_prob ?? 0,
        method: o?.payment_method ?? "",
        dim: focus !== null && !neighbours.has(id),
      },
    };
  });

  const edges: Edge[] = (ring.edges ?? []).map((e, i) => {
    const kind = e.kinds[0];
    const style = EDGE_STYLE[kind] ?? { color: CHART.body, label: kind };
    const dim = focus !== null && e.source !== focus && e.target !== focus;
    return {
      id: `e${i}`,
      source: e.source,
      target: e.target,
      type: "straight",
      // Edge labels are omitted on purpose: with a near-complete component they turn the
      // graph into text soup. Colour carries the signal type, thickness the multiplicity,
      // and hovering a node isolates its links.
      style: {
        stroke: style.color,
        strokeWidth: e.kinds.length > 1 ? 2.2 : 1.3,
        strokeDasharray: style.dash,
        opacity: dim ? 0.07 : focus ? 0.95 : 0.5,
      },
    };
  });

  return { nodes, edges };
}

/**
 * A node is a card, not a chip — same 12px radius language as the rest of the console.
 * Blocked orders flip to ink, which makes the ring's shape readable at a glance.
 */
function OrderNode({ data }: NodeProps) {
  const blocked = data.decision === "block";
  const dot: Record<string, string> = {
    allow: "bg-allow", review: "bg-review",
    hold_for_verification: "bg-hold", block: "bg-white",
  };
  return (
    <div
      className={cn(
        "w-[112px] rounded-lg px-3 py-2.5 text-center shadow-pill transition-opacity",
        blocked ? "bg-ink text-white" : "border border-line bg-surface",
        data.dim ? "opacity-20" : "opacity-100"
      )}
    >
      <Handle type="target" position={Position.Top} />
      <div className="flex items-center justify-center gap-1.5">
        <span className={cn("h-1.5 w-1.5 shrink-0 rounded-pill", dot[data.decision] ?? "bg-faint")} />
        <span className={cn("num text-[13px] font-medium", blocked ? "text-white" : "text-ink")}>
          {String(data.order_id).replace("ORD_", "#")}
        </span>
      </div>
      <div className={cn("num mt-1 text-[12px]", blocked ? "text-[#afafaf]" : "text-muted")}>
        {inr(data.value)}
      </div>
      <div className={cn("mx-auto mt-2 h-1 w-full overflow-hidden rounded-pill",
                         blocked ? "bg-[#4b4b4b]" : "bg-line")}>
        <div className={cn("h-full rounded-pill", blocked ? "bg-white" : "bg-ink")}
             style={{ width: `${Math.min(1, data.prob) * 100}%` }} />
      </div>
      <div className={cn("mt-1.5 text-[11px]", blocked ? "text-[#afafaf]" : "text-faint")}>
        {data.method}
      </div>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}

const NODE_TYPES = { order: OrderNode };
