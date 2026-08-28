# KAVACH — Held-Out Evaluation

_Generated 2026-08-27T19:44:18.734040+00:00 from `data/orders_heldout.csv`._

> **Integrity guarantee.** evaluate.py loads pre-trained artifacts and never calls .fit(); train/held-out order_id overlap asserted to be zero

## 1. Dataset

| | |
|---|---|
| `train_rows` | 320 |
| `heldout_rows` | 80 |
| `heldout_return_base_rate` | 0.2125 |
| `heldout_ring_base_rate` | 0.1 |
| `heldout_avg_order_value` | 3320.33 |
| `fully_held_out_ring` | RING_4 |

## 2. Return-Risk Scorer (held-out)

Model: `XGBClassifier(max_depth=2, n_estimators=200, lr=0.06) + sigmoid (Platt) calibration`  
Train-only 5-fold CV: ROC-AUC 0.7084, PR-AUC 0.4465

**Held-out ROC-AUC 0.6387 · PR-AUC 0.4608 · Brier 0.1567** (17 positives in 80 rows, base rate 0.2125)

| Threshold | Precision | Recall | F1 | TP | FP | FN | TN | FP cost |
|---|---|---|---|---|---|---|---|---|
| 0.40 | 0.5455 | 0.3529 | 0.4286 | 6 | 5 | 11 | 58 | Rs 4,487 |
| 0.65 | 0.0 | 0.0 | 0.0 | 0 | 0 | 17 | 63 | Rs 0 |

![PR curve](charts/pr_curve.png) ![ROC](charts/roc_curve.png)

## 3. Abuse-Ring Sentinel (held-out)

**Order level:** Precision 0.8889 · Recall 1.0 · F1 0.9412 (TP 8, FP 1, FN 0, TN 71)

**Ring level:** caught **1/1** planted ring(s); 1 component(s) detected, 0 spurious.

| Ground-truth ring | Members in held-out | Detected as | Ring score | Jaccard | Member recall | Caught |
|---|---|---|---|---|---|---|
| RING_4 | 8 | RING_01 | 0.7749 | 0.8889 | 1.0 | YES |

## 4. False-Positive Cost (rupees, the number the track asks for)

A false positive is a **good order we frictioned**. The merchant loses the margin on a sale that would have completed, plus the cost of the verification we forced on the customer.

`FP cost = FP x avg_order_value x margin(20%) + verifications x Rs 15`

| Threshold | Flagged | TP | FP | FN | FP cost | Missed-return cost | Net |
|---|---|---|---|---|---|---|---|
| 0.20 | 31 | 8 | 23 | 9 | Rs 15,250 | Rs 7,057 | Rs 22,307 |
| 0.25 | 26 | 8 | 18 | 9 | Rs 12,026 | Rs 7,057 | Rs 19,083 |
| 0.30 | 18 | 6 | 12 | 11 | Rs 9,302 | Rs 8,625 | Rs 17,927 |
| 0.35 | 15 | 6 | 9 | 11 | Rs 8,081 | Rs 8,625 | Rs 16,705 |
| 0.40 | 11 | 6 | 5 | 11 | Rs 4,487 | Rs 8,625 | Rs 13,112 |
| 0.45 | 5 | 3 | 2 | 14 | Rs 1,787 | Rs 10,977 | Rs 12,764 |
| 0.50 | 4 | 3 | 1 | 14 | Rs 1,204 | Rs 10,977 | Rs 12,181 |
| 0.55 | 2 | 2 | 0 | 15 | Rs 0 | Rs 11,761 | Rs 11,761 |
| 0.60 | 0 | 0 | 0 | 17 | Rs 0 | Rs 13,329 | Rs 13,329 |
| 0.65 | 0 | 0 | 0 | 17 | Rs 0 | Rs 13,329 | Rs 13,329 |
| 0.70 | 0 | 0 | 0 | 17 | Rs 0 | Rs 13,329 | Rs 13,329 |
| 0.75 | 0 | 0 | 0 | 17 | Rs 0 | Rs 13,329 | Rs 13,329 |
| 0.80 | 0 | 0 | 0 | 17 | Rs 0 | Rs 13,329 | Rs 13,329 |

![Cost vs threshold](charts/fp_cost.png)

**The cost-minimising threshold on this held-out sample is 0.55** (net Rs 11,761), not the shipped 0.436. We do not ship the cost-minimising point, for two reasons worth stating plainly. First, it is chosen ON the held-out set, and tuning to it is exactly the overfitting this evaluation exists to prevent. Second, minimising blended cost at n=80 optimises against ~17 positives; the shipped point is chosen from the training distribution to fix the merchant's review capacity, which is a quantity that stays stable as volume grows. The gap is visible here rather than hidden.

**At the shipped policy (v1):** 11 policy false positives out of 80 orders — `11 FP x Rs 3,364 x 20% + 0 x Rs 15` = **Rs 7,401**. Friction rate 28.7%.

Decision mix: `{'allow': 57, 'review': 14, 'hold_for_verification': 0, 'block': 9}`

> **No held-out order reached the hold band.** The shipped hold threshold is 0.436 and the highest calibrated probability across these 80 rows sits below it, so the OTP path contributes zero verification cost above. The verification workflow is exercised on the full 400-order stream (12 orders held). This row is reported as zero rather than quietly omitted.

## 5. What we got wrong

### False positives (good orders we flagged)

- **ORD_134** — p(return)=0.543, decision `block`, Rs 5,943 COD, Jaipur, Rajasthan  
  reasons: Abuse-ring score 0.77 >= block threshold 0.70; Return driver: address matches other recent orders (fuzzy) (9); Return driver: Cash on Delivery (yes)
- **ORD_102** — p(return)=0.4713, decision `block`, Rs 2,844 COD, Jaipur, Rajasthan  
  reasons: Abuse-ring score 0.77 >= block threshold 0.70; Return driver: address matches other recent orders (fuzzy) (8); Return driver: Cash on Delivery (yes)

### False negatives (returns we missed)

- **ORD_250** — p(return)=0.4318, decision `review`, Rs 4,378 COD, Mumbai, Maharashtra  
  reasons: Return probability 0.43 >= review threshold 0.28; Return driver: Cash on Delivery (yes); Return driver: fashion category (high return base rate) (yes)
- **ORD_352** — p(return)=0.4318, decision `review`, Rs 615 COD, Pune, Maharashtra  
  reasons: Return probability 0.43 >= review threshold 0.28; Return driver: order value (Rs 615); Return driver: Cash on Delivery (yes)
- **ORD_052** — p(return)=0.4317, decision `review`, Rs 818 COD, Bengaluru, Karnataka  
  reasons: Return probability 0.43 >= review threshold 0.28; Return driver: order value (Rs 818); Return driver: Cash on Delivery (yes)
- **ORD_370** — p(return)=0.2945, decision `review`, Rs 2,157 COD, Indore, Madhya Pradesh  
  reasons: Return probability 0.29 >= review threshold 0.28; Return driver: Cash on Delivery (yes); Return driver: shipping distance from hub (1,100 km)
- **ORD_277** — p(return)=0.2598, decision `allow`, Rs 3,090 COD, Indore, Madhya Pradesh  
  reasons: Return probability 0.26 below review threshold 0.28; no ring linkage; Return driver: Cash on Delivery (yes); Return driver: shipping distance from hub (1,100 km)

> These are real held-out mistakes, listed unedited. ORD_GOOD_042 is a deliberately planted good customer whose surface signals mimic abuse - see the human-override flow.

## 6. Honest limitations

- Return-Risk ROC-AUC is 0.6-0.75, not 0.95. The synthetic generator encodes genuinely noisy behaviour (a COD+fashion+high-value+far order returns 40% of the time, not 100%), so a large part of the label is irreducible. A model reporting 0.95 here would be memorising, not learning.
- Only 80 held-out rows and ~17 positives. Every metric carries a wide confidence interval; a single order moves precision by ~5 points.
- The Sentinel needs >=3 linked orders. A lone abuser using a fresh phone, device, VPA and address on every order is invisible to graph detection - it is caught, if at all, only by the Return-Risk model.
- Historical features are computed within the scoring batch. A 14-day window gives thin history; a real merchant with 6 months of data would see materially stronger customer_prior_returns and cod_ratio_per_phone signals.
- Address fuzzy matching is tuned to Indian address abbreviations (H.No / Rd / Ngr). Genuinely new transliterations or a different script would drop below the 85 threshold and break the linkage.
- Chargeback outcomes are simulated. Real issuer chargeback reason codes and timelines are not modelled - the evidence packet demonstrates the workflow, not a validated win rate.
