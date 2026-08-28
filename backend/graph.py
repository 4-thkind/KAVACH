"""
Abuse-Ring Sentinel - graph connectivity over shared risk signals.

WHY A GRAPH AND NOT JUST A CLASSIFIER
-------------------------------------
Return abuse is a *collective* behaviour. A single order from a ring looks perfectly
ordinary in isolation - one COD kurta, Rs 2,400. What is anomalous is the structure:
eight of them, same pincode, same device, addresses that are the same house typed
five different ways, all inside a two-hour window. A per-row classifier cannot see
that; a connected-component search over shared identifiers can, and its output is
inherently explainable ("these 8 orders are linked by device DEV_a1b2 and a fuzzy
address match at 91%").

ALGORITHM
---------
1. Nodes = orders. Edges = any shared strong identifier:
     phone (exact) | device_id (exact) | vpa (exact) | address (rapidfuzz >= 85)
   Pincode alone is deliberately NOT an edge - a pincode holds thousands of people.
   It is used only as a scoring multiplier.
2. Connected components with size >= MIN_RING_SIZE (3) whose members burst inside
   BURST_WINDOW_H (48h) become candidate rings.
3. ring_score is a transparent weighted blend of size, COD ratio, burst velocity and
   signal diversity. No opaque model - a merchant ops lead can audit the arithmetic.
"""
from __future__ import annotations

from itertools import combinations

import networkx as nx
import pandas as pd
from rapidfuzz import fuzz

from ml.features import FUZZ_THRESHOLD, _norm_addr

MIN_RING_SIZE = 3
BURST_WINDOW_H = 48
# Weights are published in the UI and ARCHITECTURE.md; they sum to 1.0.
W_SIZE, W_COD, W_VELOCITY, W_DIVERSITY = 0.35, 0.25, 0.25, 0.15

EDGE_COLORS = {
    "phone": "phone",
    "device_id": "device",
    "vpa": "vpa",
    "address_fuzzy": "address",
}


def build_graph(df: pd.DataFrame) -> nx.Graph:
    """Build the order-similarity graph. O(n^2) on address pairs only."""
    g = nx.Graph()
    rows = df.to_dict("records")
    for r in rows:
        g.add_node(r["order_id"], **{
            "created_at": str(r["created_at"]),
            "phone": r.get("phone", ""),
            "device_id": r.get("device_id", ""),
            "vpa": r.get("vpa", ""),
            "pincode": r.get("pincode", ""),
            "address_text": r.get("address_text", ""),
            "city_state": r.get("city_state", ""),
            "payment_method": r.get("payment_method", ""),
            "order_value": float(r.get("order_value", 0) or 0),
        })

    # Exact-match edges via inverted index - cheap.
    for field in ("phone", "device_id", "vpa"):
        buckets = {}
        for r in rows:
            v = (r.get(field) or "").strip()
            if v:
                buckets.setdefault(v, []).append(r["order_id"])
        for value, ids in buckets.items():
            if len(ids) < 2:
                continue
            for a, b in combinations(ids, 2):
                _add_edge(g, a, b, field, value, 1.0)

    # Fuzzy address edges. ponytail: O(n^2) pairwise fuzz; batches here are <= a few
    # hundred orders so it runs in milliseconds. Blocking by pincode is the upgrade
    # path if a merchant ever streams 100k orders through one batch.
    norm = {r["order_id"]: _norm_addr(r.get("address_text", "")) for r in rows}
    pin = {r["order_id"]: r.get("pincode", "") for r in rows}
    ids = [r["order_id"] for r in rows]
    for a, b in combinations(ids, 2):
        if not norm[a] or not norm[b]:
            continue
        # Same-pincode requirement keeps "House 12, MG Road" in Pune from linking to
        # "House 12, MG Road" in Jaipur - a real false-positive source.
        if pin[a] and pin[b] and pin[a] != pin[b]:
            continue
        score = fuzz.token_set_ratio(norm[a], norm[b])
        if score >= FUZZ_THRESHOLD:
            _add_edge(g, a, b, "address_fuzzy", f"{score:.0f}% match", score / 100)
    return g


def _add_edge(g, a, b, kind, value, weight):
    if g.has_edge(a, b):
        e = g[a][b]
        if kind not in e["kinds"]:
            e["kinds"].append(kind)
            e["values"][kind] = value
        e["weight"] = max(e["weight"], weight)
    else:
        g.add_edge(a, b, kinds=[kind], values={kind: value}, weight=weight)


def detect_rings(df: pd.DataFrame) -> tuple[list[dict], dict]:
    """
    Returns (rings, order_to_ring).

    rings: [{ring_id, members, ring_score, size, signals, reasons, span_hours,
             cod_ratio, total_value, ...}]
    order_to_ring: {order_id: ring dict}
    """
    if df.empty:
        return [], {}
    g = build_graph(df)
    ts = {r["order_id"]: pd.Timestamp(r["created_at"]) for r in df.to_dict("records")}
    cod = {r["order_id"]: r.get("payment_method") == "COD" for r in df.to_dict("records")}
    val = {r["order_id"]: float(r.get("order_value", 0) or 0) for r in df.to_dict("records")}

    rings = []
    for comp in nx.connected_components(g):
        members = sorted(comp, key=lambda o: ts[o])
        if len(members) < MIN_RING_SIZE:
            continue
        span_h = (ts[members[-1]] - ts[members[0]]).total_seconds() / 3600
        if span_h > BURST_WINDOW_H:
            continue

        sub = g.subgraph(members)
        signals: dict[str, list[str]] = {}
        for a, b, data in sub.edges(data=True):
            for kind in data["kinds"]:
                s = signals.setdefault(kind, [])
                for o in (a, b):
                    if o not in s:
                        s.append(o)

        size = len(members)
        cod_ratio = sum(cod[o] for o in members) / size
        # orders per hour, normalised against "one order every 30 min" = 1.0
        velocity = min(size / max(span_h, 0.5) / 2.0, 1.0)
        diversity = len(signals) / 4.0
        size_norm = min(size / 10.0, 1.0)
        score = (W_SIZE * size_norm + W_COD * cod_ratio +
                 W_VELOCITY * velocity + W_DIVERSITY * diversity)
        score = round(min(score, 1.0), 4)

        pincodes = sorted({g.nodes[o]["pincode"] for o in members if g.nodes[o]["pincode"]})
        reasons = _ring_reasons(size, signals, span_h, cod_ratio, sub)
        rings.append({
            "ring_id": "",  # assigned below, stable by first-member order id
            "members": members,
            "size": size,
            "ring_score": score,
            "signals": signals,
            "reasons": reasons,
            "span_hours": round(span_h, 2),
            "cod_ratio": round(cod_ratio, 3),
            "velocity_norm": round(velocity, 3),
            "signal_types": sorted(signals),
            "pincodes": pincodes,
            "total_value": round(sum(val[o] for o in members), 2),
            "first_seen": str(ts[members[0]]),
            "last_seen": str(ts[members[-1]]),
            "edges": [
                {"source": a, "target": b, "kinds": d["kinds"], "values": d["values"]}
                for a, b, d in sub.edges(data=True)
            ],
            "score_breakdown": {
                "size": round(W_SIZE * size_norm, 4),
                "cod_ratio": round(W_COD * cod_ratio, 4),
                "velocity": round(W_VELOCITY * velocity, 4),
                "signal_diversity": round(W_DIVERSITY * diversity, 4),
            },
        })

    rings.sort(key=lambda r: (-r["ring_score"], r["members"][0]))
    for i, r in enumerate(rings, start=1):
        r["ring_id"] = f"RING_{i:02d}"

    order_to_ring = {o: r for r in rings for o in r["members"]}
    return rings, order_to_ring


def _ring_reasons(size, signals, span_h, cod_ratio, sub) -> list[str]:
    out = [f"{size} orders linked into one cluster within {span_h:.1f}h"]
    label = {"phone": "phone number", "device_id": "device fingerprint",
             "vpa": "UPI VPA", "address_fuzzy": "fuzzy-matched address"}
    for kind, members in sorted(signals.items(), key=lambda kv: -len(kv[1])):
        out.append(f"{len(members)} orders share a {label.get(kind, kind)}")
    if cod_ratio >= 0.99:
        out.append("100% Cash on Delivery - no prepaid risk to the abuser")
    elif cod_ratio > 0.5:
        out.append(f"{cod_ratio*100:.0f}% of the cluster is Cash on Delivery")
    if span_h <= 2:
        out.append("Entire cluster placed inside a 2-hour burst")
    return out
