"""
KAVACH synthetic dataset generator.

Generates a realistic Indian D2C order stream with PLANTED abuse rings, COD/return
correlations and prepaid/chargeback correlations, then splits it into a training set
and a never-touched held-out set.

Everything is derived from a single seed (default 42), so the dataset is byte-for-byte
reproducible. See data/README.md for the full documentation of the generation logic.

Usage:
    python scripts/generate_dataset.py --n 400 --seed 42
"""
from __future__ import annotations

import argparse
import json
import math
import random
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data"

# --------------------------------------------------------------------------------------
# Indian D2C reference data
# --------------------------------------------------------------------------------------

# (city_state, pincode_prefix, lat, lon) - coords used for shipping-distance realism.
CITIES = [
    ("Bengaluru, Karnataka", "5600", 12.97, 77.59),
    ("Mumbai, Maharashtra", "4000", 19.08, 72.88),
    ("Delhi, Delhi", "1100", 28.61, 77.21),
    ("Hyderabad, Telangana", "5000", 17.39, 78.49),
    ("Chennai, Tamil Nadu", "6000", 13.08, 80.27),
    ("Pune, Maharashtra", "4110", 18.52, 73.86),
    ("Kolkata, West Bengal", "7000", 22.57, 88.36),
    ("Ahmedabad, Gujarat", "3800", 23.02, 72.57),
    ("Jaipur, Rajasthan", "3020", 26.91, 75.79),
    ("Lucknow, Uttar Pradesh", "2260", 26.85, 80.95),
    ("Patna, Bihar", "8000", 25.59, 85.13),
    ("Guwahati, Assam", "7810", 26.14, 91.73),
    ("Indore, Madhya Pradesh", "4520", 22.72, 75.86),
    ("Kochi, Kerala", "6820", 9.93, 76.26),
]

# Warehouse the merchant dispatches from (Bengaluru) - distance is measured from here.
WAREHOUSE = (12.97, 77.59)

FIRST_NAMES = [
    "aarav", "vivaan", "aditya", "vihaan", "arjun", "sai", "reyansh", "ayaan", "krishna",
    "ishaan", "ananya", "diya", "aadhya", "myra", "sara", "pari", "anika", "navya",
    "rahul", "priya", "neha", "rohit", "sneha", "karan", "meera", "vikram", "tanvi",
    "farhan", "zoya", "imran", "ritika", "manav", "kavya", "nikhil", "shreya",
]
LAST_NAMES = [
    "sharma", "verma", "patel", "reddy", "nair", "iyer", "gupta", "singh", "khan",
    "das", "bose", "mehta", "joshi", "rao", "chatterjee", "kulkarni", "shah", "menon",
]

STREETS = [
    "MG Road", "Brigade Road", "Linking Road", "Park Street", "Anna Salai",
    "FC Road", "Sector 17", "Banjara Hills", "Koramangala 5th Block", "Andheri West",
    "Salt Lake Sector 5", "CG Road", "Civil Lines", "Hazratganj",
]
LOCALITIES = [
    "Indiranagar", "Bandra", "Saket", "Jubilee Hills", "Adyar", "Kothrud",
    "New Town", "Satellite", "Malviya Nagar", "Gomti Nagar",
]

CATALOG = {
    # category -> [(sku, name, price_low, price_high)]
    "fashion": [
        ("FSH-KRT-101", "Cotton Kurta Set", 899, 3499),
        ("FSH-SNK-204", "Running Sneakers", 1499, 4999),
        ("FSH-DRS-311", "Rayon Maxi Dress", 799, 2999),
        ("FSH-JKT-402", "Denim Jacket", 1299, 3999),
    ],
    "electronics": [
        ("ELC-EAR-500", "TWS Earbuds", 999, 4499),
        ("ELC-PWB-512", "20000mAh Power Bank", 1299, 2799),
        ("ELC-SMW-533", "Smart Watch", 1799, 7999),
    ],
    "beauty": [
        ("BTY-SRM-700", "Vitamin C Serum", 499, 1699),
        ("BTY-LIP-712", "Matte Lipstick Trio", 599, 1499),
        ("BTY-HRO-733", "Onion Hair Oil", 349, 999),
    ],
}

PAYMENT_METHODS = ["COD", "prepaid_upi", "prepaid_card", "netbanking"]
# COD dominates Indian D2C tier-2/3 - roughly 55% of volume.
PAYMENT_WEIGHTS = [0.55, 0.22, 0.14, 0.09]

RING_START_ID = 1


def haversine_km(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, [a[0], a[1], b[0], b[1]])
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 6371.0 * 2 * math.asin(math.sqrt(h))


class Gen:
    """All randomness flows through one seeded Random instance."""

    def __init__(self, seed, n, days=14):
        self.rng = random.Random(seed)
        self.n = n
        self.days = days
        # Base of the 14-day window. Fixed date => reproducible timestamps.
        self.t0 = datetime(2026, 8, 10, 0, 0, 0, tzinfo=timezone.utc)
        self.used_phones = set()
        self.used_devices = set()

    # -- primitive generators ----------------------------------------------------------
    def phone(self):
        while True:
            p = self.rng.choice("6789") + "".join(self.rng.choice("0123456789") for _ in range(9))
            if p not in self.used_phones:
                self.used_phones.add(p)
                return p

    def person(self):
        return self.rng.choice(FIRST_NAMES), self.rng.choice(LAST_NAMES)

    def email(self, f, l):
        domain = self.rng.choice(["gmail.com", "yahoo.in", "outlook.com", "rediffmail.com"])
        return f"{f}.{l}{self.rng.randint(1, 999)}@{domain}"

    def vpa(self, f, l):
        handle = self.rng.choice(["okhdfcbank", "ybl", "paytm", "upi", "oksbi", "axl"])
        return f"{f}{self.rng.randint(10, 99)}@{handle}"

    def device(self):
        while True:
            d = "DEV_" + "".join(self.rng.choice("0123456789abcdef") for _ in range(12))
            if d not in self.used_devices:
                self.used_devices.add(d)
                return d

    def ip(self):
        # Indian ISP-looking ranges.
        block = self.rng.choice([49, 106, 117, 122, 152, 182, 223])
        return f"{block}.{self.rng.randint(0,255)}.{self.rng.randint(0,255)}.{self.rng.randint(1,254)}"

    def city(self):
        return self.rng.choice(CITIES)

    def pincode(self, prefix):
        return prefix + f"{self.rng.randint(1, 99):02d}"

    def address(self, city_name):
        house = self.rng.randint(1, 199)
        return (f"House {house}, {self.rng.choice(STREETS)}, "
                f"{self.rng.choice(LOCALITIES)}, {city_name.split(',')[0]}")

    def address_variant(self, addr):
        """Produce a fuzzy-but-same address, the way real abusers type it."""
        v = addr
        subs = [
            ("House ", self.rng.choice(["H.No ", "H No. ", "#", "Flat ", "No. "])),
            ("Road", self.rng.choice(["Rd", "Rd.", "Raod"])),
            ("Block", self.rng.choice(["Blk", "Block"])),
            ("Nagar", self.rng.choice(["Ngr", "Nagar"])),
        ]
        for a, b in subs:
            if a in v and self.rng.random() < 0.7:
                v = v.replace(a, b)
        if self.rng.random() < 0.5:
            v = v.replace(", ", " ")
        if self.rng.random() < 0.3:
            v = v.lower()
        return v

    def items(self, category, qty_boost=1):
        sku, name, lo, hi = self.rng.choice(CATALOG[category])
        qty = max(1, self.rng.choices([1, 2, 3], weights=[0.75, 0.2, 0.05])[0] * qty_boost)
        price = round(self.rng.uniform(lo, hi), 2)
        items = [{"sku": sku, "name": name, "category": category, "qty": qty, "price": price}]
        value = round(price * qty, 2)
        # ~20% of carts are multi-line.
        if self.rng.random() < 0.2:
            c2 = self.rng.choice(list(CATALOG))
            sku2, name2, lo2, hi2 = self.rng.choice(CATALOG[c2])
            p2 = round(self.rng.uniform(lo2, hi2), 2)
            items.append({"sku": sku2, "name": name2, "category": c2, "qty": 1, "price": p2})
            value = round(value + p2, 2)
        return items, value

    def timestamp(self):
        """Spread over the window with two traffic spikes (sale days 4 and 10)."""
        day = self.rng.choices(
            range(self.days),
            weights=[1, 1, 1.2, 1, 3.2, 1.2, 1, 1.1, 1, 1, 2.8, 1.1, 1, 1][: self.days],
        )[0]
        # Indian D2C traffic: evening heavy, small late-night tail.
        hour = self.rng.choices(
            range(24),
            weights=[2, 1.5, 1, 0.8, 0.6, 0.7, 1, 2, 3, 4, 5, 5.5, 5, 4.5,
                     4, 4.5, 5, 6, 7.5, 8.5, 8, 6, 4.5, 3],
        )[0]
        return self.t0 + timedelta(
            days=day, hours=hour, minutes=self.rng.randint(0, 59), seconds=self.rng.randint(0, 59)
        )


def make_ring(g, ring_idx, size):
    """
    Plant one abuse ring.

    Ring members share at least 2 of {phone, fuzzy address, device_id, vpa, pincode},
    burst inside a <=48h window (most inside 2h), are COD-only, order high quantities
    of the same SKU and return at a very high rate. This is textbook COD return abuse:
    order 3x the same kurta, keep one, refuse the rest at the door.
    """
    ring_id = f"RING_{ring_idx}"
    city_name, prefix, lat, lon = g.city()
    pincode = g.pincode(prefix)
    base_addr = g.address(city_name)
    shared_phone = g.phone()
    shared_device = g.device()
    f, l = g.person()
    shared_vpa = g.vpa(f, l)
    shared_ip = g.ip()

    # Which signals this ring shares. Every ring shares pincode + address family;
    # each ring gets a different additional-signal mix so detection is not trivial.
    signal_mix = [
        {"phone": True, "device": True, "vpa": False},
        {"phone": True, "device": False, "vpa": True},
        {"phone": False, "device": True, "vpa": True},
        {"phone": True, "device": True, "vpa": True},
    ][(ring_idx - RING_START_ID) % 4]

    burst_start = g.t0 + timedelta(days=g.rng.randint(1, 11), hours=g.rng.randint(9, 20))
    category = g.rng.choices(["fashion", "beauty", "electronics"], weights=[0.7, 0.2, 0.1])[0]
    sku, name, lo, hi = g.rng.choice(CATALOG[category])

    signals = {"phone": [], "device_id": [], "vpa": [], "address_fuzzy": [], "pincode": []}
    rows = []
    for i in range(size):
        placeholder = f"{ring_id}#{i}"
        # 70% of members burst inside 2h, the rest trail out to 48h.
        if g.rng.random() < 0.7:
            ts = burst_start + timedelta(minutes=g.rng.randint(0, 120))
        else:
            ts = burst_start + timedelta(hours=g.rng.randint(2, 48))

        phone = shared_phone if signal_mix["phone"] and g.rng.random() < 0.8 else g.phone()
        device = shared_device if signal_mix["device"] and g.rng.random() < 0.85 else g.device()
        vpa = shared_vpa if signal_mix["vpa"] and g.rng.random() < 0.8 else g.vpa(*g.person())
        addr = base_addr if i == 0 else g.address_variant(base_addr)

        qty = g.rng.randint(2, 4)  # abusers bulk-order the same SKU
        price = round(g.rng.uniform(lo, hi), 2)
        fn, ln = g.person()
        rows.append({
            "_ts": ts,
            "customer_id": f"CUST_R{ring_idx}_{i:02d}",
            "phone": phone,
            "email": g.email(fn, ln),
            "address_text": addr,
            "pincode": pincode,
            "city_state": city_name,
            "device_id": device,
            "ip": shared_ip if g.rng.random() < 0.6 else g.ip(),
            "vpa": vpa,
            "payment_method": "COD",
            "order_value": round(price * qty, 2),
            "items": [{"sku": sku, "name": name, "category": category, "qty": qty, "price": price}],
            "label_abuse_ring": 1,
            # Ring orders return at ~75% - that's the merchant's actual bleed.
            "label_return": 1 if g.rng.random() < 0.75 else 0,
            "label_chargeback": 0,  # COD cannot be charged back
            "_ring_id": ring_id,
            "_lat": lat,
            "_lon": lon,
            "_placeholder": placeholder,
        })
        if phone == shared_phone:
            signals["phone"].append(placeholder)
        if device == shared_device:
            signals["device_id"].append(placeholder)
        if vpa == shared_vpa:
            signals["vpa"].append(placeholder)
        signals["address_fuzzy"].append(placeholder)
        signals["pincode"].append(placeholder)

    meta = {
        "ring_id": ring_id,
        "size": size,
        "shared_signals": {k: v for k, v in signals.items() if len(v) >= 2},
        "base_address": base_addr,
        "pincode": pincode,
        "city_state": city_name,
        "burst_start": burst_start.isoformat(),
        "category": category,
        "payment_method": "COD",
    }
    return rows, meta


def make_normal(g, idx):
    city_name, prefix, lat, lon = g.city()
    fn, ln = g.person()
    method = g.rng.choices(PAYMENT_METHODS, weights=PAYMENT_WEIGHTS)[0]
    category = g.rng.choices(["fashion", "electronics", "beauty"], weights=[0.45, 0.3, 0.25])[0]
    items, value = g.items(category)
    ts = g.timestamp()
    dist = haversine_km(WAREHOUSE, (lat, lon))
    is_cod = method == "COD"
    is_fashion = category == "fashion"
    # ~28% of orders come from repeat buyers.
    is_new = g.rng.random() < 0.72

    # ---- return-label correlation (documented in data/README.md) ----
    if is_cod and is_fashion and value > 3000 and is_new and dist > 500:
        p_return = 0.40
    elif is_cod and is_fashion:
        p_return = 0.28
    elif is_cod:
        p_return = 0.18
    elif category == "electronics" and not is_cod:
        p_return = 0.02
    else:
        p_return = 0.08
    label_return = 1 if g.rng.random() < p_return else 0

    # ---- chargeback correlation: prepaid only ----
    label_chargeback = 0
    if not is_cod:
        p_cb = 0.10 if value > 4000 else 0.03
        label_chargeback = 1 if g.rng.random() < p_cb else 0

    return {
        "_ts": ts,
        "customer_id": f"CUST_{idx:04d}" if is_new else f"CUST_{g.rng.randint(1, 120):04d}",
        "phone": g.phone(),
        "email": g.email(fn, ln),
        "address_text": g.address(city_name),
        "pincode": g.pincode(prefix),
        "city_state": city_name,
        "device_id": g.device(),
        "ip": g.ip(),
        "vpa": g.vpa(fn, ln) if method in ("COD", "prepaid_upi") else "",
        "payment_method": method,
        "order_value": value,
        "items": items,
        "label_abuse_ring": 0,
        "label_return": label_return,
        "label_chargeback": label_chargeback,
        "_ring_id": "",
        "_lat": lat,
        "_lon": lon,
    }


def make_good_customer_trap(g, ring_meta, ring_rows):
    """
    The deliberate false-positive scenario - a GRAPH false positive, not a model one.

    Priya Nair is a real, repeat customer who lives in the SAME BUILDING as the held-out
    abuse ring, five doors down. Her phone, device, VPA and IP are all her own; nothing
    about her behaviour is abusive. But the address matcher does what address matchers
    do - it treats "House 157, Park Street" and "House 162, Park Street" as one place,
    because the house number is one token out of eight. The connected-component search
    therefore sweeps her into the ring and the policy blocks a Rs 4,249 wedding order
    from a loyal customer.

    This is not a contrived failure. Shared buildings, shared family devices and shared
    office IPs are the number-one source of false positives in production ring detection.
    It is planted on purpose so the demo can show the part that actually matters: a human
    reviewer overriding the machine, and the override landing in the audit trail with a
    name against it.
    """
    base = ring_meta["base_address"]
    # Same street, same locality, same pincode - different flat.
    head, _, tail = base.partition(", ")
    house_no = int("".join(c for c in head if c.isdigit()) or 40)
    neighbour_addr = f"House {house_no + 5}, {tail}"
    # She placed her order the evening BEFORE the ring's burst - she was there first.
    burst = datetime.fromisoformat(ring_meta["burst_start"])
    lat, lon = next((c[2], c[3]) for c in CITIES if c[0] == ring_meta["city_state"])
    return {
        "_ts": burst - timedelta(hours=3, minutes=46),
        "customer_id": "CUST_GOOD_042",
        "phone": g.phone(),
        "email": "priya.nair.loyal@gmail.com",
        "address_text": neighbour_addr,
        "pincode": ring_meta["pincode"],
        "city_state": ring_meta["city_state"],
        "device_id": g.device(),
        "ip": g.ip(),
        "vpa": "priyanair@okhdfcbank",
        "payment_method": "COD",
        "order_value": 4249.0,
        "items": [{"sku": "FSH-KRT-101", "name": "Cotton Kurta Set",
                   "category": "fashion", "qty": 2, "price": 2124.5}],
        "label_abuse_ring": 0,   # she is NOT in the ring
        "label_return": 0,       # and she keeps the order - the flag is WRONG
        "label_chargeback": 0,
        "_ring_id": "",
        "_lat": lat,
        "_lon": lon,
        "_good_trap": True,
    }


def generate(n, seed):
    g = Gen(seed, n)

    ring_rows, ring_meta = [], []
    ring_sizes = [11, 9, 10, 8]  # 38 ring orders total
    for i, size in enumerate(ring_sizes, start=RING_START_ID):
        rows, meta = make_ring(g, i, size)
        ring_rows += rows
        ring_meta.append(meta)

    n_normal = n - len(ring_rows) - 1  # -1 for the planted good-customer trap
    normal_rows = [make_normal(g, i) for i in range(1, n_normal + 1)]
    # The trap neighbours the fully held-out ring so the FP is evaluated, never trained on.
    trap = make_good_customer_trap(g, ring_meta[3], ring_rows)

    all_rows = ring_rows + normal_rows + [trap]
    all_rows.sort(key=lambda r: r["_ts"])

    for i, r in enumerate(all_rows, start=1):
        r["order_id"] = "ORD_GOOD_042" if r.get("_good_trap") else f"ORD_{i:03d}"

    ph2id = {r["_placeholder"]: r["order_id"] for r in all_rows if "_placeholder" in r}
    for m in ring_meta:
        m["shared_signals"] = {k: [ph2id[p] for p in v] for k, v in m["shared_signals"].items()}
        m["members"] = [r["order_id"] for r in all_rows if r["_ring_id"] == m["ring_id"]]

    df = pd.DataFrame(all_rows)
    df["created_at"] = df["_ts"].apply(lambda t: t.isoformat())
    df["ship_distance_km"] = [round(haversine_km(WAREHOUSE, (r["_lat"], r["_lon"])), 1)
                              for r in all_rows]
    df["items"] = df["items"].apply(json.dumps)
    df["ring_id_truth"] = df["_ring_id"]

    cols = [
        "order_id", "created_at", "customer_id", "phone", "email", "address_text",
        "pincode", "city_state", "device_id", "ip", "vpa", "payment_method",
        "order_value", "items", "ship_distance_km", "label_abuse_ring",
        "label_return", "label_chargeback", "ring_id_truth",
    ]
    df = df[cols]

    # ---------------- split ----------------
    # Rings are split WHOLE. A ring cut across the boundary would leak its members'
    # graph structure into training, so RING_4 is held out entirely and never seen.
    heldout_ring = f"RING_{RING_START_ID + 3}"
    heldout_ids = set(df.loc[df.ring_id_truth == heldout_ring, "order_id"])
    heldout_ids.add("ORD_GOOD_042")  # the FP scenario must be evaluated honestly

    n_test = round(n * 0.2)
    remaining = n_test - len(heldout_ids)
    pool = df[(df.ring_id_truth == "") & (~df.order_id.isin(heldout_ids))]
    # Stratify the non-ring remainder on label_return so base rates match.
    rng = random.Random(seed + 1)
    for label in (0, 1):
        sub = pool[pool.label_return == label]["order_id"].tolist()
        take = round(remaining * len(sub) / len(pool))
        heldout_ids.update(rng.sample(sub, min(take, len(sub))))
    spare = [o for o in pool["order_id"] if o not in heldout_ids]
    while len(heldout_ids) < n_test:
        heldout_ids.add(spare.pop(rng.randrange(len(spare))))

    test = df[df.order_id.isin(heldout_ids)].reset_index(drop=True)
    train = df[~df.order_id.isin(heldout_ids)].reset_index(drop=True)

    rings_json = {
        "seed": seed,
        "note": "Ground truth for evaluation only. NEVER used as a training feature.",
        "heldout_ring": heldout_ring,
        "rings": ring_meta,
    }
    return train, test, rings_json


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    DATA.mkdir(parents=True, exist_ok=True)
    train, test, rings = generate(args.n, args.seed)

    train.to_csv(DATA / "orders.csv", index=False)
    test.to_csv(DATA / "orders_heldout.csv", index=False)
    (DATA / "rings.json").write_text(json.dumps(rings, indent=2), encoding="utf-8")

    overlap = set(train.order_id) & set(test.order_id)
    assert not overlap, f"train/test overlap: {overlap}"
    assert len(train) + len(test) == args.n, "row count mismatch"
    assert "ORD_GOOD_042" in set(test.order_id), "FP demo scenario must be held out"

    print(f"train        : {len(train):>4} rows -> data/orders.csv")
    print(f"held-out     : {len(test):>4} rows -> data/orders_heldout.csv")
    print(f"rings planted: {len(rings['rings'])} "
          f"({sum(r['size'] for r in rings['rings'])} orders); "
          f"held-out ring: {rings['heldout_ring']}")
    for name, d in (("train", train), ("held-out", test)):
        print(f"  {name:<9} return={d.label_return.mean():.3f} "
              f"ring={d.label_abuse_ring.mean():.3f} cb={d.label_chargeback.mean():.3f} "
              f"cod={(d.payment_method=='COD').mean():.3f}")


if __name__ == "__main__":
    main()
