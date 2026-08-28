"""
KAVACH feature engineering - leakage-safe by construction.

THE RULE
--------
Every historical / rolling feature for order O is computed using ONLY orders that
appear strictly BEFORE O's `created_at` inside the same scoring batch. The very
first order in a batch therefore sees an empty history (all reuse counts = 0).
This is not a shortcut: it is exactly what the live API can observe when it scores
an order at checkout time. Train, held-out evaluation and the live /score endpoint
all call the same `build_features()` function, so there is no train/serve skew.

Cross-partition leakage is impossible: `build_features` never receives the two
partitions together. `ml/train.py` passes only data/orders.csv; `ml/evaluate.py`
passes only data/orders_heldout.csv.

LABEL-DERIVED FEATURES
----------------------
`customer_prior_returns` uses label_return of PAST orders only. A return that has
already happened is an observed merchant fact at scoring time, so this is legitimate.
`customer_prior_abuse_flag` is computed for explainability/audit but is deliberately
EXCLUDED from MODEL_FEATURES - it is close to an oracle for planted rings and would
inflate held-out numbers in a way a cold-start merchant could never reproduce.
"""
from __future__ import annotations

import json
from collections import defaultdict

import numpy as np
import pandas as pd
from rapidfuzz import fuzz

# Feature vector fed to the Return-Risk model. Order matters - it is persisted with
# the model and re-used at inference.
MODEL_FEATURES = [
    "phone_reuse_7d",
    "address_fuzzy_cluster_size",
    "device_reuse_7d",
    "vpa_reuse_7d",
    "ip_reuse_7d",
    "pincode_velocity_24h",
    "hour",
    "is_night",
    "days_since_customer_first_order",
    "order_velocity_24h_per_customer",
    "order_value",
    "item_qty",
    "is_cod",
    "is_fashion",
    "is_high_value",
    "cod_ratio_per_phone",
    "ship_distance_km",
    "is_far_shipment",
    "customer_prior_returns",
]

# Everything build_features emits (model features + audit-only signals).
ALL_FEATURES = MODEL_FEATURES + ["customer_prior_abuse_flag", "address_fuzzy_best_score"]

# Human-readable phrasing used to turn model contributions into reasons[].
FEATURE_LABELS = {
    "phone_reuse_7d": "phone reused across recent orders",
    "address_fuzzy_cluster_size": "address matches other recent orders (fuzzy)",
    "device_reuse_7d": "device fingerprint reused",
    "vpa_reuse_7d": "UPI VPA reused",
    "ip_reuse_7d": "IP address reused",
    "pincode_velocity_24h": "burst of orders to the same pincode in 24h",
    "hour": "time of day",
    "is_night": "placed at night (00:00-05:00)",
    "days_since_customer_first_order": "customer account age",
    "order_velocity_24h_per_customer": "customer ordered repeatedly in 24h",
    "order_value": "order value",
    "item_qty": "item quantity",
    "is_cod": "Cash on Delivery",
    "is_fashion": "fashion category (high return base rate)",
    "is_high_value": "high value order (> Rs 3,000)",
    "cod_ratio_per_phone": "this phone orders COD almost exclusively",
    "ship_distance_km": "shipping distance from hub",
    "is_far_shipment": "long-distance shipment (> 500 km)",
    "customer_prior_returns": "customer has returned orders before",
}

NIGHT_HOURS = set(range(0, 6))
FUZZ_THRESHOLD = 85


def _parse_items(raw):
    if isinstance(raw, list):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return []
    return []


def normalize_orders(df: pd.DataFrame) -> pd.DataFrame:
    """Coerce a raw order frame into the canonical dtypes used everywhere."""
    df = df.copy()
    df["created_at"] = pd.to_datetime(df["created_at"], utc=True, format="mixed")
    for col in ("phone", "device_id", "vpa", "ip", "pincode", "address_text",
                "customer_id", "payment_method", "city_state", "email"):
        if col not in df.columns:
            df[col] = ""
        df[col] = df[col].fillna("").astype(str)
    if "ship_distance_km" not in df.columns:
        df["ship_distance_km"] = 0.0
    df["ship_distance_km"] = pd.to_numeric(df["ship_distance_km"], errors="coerce").fillna(0.0)
    df["order_value"] = pd.to_numeric(df["order_value"], errors="coerce").fillna(0.0)
    for lbl in ("label_return", "label_abuse_ring", "label_chargeback"):
        if lbl in df.columns:
            df[lbl] = pd.to_numeric(df[lbl], errors="coerce").fillna(0).astype(int)
    df["items_parsed"] = df["items"].apply(_parse_items) if "items" in df.columns else [[]] * len(df)
    return df.sort_values("created_at", kind="stable").reset_index(drop=True)


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """
    Compute the full feature frame for a batch of orders.

    Single forward pass over time-sorted orders. History structures are updated only
    AFTER the current row's features are read, which is what makes the pass
    leakage-safe: row i can never see row i or any row after it.
    """
    df = normalize_orders(df)

    # history keyed by signal -> list of timestamps (and addresses for fuzzy matching)
    hist_phone = defaultdict(list)
    hist_device = defaultdict(list)
    hist_vpa = defaultdict(list)
    hist_ip = defaultdict(list)
    hist_pincode = defaultdict(list)
    hist_customer = defaultdict(list)
    cod_by_phone = defaultdict(lambda: [0, 0])          # [cod_count, total_count]
    returns_by_customer = defaultdict(int)
    abuse_by_phone = defaultdict(int)
    addresses = []                                       # (ts, normalized_address)

    out = []
    for row in df.itertuples(index=False):
        ts = row.created_at
        t7 = ts - pd.Timedelta(days=7)
        t24 = ts - pd.Timedelta(hours=24)

        def within(bucket, key, since):
            return sum(1 for t in bucket[key] if t >= since) if key else 0

        phone_reuse = within(hist_phone, row.phone, t7)
        device_reuse = within(hist_device, row.device_id, t7)
        vpa_reuse = within(hist_vpa, row.vpa, t7)
        ip_reuse = within(hist_ip, row.ip, t7)
        pincode_velocity = within(hist_pincode, row.pincode, t24)

        # Fuzzy address cluster: prior orders in the last 7d whose address is the
        # "same place, typed differently". rapidfuzz token_set_ratio handles
        # "House 12, MG Road" vs "h.no 12 mg rd".
        addr_norm = _norm_addr(row.address_text)
        cluster, best = 1, 0
        for a_ts, a_norm in reversed(addresses):
            if a_ts < t7:
                break
            score = fuzz.token_set_ratio(addr_norm, a_norm)
            if score >= FUZZ_THRESHOLD:
                cluster += 1
            best = max(best, score)

        cust_hist = hist_customer[row.customer_id]
        days_since_first = (ts - cust_hist[0]).total_seconds() / 86400 if cust_hist else 0.0
        cust_velocity = sum(1 for t in cust_hist if t >= t24)

        cod_cnt, tot_cnt = cod_by_phone[row.phone]
        cod_ratio = cod_cnt / tot_cnt if tot_cnt else 0.0

        items = row.items_parsed
        qty = sum(int(i.get("qty", 1)) for i in items) or 1
        cats = {str(i.get("category", "")).lower() for i in items}
        is_cod = int(row.payment_method == "COD")

        feats = {
            "order_id": row.order_id,
            "phone_reuse_7d": phone_reuse,
            "address_fuzzy_cluster_size": cluster,
            "address_fuzzy_best_score": best,
            "device_reuse_7d": device_reuse,
            "vpa_reuse_7d": vpa_reuse,
            "ip_reuse_7d": ip_reuse,
            "pincode_velocity_24h": pincode_velocity,
            "hour": ts.hour,
            "is_night": int(ts.hour in NIGHT_HOURS),
            "days_since_customer_first_order": round(days_since_first, 3),
            "order_velocity_24h_per_customer": cust_velocity,
            "order_value": float(row.order_value),
            "item_qty": qty,
            "is_cod": is_cod,
            "is_fashion": int("fashion" in cats),
            "is_high_value": int(row.order_value > 3000),
            "cod_ratio_per_phone": round(cod_ratio, 3),
            "ship_distance_km": float(row.ship_distance_km),
            "is_far_shipment": int(row.ship_distance_km > 500),
            "customer_prior_returns": returns_by_customer[row.customer_id],
            "customer_prior_abuse_flag": int(abuse_by_phone[row.phone] > 0),
        }
        out.append(feats)

        # ---- update history AFTER reading (this is the leakage guard) ----
        if row.phone:
            hist_phone[row.phone].append(ts)
            cod_by_phone[row.phone][0] += is_cod
            cod_by_phone[row.phone][1] += 1
        if row.device_id:
            hist_device[row.device_id].append(ts)
        if row.vpa:
            hist_vpa[row.vpa].append(ts)
        if row.ip:
            hist_ip[row.ip].append(ts)
        if row.pincode:
            hist_pincode[row.pincode].append(ts)
        hist_customer[row.customer_id].append(ts)
        addresses.append((ts, addr_norm))
        if getattr(row, "label_return", 0):
            returns_by_customer[row.customer_id] += 1
        if getattr(row, "label_abuse_ring", 0) and row.phone:
            abuse_by_phone[row.phone] += 1

    feat_df = pd.DataFrame(out)
    # Feature columns win over raw columns of the same name (order_value, ship_distance_km).
    dupes = [c for c in feat_df.columns if c != "order_id" and c in df.columns]
    return df.drop(columns=dupes).merge(feat_df, on="order_id", how="left")


def _norm_addr(addr: str) -> str:
    a = addr.lower()
    for a_, b_ in [("h.no", "house"), ("h no", "house"), ("hno", "house"), ("no.", "house"),
                   ("flat", "house"), ("#", "house "), ("rd.", "road"), (" rd", " road"),
                   ("raod", "road"), ("blk", "block"), ("ngr", "nagar")]:
        a = a.replace(a_, b_)
    return " ".join(c for c in a.replace(",", " ").split() if c)


def matrix(df: pd.DataFrame) -> np.ndarray:
    """Extract the model input matrix in the canonical feature order."""
    return df[MODEL_FEATURES].astype(float).to_numpy()


def assert_no_leakage(train_ids, test_ids) -> None:
    """Hard guard used by train.py and evaluate.py."""
    overlap = set(train_ids) & set(test_ids)
    if overlap:
        raise SystemExit(
            f"LEAKAGE: {len(overlap)} order_id(s) present in both train and held-out: "
            f"{sorted(overlap)[:5]}"
        )
