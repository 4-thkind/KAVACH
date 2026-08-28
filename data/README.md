# KAVACH Dataset — how it is generated and why

Everything in this folder is produced by `scripts/generate_dataset.py`. Nothing is
hand-written, nothing is copied from a CSV, and the whole thing is reproducible:

```bash
python scripts/generate_dataset.py --n 400 --seed 42
```

Re-running with the same seed produces byte-identical files.

| File | Rows | Purpose |
|---|---|---|
| `orders.csv` | 320 | Training partition. `ml/train.py` reads only this. |
| `orders_heldout.csv` | 80 | Held-out partition. `ml/evaluate.py` reads only this. Never trained on. |
| `rings.json` | 4 rings | Ground truth for evaluation. **Never used as a feature.** |

---

## Why synthetic rather than a public dataset

Public fraud datasets are almost all card-present or US card-not-present data. None of
them contain the things this product is actually about: Cash on Delivery, UPI VPAs,
Indian pincodes, or coordinated COD return abuse. A Kaggle credit-card dataset would
let us report a number, but it would be a number about a different problem.

Generating the data also means the ground truth is exact. We know precisely which
orders belong to which ring, so ring-level recall is a real measurement rather than an
estimate — and we can plant a specific false-positive scenario and check that the
system fails on it in the way we expect.

The cost is honesty about generalisation: a model trained on simulated behaviour has
learned simulated behaviour. `ml/metrics.md` says so in its limitations section.

---

## Schema

| Column | Type | Notes |
|---|---|---|
| `order_id` | string | `ORD_001` … `ORD_400`, plus `ORD_GOOD_042` |
| `created_at` | ISO8601 UTC | 14-day window from 2026-08-10, with sale-day spikes on days 4 and 10 |
| `customer_id` | string | ~28% of orders are repeat buyers |
| `phone` | string | 10 digits, starts 6–9; deliberately reused inside rings |
| `email` | string | |
| `address_text` | string | Free text. Ring members carry fuzzy variants of one address |
| `pincode` | string | 6 digits, prefix consistent with the city |
| `city_state` | string | 14 real Indian cities |
| `device_id` | string | Client fingerprint; reused inside rings |
| `ip` | string | Indian ISP ranges; partially shared inside rings |
| `vpa` | string | UPI handle (`name@okhdfcbank`, `@ybl`, `@paytm`, …) |
| `payment_method` | enum | `COD` 55%, `prepaid_upi` 22%, `prepaid_card` 14%, `netbanking` 9% |
| `order_value` | float | ₹349–₹12,000 depending on category and quantity |
| `items` | JSON | `[{sku, name, category, qty, price}]` — fashion / electronics / beauty |
| `ship_distance_km` | float | Haversine from the Bengaluru dispatch hub |
| `label_abuse_ring` | 0/1 | Ground truth ring membership |
| `label_return` | 0/1 | Ground truth return |
| `label_chargeback` | 0/1 | Ground truth chargeback (prepaid only) |
| `ring_id_truth` | string | `RING_1`…`RING_4` or empty — evaluation only |

---

## Injected pattern 1 — abuse rings

Four rings, sizes 11 / 9 / 10 / 8 (38 orders, 9.5% of the dataset). Each ring:

* shares **at least two** of `phone`, `device_id`, `vpa`, fuzzy `address_text`, plus a
  common `pincode`. Every ring gets a *different* mix, so detection cannot rely on one
  identifier:

  | Ring | phone | device | VPA | address | pincode |
  |---|---|---|---|---|---|
  | RING_1 | ✅ | ✅ | — | ✅ fuzzy | ✅ |
  | RING_2 | ✅ | — | ✅ | ✅ fuzzy | ✅ |
  | RING_3 | — | ✅ | ✅ | ✅ fuzzy | ✅ |
  | RING_4 | ✅ | ✅ | ✅ | ✅ fuzzy | ✅ |

* shares each identifier only **80–85% of the time**, so no ring is perfectly connected
  by any single edge type — a fully-connected ring would be a toy problem;
* bursts inside a 48-hour window, with 70% of members inside a **2-hour** burst;
* is **100% Cash on Delivery** — the abuser risks nothing;
* orders **2–4 units of the same SKU** (the classic "order three kurtas, keep one,
  refuse the rest at the door");
* **returns at ~75%**. That is the merchant's actual bleed.

Address variants are produced the way people actually type them:

```
House 157, Park Street, Bandra, Jaipur     (base)
Flat 157, Park Street, Bandra, Jaipur      (variant)
No. 157, Park Street, Bandra, Jaipur       (variant)
Flat 157 Park Street Bandra Jaipur         (variant)
house 157, park street, bandra, jaipur     (variant)
```

`rapidfuzz.token_set_ratio` scores these above 85 against the base, which is what the
Sentinel keys on.

---

## Injected pattern 2 — return correlations

Return probability is a function of the order, not a coin flip:

| Condition | P(return) |
|---|---|
| COD **and** fashion **and** value > ₹3,000 **and** new customer **and** >500 km | **0.40** |
| COD **and** fashion (otherwise) | 0.28 |
| COD (any other category) | 0.18 |
| Prepaid **and** electronics | **0.02** |
| Everything else | 0.08 |
| Any ring member | **0.75** |

Overall base rate lands at ~23% train / ~21% held-out.

**This is why the model's ROC-AUC is ~0.64, not 0.95.** Even a perfect model cannot
distinguish a 0.40-probability order that returned from a 0.40-probability order that
did not — the label is genuinely stochastic. Reporting 0.95 on this data would mean
the model had memorised order IDs, not learned behaviour.

---

## Injected pattern 3 — chargeback correlations

Chargebacks apply to prepaid orders only (COD cannot be charged back):

| Condition | P(chargeback) |
|---|---|
| Prepaid, value > ₹4,000 | 0.10 |
| Prepaid, otherwise | 0.03 |

These are the orders the chargeback-evidence responder targets.

---

## The planted false positive: `ORD_GOOD_042`

One order is deliberately engineered to be **wrongly flagged**, and it is deliberately
placed in the held-out set so it is scored honestly.

Priya Nair is a real customer. Her phone, device, VPA and IP are all her own. She
places a ₹4,249 COD fashion order the evening before RING_4's burst. Her address is:

```
Ring base : House 157, Park Street, Bandra, Jaipur   (+ "Flat 157", "No. 157", "house 157")
Priya     : House 162, Park Street, Bandra, Jaipur   <- her own flat, same building
```

Same pincode, same street, same locality. `token_set_ratio` scores 94/100 — five of six tokens
match, only the house number differs — comfortably above the 85 threshold, so the connected-component search sweeps
her into the ring and the policy **blocks** her.

She keeps the order. `label_return = 0`, `label_abuse_ring = 0`.

This costs the system real precision — ring order-level precision is 0.889, not 1.000 —
and that is the point. Shared buildings, shared family devices and shared office IPs are
the number-one source of false positives in production ring detection. The demo exists to
show the part that matters: a human reviewer overriding the machine, and the override
landing in the audit trail with a name and a justification against it.

`scripts/seed_db.py` performs exactly that override, so a judge sees it on first load.

---

## Train / held-out split

* **Rings are split whole.** `RING_4` is assigned entirely to the held-out set. A ring
  cut across the boundary would leak its graph structure into training.
* `ORD_GOOD_042` is forced into the held-out set so the false positive is evaluated.
* The remaining held-out rows are sampled from non-ring orders, **stratified on
  `label_return`**, until the partition is exactly 80 rows.
* `scripts/generate_dataset.py` asserts zero `order_id` overlap before writing, and both
  `ml/train.py` and `ml/evaluate.py` re-assert it at runtime via
  `ml.features.assert_no_leakage`.

Resulting base rates:

| Partition | Rows | Return | Ring | Chargeback | COD |
|---|---|---|---|---|---|
| train | 320 | 0.231 | 0.094 | 0.016 | 0.613 |
| held-out | 80 | 0.212 | 0.100 | 0.062 | 0.588 |

---

## Privacy

Every name, phone number, email, address, device fingerprint, IP and VPA in these files
is generated. No real person's data is present, and none was used at any point.
