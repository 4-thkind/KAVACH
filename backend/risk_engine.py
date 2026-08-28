"""
The fusion engine: features -> two detectors -> explainable decision -> audit record.

score_batch() is the single code path used by the API, the DB seeder and the batch CSV
upload, so a judge scoring a CSV in the browser runs exactly the same code that
produced ml/metrics.json.
"""
from __future__ import annotations

from datetime import datetime, timezone

import pandas as pd
from sqlalchemy import insert, select, update

from backend.audit import log
from backend.db import engine, orders as orders_tbl, rings as rings_tbl, risk_scores
from backend.graph import detect_rings
from backend.policy import decide, load_policy
from ml.features import ALL_FEATURES, build_features, normalize_orders
from ml.model import contribution_reasons, load_return_model, predict_return

SEVERITY = {"allow": 0, "review": 1, "hold_for_verification": 2, "block": 3}
STATUS_FOR = {
    "allow": "allowed",
    "review": "review",
    "hold_for_verification": "held",
    "block": "blocked",
}


def score_batch(df: pd.DataFrame, *, actor: str = "kavach_v1",
                persist: bool = True, source: str = "api") -> dict:
    """
    Score a batch of orders as one cohort.

    Batch-level scoring is deliberate: the Abuse-Ring Sentinel needs the cohort to see
    the shared-signal structure. A single order posted to /score is scored against the
    orders already in the database, so it still gets ring context.
    """
    policy = load_policy()
    bundle = load_return_model()
    model_version = f"return_risk@{bundle['trained_at'][:19]}"

    feats = build_features(df)
    probs, contribs = predict_return(feats)
    ring_list, order_to_ring = detect_rings(normalize_orders(df))

    now = datetime.now(timezone.utc)
    results = []
    for i, row in feats.iterrows():
        oid = row["order_id"]
        ring = order_to_ring.get(oid)
        prob = float(probs[i])
        decision, action, policy_reasons = decide(prob, ring, policy)

        drivers = contribution_reasons(contribs[i])
        reasons = list(policy_reasons)
        if ring:
            reasons += [f"Ring {ring['ring_id']}: {r}" for r in ring["reasons"][:3]]
        reasons += [f"Return driver: {d}" for d in drivers]

        signals = _signals(row, ring, prob)
        feature_dict = {k: _num(row[k]) for k in ALL_FEATURES if k in row}

        audit_id = log(
            "score", oid, decision, reasons,
            actor=actor, features=feature_dict, signals=signals,
            policy_version=policy["policy_version"], model_version=model_version,
            detail={"return_prob": round(prob, 4), "action": action,
                    "ring_id": ring["ring_id"] if ring else None,
                    "ring_score": ring["ring_score"] if ring else 0.0,
                    "source": source},
            payload={"order_id": oid, "order_value": _num(row["order_value"]),
                     "phone": row["phone"], "device_id": row["device_id"],
                     "created_at": str(row["created_at"])},
        ) if persist else "AUD_DRYRUN"

        result = {
            "order_id": oid,
            "created_at": str(row["created_at"]),
            "customer_id": row["customer_id"],
            "order_value": _num(row["order_value"]),
            "payment_method": row["payment_method"],
            "city_state": row["city_state"],
            "pincode": row["pincode"],
            "phone": _mask_phone(row["phone"]),
            "vpa": row["vpa"],
            "return_prob": round(prob, 4),
            "is_ring": bool(ring),
            "ring_id": ring["ring_id"] if ring else None,
            "ring_score": ring["ring_score"] if ring else 0.0,
            "risk_score": round(max(prob, ring["ring_score"] if ring else 0.0), 4),
            "decision": decision,
            "action": action,
            "status": STATUS_FOR[decision],
            "reasons": reasons,
            "signals": signals,
            "features": feature_dict,
            "top_contributions": contribs[i][:6],
            "audit_id": audit_id,
            "label_return": int(row.get("label_return", 0) or 0),
            "label_abuse_ring": int(row.get("label_abuse_ring", 0) or 0),
            "label_chargeback": int(row.get("label_chargeback", 0) or 0),
        }
        results.append(result)

    if persist:
        _persist(results, ring_list, now)

    counts = {d: sum(1 for r in results if r["decision"] == d)
              for d in ("allow", "review", "hold_for_verification", "block")}
    return {
        "scored_at": now.isoformat(),
        "count": len(results),
        "policy": policy,
        "model_version": model_version,
        "decision_counts": counts,
        "rings": ring_list,
        "results": sorted(results, key=lambda r: (-SEVERITY[r["decision"]],
                                                  -r["risk_score"])),
    }


def _persist(results, ring_list, now) -> None:
    with engine.begin() as conn:
        for r in results:
            conn.execute(insert(risk_scores).values(
                order_id=r["order_id"], scored_at=now, return_prob=r["return_prob"],
                is_ring=r["is_ring"], ring_id=r["ring_id"], ring_score=r["ring_score"],
                decision=r["decision"], action=r["action"], reasons=r["reasons"],
                signals=r["signals"], features=r["features"],
                contributions=r["top_contributions"], audit_id=r["audit_id"],
            ))
            conn.execute(update(orders_tbl)
                         .where(orders_tbl.c.order_id == r["order_id"])
                         .values(status=r["status"]))
        for ring in ring_list:
            existing = conn.execute(
                select(rings_tbl.c.status, rings_tbl.c.reviewed_by)
                .where(rings_tbl.c.ring_id == ring["ring_id"])
            ).first()
            values = dict(
                detected_at=now, members=ring["members"], signals=ring["signals"],
                edges=ring["edges"], reasons=ring["reasons"],
                ring_score=ring["ring_score"], size=ring["size"],
                span_hours=ring["span_hours"], cod_ratio=ring["cod_ratio"],
                total_value=ring["total_value"],
                score_breakdown=ring["score_breakdown"],
            )
            if existing:
                # A human verdict on a ring survives re-scoring.
                conn.execute(update(rings_tbl)
                             .where(rings_tbl.c.ring_id == ring["ring_id"])
                             .values(**values))
            else:
                conn.execute(insert(rings_tbl).values(
                    ring_id=ring["ring_id"], status="detected", **values))


def _signals(row, ring, prob) -> list[dict]:
    """The exact contributing signals, with values - never vague text."""
    out = []

    def add(name, label, value, severity):
        out.append({"signal": name, "label": label, "value": value, "severity": severity})

    if row["phone_reuse_7d"] >= 2:
        add("phone_reuse", "Phone reused in last 7 days",
            f"{int(row['phone_reuse_7d'])} prior orders", "high")
    if row["device_reuse_7d"] >= 2:
        add("device_reuse", "Device fingerprint reused",
            f"{int(row['device_reuse_7d'])} prior orders", "high")
    if row["vpa_reuse_7d"] >= 2:
        add("vpa_reuse", "UPI VPA reused",
            f"{int(row['vpa_reuse_7d'])} prior orders", "medium")
    if row["address_fuzzy_cluster_size"] >= 2:
        add("address_cluster", "Fuzzy address cluster",
            f"{int(row['address_fuzzy_cluster_size'])} orders, best match "
            f"{int(row['address_fuzzy_best_score'])}%", "high")
    if row["pincode_velocity_24h"] >= 3:
        add("pincode_velocity", "Pincode order burst (24h)",
            f"{int(row['pincode_velocity_24h'])} orders to {row['pincode']}", "medium")
    if row["ip_reuse_7d"] >= 2:
        add("ip_reuse", "IP address reused",
            f"{int(row['ip_reuse_7d'])} prior orders", "low")
    if row["is_cod"]:
        add("cod", "Cash on Delivery", "no prepayment collected", "medium")
    if row["is_high_value"]:
        add("high_value", "High-value order", f"Rs {row['order_value']:,.0f}", "medium")
    if row["is_fashion"]:
        add("fashion", "Fashion category", "highest return base rate", "low")
    if row["is_far_shipment"]:
        add("far_shipment", "Long-distance shipment",
            f"{row['ship_distance_km']:,.0f} km from hub", "low")
    if row["customer_prior_returns"]:
        add("prior_returns", "Customer has returned before",
            f"{int(row['customer_prior_returns'])} prior returns", "medium")
    if row["is_night"]:
        add("night_order", "Placed between 00:00 and 05:00", f"{int(row['hour'])}:00", "low")
    if ring:
        add("ring_membership", f"Member of {ring['ring_id']}",
            f"{ring['size']} linked orders, score {ring['ring_score']:.2f}", "critical")
    return out


def _num(v):
    try:
        f = float(v)
        return int(f) if f.is_integer() else round(f, 4)
    except (TypeError, ValueError):
        return v


def _mask_phone(p: str) -> str:
    """Synthetic data, but PII discipline is part of the product."""
    return f"{p[:2]}xxxxx{p[-3:]}" if len(p) >= 10 else p
