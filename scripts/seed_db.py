"""
Seed a deterministic, judge-ready demo state.

Running this once gives a reviewer a console that already contains everything worth
looking at - detected rings, blocked orders, a hold queue with live OTP flows, a
chargeback evidence packet, and a human override of a wrongly-blocked good customer -
without anyone having to click through a setup wizard first.

Nothing here is faked. Every number comes from running the real scoring pipeline over
the real generated dataset; the script just performs the actions a merchant ops team
would have performed during a normal fortnight.

    python scripts/seed_db.py [--keep]
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import pandas as pd
from sqlalchemy import insert, select, update

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.audit import AUDIT_FILE, log, mark_overridden  # noqa: E402
from backend.db import engine, init_db, orders as orders_tbl, reset_db, risk_scores  # noqa: E402
from backend.evidence import build_packet, eligible_orders  # noqa: E402
from backend.policy import load_policy  # noqa: E402
from backend.razorpay_client import get_adapter  # noqa: E402
from backend.risk_engine import score_batch  # noqa: E402
from backend.verifier import confirm_otp, request_otp  # noqa: E402

DATA = ROOT / "data"
FP_ORDER = "ORD_GOOD_042"   # the planted good customer, see data/README.md


def load_orders() -> pd.DataFrame:
    frames = []
    for name, part in (("orders.csv", "train"), ("orders_heldout.csv", "heldout")):
        df = pd.read_csv(DATA / name)
        df["partition"] = part
        frames.append(df)
    return pd.concat(frames, ignore_index=True).sort_values("created_at")


def insert_orders(df: pd.DataFrame) -> None:
    with engine.begin() as conn:
        for _, r in df.iterrows():
            conn.execute(insert(orders_tbl).values(
                order_id=r["order_id"],
                created_at=pd.to_datetime(r["created_at"], utc=True,
                                          format="mixed").to_pydatetime(),
                customer_id=r["customer_id"], phone=str(r["phone"]), email=r["email"],
                address_text=r["address_text"], pincode=str(r["pincode"]),
                city_state=r["city_state"], device_id=r["device_id"], ip=r["ip"],
                vpa=r["vpa"] if isinstance(r["vpa"], str) else "",
                payment_method=r["payment_method"], order_value=float(r["order_value"]),
                items=json.loads(r["items"]),
                ship_distance_km=float(r.get("ship_distance_km", 0) or 0),
                label_abuse_ring=int(r["label_abuse_ring"]),
                label_return=int(r["label_return"]),
                label_chargeback=int(r["label_chargeback"]),
                partition=r["partition"], status="pending",
            ))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--keep", action="store_true",
                    help="keep existing DB and audit trail instead of resetting")
    args = ap.parse_args()

    if args.keep:
        init_db()
    else:
        reset_db()
        if AUDIT_FILE.exists():
            AUDIT_FILE.unlink()   # a fresh demo starts with a fresh, verifiable chain
        print("[reset] database and audit trail cleared")

    df = load_orders()
    insert_orders(df)
    print(f"[seed ] {len(df)} orders inserted "
          f"({(df.partition == 'train').sum()} train / "
          f"{(df.partition == 'heldout').sum()} held-out)")

    # --- 1. score the whole stream exactly as the live API would --------------------
    out = score_batch(df, actor="kavach_v1", persist=True, source="seed")
    print(f"[score] {out['count']} orders -> {out['decision_counts']}")
    print(f"[rings] {len(out['rings'])} detected: " +
          ", ".join(f"{r['ring_id']}(n={r['size']}, score={r['ring_score']:.2f})"
                    for r in out["rings"]))

    by_id = {r["order_id"]: r for r in out["results"]}
    policy = load_policy()

    # --- 2. exercise the money gate on one allow and one block ---------------------
    adapter = get_adapter()
    allowed = next(r for r in out["results"] if r["decision"] == "allow")
    blocked = next(r for r in out["results"]
                   if r["decision"] == "block" and r["order_id"] != FP_ORDER)
    resp = adapter.create_order(
        {"order_id": allowed["order_id"], "order_value": allowed["order_value"]},
        {**allowed, "policy_version": policy["policy_version"]})
    log("money_action", allowed["order_id"], "allow",
        [f"Money action ALLOWED - {adapter.mode}",
         f"Test order {resp['id']} created for Rs {allowed['order_value']:,.2f}",
         "KAVACH decision written into the order notes"],
        actor="kavach_gate", detail={"provider": adapter.name, "created": True,
                                     "provider_order_id": resp["id"],
                                     "notes": resp["notes"]})
    log("money_action", blocked["order_id"], "block",
        [f"Money action PREVENTED - decision is 'block'",
         f"Provider {adapter.name} was never called",
         blocked["reasons"][0]],
        actor="kavach_gate", detail={"provider": adapter.name, "created": False})
    print(f"[money] {adapter.mode}: created {resp['id']} for {allowed['order_id']}, "
          f"refused {blocked['order_id']}")

    # --- 3. verification queue: one success, one wrong-attempt, one untouched ------
    held = [r["order_id"] for r in out["results"]
            if r["decision"] == "hold_for_verification"]
    if held:
        ok = request_otp(held[0], actor="merchant_ops")
        confirm_otp(held[0], ok["demo_otp"], actor="customer")
        print(f"[otp  ] {held[0]} verified and released")
    if len(held) > 1:
        bad = request_otp(held[1], actor="merchant_ops")
        confirm_otp(held[1], "000000", actor="customer")  # one honest wrong attempt
        print(f"[otp  ] {held[1]} has 1 failed attempt "
              f"({policy['otp_max_attempts'] - 1} left before lock)")
    print(f"[otp  ] {len(held)} order(s) in the hold queue")

    # --- 4. chargeback evidence for the largest disputed prepaid order -------------
    made = 0
    for e in eligible_orders()[:3]:
        p = build_packet(e["order_id"])
        made += 1
        if made == 1:
            print(f"[evid ] {e['order_id']} -> {p['files']['pdf'] or p['files']['json']}")
    print(f"[evid ] {made} chargeback evidence packet(s) generated")

    # --- 5. the human override: a good customer swept into a ring -----------------
    fp = by_id.get(FP_ORDER)
    if fp and fp["decision"] != "allow":
        with engine.begin() as conn:
            s = conn.execute(select(risk_scores)
                             .where(risk_scores.c.order_id == FP_ORDER)).mappings().first()
            conn.execute(update(orders_tbl)
                         .where(orders_tbl.c.order_id == FP_ORDER)
                         .values(status="allowed"))
        reason = ("Verified by phone. Customer is a repeat buyer at flat 62 of the same "
                  "building as the flagged cluster; she is a neighbour, not a member. "
                  "Address matcher ignored the house number. Releasing for dispatch.")
        mark_overridden(s["audit_id"], "ops.riya", reason, "allow")
        log("override", FP_ORDER, "allow",
            [f"Human override: '{fp['decision']}' -> 'allow'",
             f"Reviewer justification: {reason}",
             f"Supersedes machine decision recorded in {s['audit_id']}",
             "Original record retained unmodified; this is an append, not an edit"],
            actor="merchant_ops", overridden_by="ops.riya", override_reason=reason,
            features=fp["features"], signals=fp["signals"],
            detail={"previous_decision": fp["decision"], "supersedes": s["audit_id"],
                    "return_prob": fp["return_prob"], "ring_id": fp["ring_id"],
                    "false_positive": True})
        print(f"[human] {FP_ORDER} was '{fp['decision']}' -> overridden to 'allow' "
              f"by ops.riya (the planted false positive)")
    else:
        print(f"[human] WARNING: {FP_ORDER} was not flagged - override demo not seeded")

    with engine.begin() as conn:
        from sqlalchemy import func
        n_audit = conn.execute(select(func.count()).select_from(
            __import__("backend.db", fromlist=["audit_logs"]).audit_logs)).scalar_one()
    print(f"[done ] audit records: {n_audit} (audit/audit.jsonl + audit_logs table)")


if __name__ == "__main__":
    main()
