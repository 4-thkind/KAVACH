# Razorpay AI Buildathon — Track 2: AI Risk Manager — Winning Build Spec

> **Give this file to ANY AI Agent (Claude, Cursor, Codex, Gemini) and it will build a winning submission. Solo + 6 days (deadline 2 Sept) + AI-built optimized.**

---

## 0. Official Track Definition (Verbatim)

**AI Risk Manager — Stop the merchant losing money to fraud, returns and chargebacks**

Build a working detector, verifier or auto-responder for one class of loss, with measured precision and recall on a held-out test set.

*Why now:* AI-enabled fraud is hitting Indian BFSI while returns and chargebacks quietly eat margin. This track surfaces the risk and ML minded builders the others miss.

*Example directions:* Chargeback evidence responder, Return-risk scorer, Fraud-spike detector, Abuse-ring sentinel

*The bar:* Honest metrics including false-positive cost. Strictly defense-only: anything offense-capable is disqualified.

**Source:** https://razorpay.com/buildathon/ — student-only, internship 6/12 months Bangalore, ₹75k/mo, no resume, public repo + 5 min pitch video + architecture required. Submit at https://forms.gle/d9r2gvxp8cmoZhon9

**Hard Rules:**
- NO offense-capable tooling. No card testing, no bypass, no fake identity generation. Pure defense.
- Must show precision/recall on HELD-OUT test set (not training).
- Must include false-positive cost (₹ lost by blocking good user).
- Every money/risk action must be explainable + audit logged.

---

## 1. Winning Concept: KAVACH — Abuse-Ring Sentinel + Return-Risk Scorer + Chargeback Evidence Responder

### Why this wins over generic "fraud detector"
- Generic = everyone builds `fraud-spike detector` on one CSV + XGBoost. Not memorable.
- KAVACH fuses **3 of 4 example directions into one defence platform** but evaluates as **ONE class of loss: merchant margin loss from abuse/returns**. This is allowed — you pick one loss class (abuse/return-driven loss) and build detector + verifier + auto-responder for it.
- Differentiator: **Graph-based ring detection** (hard to fake, visual wow) + **pre-dispatch return-risk scorer** + **auto-generated chargeback evidence packet** (if order went through and later charged back). This covers the full lifecycle: pre-transaction -> pre-dispatch -> post-transaction.
- Cherry-on-top from Track 1 & 3 (without leaving Track 2):
  - **From Track 1 (Agentic Commerce):** Agent-readable catalog risk check — before checkout completes, `KAVACH MCP Tool` scores risk via function call: `kavach.score_order(order)` -> bounded gated decision (allow / review / block). This is Track 1's agent-readable idea reused defensively.
  - **From Track 3 (Revenue Recovery):** Promise-to-pay + retry logic inverted: for *flagged but legitimate* high-risk orders, instead of blocking, trigger *compliant recovery workflow* — hold for manual review, send OTP verification, then auto-release. Shows stopping rules + recovery, but defensive.

### One-Line Pitch for Video
> KAVACH stops D2C merchants losing 5-15% to COD abuse rings and returns. It detects rings via graph, scores return-risk before dispatch, and auto-generates chargeback evidence after — with honest precision/recall and ₹ false-positive cost.

---

## 2. System Architecture

```
                ┌─────────────────────────────────────────┐
                │         Merchant Store / Checkout       │
                │  (Mock Next.js store, Razorpay Checkout│
                │   Test Mode — no real money)            │
                └──────────────┬──────────────────────────┘
                               │ order.created event
                               ▼
                ┌─────────────────────────────────────────┐
                │         KAVACH API (FastAPI)            │
                │  POST /score  ->  risk + explanation    │
                │  POST /verify ->  OTP/manual review     │
                │  POST /evidence -> chargeback packet    │
                └──────┬──────────────┬──────────────┬────┘
                       │              │              │
        ┌──────────────▼──┐  ┌───────▼────────┐ ┌──▼──────────────────┐
        │ Detector Layer  │  │ Verifier Layer │ │ Auto-Responder      │
        │ • Abuse-Ring    │  │ • OTP verify   │ │ • Block/Review/Hold │
        │   Sentinel      │  │ • Address fuzzy│ │ • Evidence PDF gen  │
        │   (Graph)       │  │   match        │ │ • Audit log         │
        │ • Return-Risk   │  │ • Device       │ │ • Razorpay notes    │
        │   Scorer (XGB)  │  │   fingerprint  │ │   update (test)     │
        └──────────────┬──┘  └───────┬────────┘ └──┬──────────────────┘
                       │             │               │
                ┌──────▼─────────────▼───────────────▼─────┐
                │     ML + Rules Engine + Audit Logger     │
                │  PostgreSQL + Audit JSONL + Metrics      │
                └──────────────────────────────────────────┘
                               │
                ┌──────────────▼──────────────────────────┐
                │ Dashboard (Next.js + Tailwind + Recharts)│
                │  Batch upload, ring graph, scores, audit│
                └─────────────────────────────────────────┘
```

**Key Principle:** Every decision returns `decision, risk_score (0-1), reasons[], signals[], audit_id, action`. No black box.

---

## 3. Dataset — Synthetic but Realistic (YOU MUST GENERATE, DO NOT USE KAGGLE ALONE)

### Why synthetic
- Required: 50+ record batch, but winning submission shows 300+ to prove robustness. Held-out mandatory.
- Real fraud datasets are outdated / not Indian D2C context. Synthetic lets you inject rings + COD abuse + Indian signals (phone, UPI VPA, pincode, COD).

### Generation Spec (Python script: `scripts/generate_dataset.py`)
- **Total:** 400 orders (320 train, 80 held-out test — stratified). Seed=42 for reproducibility.
- **Schema per order:**

| Field | Type | Notes |
|-------|------|-------|
| `order_id` | string | `ORD_001` |
| `created_at` | datetime | spread over 14 days, with spikes |
| `customer_id` | string | |
| `phone` | string | 10 digits, inject reuse for rings |
| `email` | string | |
| `address_text` | string | free text, fuzzy variants for same address |
| `pincode` | string | 6 digits |
| `city_state` | string | |
| `device_id` | string | fingerprint, reuse across ring |
| `ip` | string | |
| `vpa` | string | `name@upi`, reuse |
| `payment_method` | enum | `COD, prepaid_card, prepaid_upi, netbanking` |
| `order_value` | float | 500-8000, COD higher return risk |
| `items` | json | `[{sku, category, qty, price}]` — categories: fashion, electronics, beauty (fashion high return) |
| `label_abuse_ring` | 0/1 | 1 if part of planted abuse ring |
| `label_return` | 0/1 | 1 if returned (15-20% base, correlated) |
| `label_chargeback` | 0/1 | 1 if chargeback (3% of prepaid) |

- **Injected Patterns (critical for ML to learn):**
  - **Rings:** 4 rings × 8-12 orders each = 38-45 orders. Each ring shares >=2 of: `phone` (exact), `address_text` (fuzzy same, e.g., "House 12, MG Road" vs "H.No 12 MG Rd"), `device_id`, `vpa`, `pincode`. Spread over 48h burst.
  - **Velocity:** ring orders within 2h window, COD only, high qty (3x), same SKU.
  - **Return correlation:** `COD + fashion + order_value > 3000 + new customer + pincode distance > 500km` => 40% return rate. Prepaid electronics => 2% return.
  - **Chargeback correlation:** prepaid orders with `device_id reuse + ip mismatch + high value` => 10% chargeback.
- **Output:** `data/orders.csv`, `data/rings.json` (ground truth for eval, not used in training), `data/README.md` explaining generation logic (judges love transparency).

### Optional Augmentation (Cherry: add 50 real-ish anonymized rows from public dataset mapped to same schema to show generalization, but keep synthetic as primary).

---

## 4. Backend + ML Workflow (The Core That Wins)

### 4.1 Tech Stack
- **API:** FastAPI + Pydantic, `uvicorn`
- **ML:** Python 3.11, scikit-learn, XGBoost (or LightGBM), networkx (graph), rapidfuzz (address fuzzy), pandas, numpy
- **DB:** PostgreSQL (or SQLite for speed — but spec PostgreSQL, fallback SQLite if needed) + `audit_logs` table + `audit.jsonl` file backup
- **Auth:** No auth needed for demo, but add `X-API-Key` guard to show bounded access.

### 4.2 Feature Engineering (must be explainable)
Per order, compute:

```
graph_features:
  - phone_reuse_7d: count orders sharing phone last 7d
  - address_fuzzy_cluster_size: cluster size via rapidfuzz >=85 score
  - device_reuse_7d, vpa_reuse_7d, ip_reuse_7d
  - pincode_velocity: orders to same pincode in 24h
time_features:
  - hour, is_night, days_since_customer_first_order, order_velocity_24h_per_customer
order_features:
  - order_value, item_qty, is_cod, is_fashion, is_high_value (>3000)
  - cod_ratio_per_phone (historical)
risk_history:
  - customer_prior_returns, customer_prior_abuse_flag (from train only, no leakage)
```

**No leakage:** compute historical features using only past orders (sort by created_at, rolling window). Held-out never used.

### 4.3 Models (Two, evaluated separately + fused)

1.  **Abuse-Ring Sentinel (Graph + Rules + ML):**
    - Step A: Build graph via `networkx`: nodes=orders, edges if share `phone` OR `fuzzy address` OR `device_id` OR `vpa` (weight). Find connected components size >=3 + time burst <=48h => candidate ring.
    - Step B: Score ring via rules: `size * cod_ratio * velocity` -> `ring_score`. ML optional: train logistic regression on graph features to predict `label_abuse_ring`.
    - Output: `is_ring (bool), ring_id, ring_score, members[], reasons`.

2.  **Return-Risk Scorer (XGBoost Classifier):**
    - Target: `label_return`
    - Train on 320, validate 5-fold. Hyperparams: max_depth 6, n_estimators 200.
    - Calibrate with `CalibratedClassifierCV` to get true 0-1 probability.
    - Output: `return_prob (0-1), top 3 SHAP reasons` (e.g., "COD + fashion + new customer").

3.  **Fusion / Decision Policy (explainable):**
    ```
    if is_ring and ring_score > 0.7: decision = "block" (or "review" if conservative)
    elif return_prob > 0.65: decision = "hold_for_verification" (OTP)
    elif return_prob > 0.4: decision = "review"
    else: decision = "allow"
    ```
    Always return `reasons[]`. This policy is tunable via config — show in dashboard.

### 4.4 Verifier Layer (Defense-Only)
- **OTP Verification (Mock):** For `hold` decisions, trigger mock OTP flow: `POST /verify/request {order_id}` -> generate 6-digit OTP (store hashed), `POST /verify/confirm {order_id, otp}` -> mark verified, release order. No real SMS needed, but log everything.
- **Address Fuzzy Verify:** Show `rapidfuzz` score between address_text and pincode city — flag mismatch.

### 4.5 Auto-Responder (What Track Asks)
- **Block/Review/Hold:** Update order status in DB (`status: allowed | review | blocked | held | verified`).
- **Razorpay Test Mode Integration (Track 1/3 Cherry — optional but huge bonus):**
  - Use `razorpay` npm/pip SDK in **test mode** only. On `allow`, create Razorpay Order via `POST https://api.razorpay.com/v1/orders` (test key). On `block`, do NOT create order + log reason. This proves you gated money.
  - Add `notes.kavach_decision` to Razorpay order notes. Show dashboard calling Razorpay test API — proves bounded money action.
  - Docs: https://razorpay.com/docs/api/orders + https://razorpay.com/docs/payments/test-card-details — use test keys from Dashboard (never real).
- **Chargeback Evidence Responder:** For orders that are prepaid and flagged `chargeback` in test, auto-generate evidence packet: `evidence/{order_id}.pdf` or `.json` containing: invoice, delivery proof (mock tracking), communication log, risk score at time of order, audit trail. This is the `Chargeback evidence responder` example direction.

### 4.6 Audit Trail (NON-NEGOTIABLE)
- **File:** `audit/audit.jsonl` append-only. Each line:
  ```json
  {"ts":"2026-08-30T10:00:00Z","audit_id":"AUD_001","order_id":"ORD_123","input_hash":"...","features":{},"return_prob":0.72,"is_ring":true,"ring_id":"RING_2","decision":"review","reasons":["phone reused 4x in 24h","address fuzzy match 3 orders","COD + fashion high return"], "policy_version":"v1","actor":"kavach_v1"}
  ```
- **DB Table:** `audit_logs` mirrors file for dashboard query.
- **Requirement:** Every money decision explainable. Show audit table in video. Include 1 failure: good user flagged as review -> manual override -> log `overridden_by: human`.

### 4.7 Evaluation (Held-Out — THE BAR)

**Script:** `ml/evaluate.py` runs ONLY on `data/orders_heldout.csv` (80 rows) that training never saw.

Must print and save to `ml/metrics.json`:
- **Abuse-Ring:** Precision, Recall, F1, Confusion Matrix, `ring-level` metrics (how many of 1-2 held-out rings caught).
- **Return-Risk:** Precision, Recall, F1, ROC-AUC, PR-AUC, confusion at thresholds 0.4, 0.65.
- **False-Positive Cost:** `FP * avg_order_value * margin (assume 20%) + FP * verification_cost (₹15 OTP)` . Example: `12 FP * ₹2000 * 0.2 = ₹4800 lost + ₹180 = ₹4980`. Show table: `cost at threshold 0.4 vs 0.65`.
- **Honest section:** `Limitations: ...` — e.g., "Misses single-order fraud, struggles with new address variants, needs 7d history".
- **Artifact:** `ml/metrics.md` with tables + charts (matplotlib) + honest failure analysis.

**Example honest output to aim for (don't fake, but target similar):**
```
Return-Risk @0.65: P 0.78 R 0.71 F1 0.74 ROC-AUC 0.84
Ring: P 0.88 R 0.83 F1 0.85 (caught 1/1 ring in held-out)
FP Cost @0.65: ₹4,980 vs @0.4: ₹12,400 — tradeoff explained.
```

---

## 5. Frontend — Dashboard Spec (What Judges See)

### Tech: Next.js 14 (App Router) + Tailwind + Recharts + React Flow (for ring graph) + shadcn/ui

### Pages

**1. `/` — Overview (Hero)**
- Header: KAVACH — AI Risk Manager for D2C. Tagline: Explainable defense, honest metrics.
- KPI Cards: `Held-out Precision / Recall / FP Cost / Ring Caught` (pull from `ml/metrics.json`).
- Batch Health: `Total Orders, Flagged, Review, Blocked, Held`.
- Recent Audit Mini-Table.

**2. `/batch` — Batch Upload & Scoring**
- Upload `orders.csv` or use seeded 80 held-out. Button: `Score Batch`.
- Table: `order_id | value | method | return_prob | is_ring | decision | reasons (tooltip) | action`.
- Filters: `All / Review / Blocked / Ring`.
- Bulk action: `Generate Evidence for Chargebacks`.

**3. `/ring/[ringId]` — Ring Graph (WOW)**
- React Flow graph: nodes = orders, edges = shared signal (color by signal type: phone=red, device=blue, address=orange).
- Side panel: `Ring Score, Members, Timeline Burst Chart, Reasons`.
- Button: `Mark as Abuse (audit)` / `Dismiss as FP (audit)`.

**4. `/audit` — Audit Trail**
- Searchable table of `audit.jsonl`: `ts | order_id | decision | reasons | policy_version | actor`.
- Click -> slide-over with full features + model explanation (SHAP bar chart).
- Export: `Download Audit JSONL / Evidence PDF`.

**5. `/metrics` — Honest Metrics (CRITICAL)**
- Cards: Precision, Recall, F1, ROC, FP Cost as above.
- Charts: Confusion matrix heatmap, Precision-Recall curve, FP Cost vs Threshold line.
- Section: `What we got wrong` — list 2-3 false positives/negatives with explanation.
- Section: `Policy Tuning` — slider for thresholds 0.4-0.7, live FP cost update (no retrain).

**6. `/verify` — Verifier Demo (Cherry from Track 3)**
- For `held` orders, show OTP flow: `Send OTP (mock) -> Enter OTP -> Verified -> Released`. Log to audit.

**Design Notes:**
- Dark fintech theme (Razorpay blue #0d0d3f, white, red for risk). Clean, not gimmicky.
- Every decision has `Why?` tooltip with reasons — shows explainability.
- No real money UI — test mode badge everywhere.

---

## 6. Database Schema

### PostgreSQL (or SQLite `kavach.db` fallback — code must support both via `DATABASE_URL`)

```sql
-- orders
CREATE TABLE orders (
  order_id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ,
  customer_id TEXT,
  phone TEXT,
  address_text TEXT,
  pincode TEXT,
  city_state TEXT,
  device_id TEXT,
  ip TEXT,
  vpa TEXT,
  payment_method TEXT,
  order_value NUMERIC,
  items JSONB,
  label_abuse_ring INT,
  label_return INT,
  label_chargeback INT,
  status TEXT DEFAULT 'pending' -- pending, allowed, review, blocked, held, verified
);

-- risk_scores (one per scoring run)
CREATE TABLE risk_scores (
  id SERIAL PRIMARY KEY,
  order_id TEXT REFERENCES orders(order_id),
  scored_at TIMESTAMPTZ DEFAULT NOW(),
  return_prob FLOAT,
  is_ring BOOLEAN,
  ring_id TEXT,
  ring_score FLOAT,
  decision TEXT,
  reasons JSONB,
  features JSONB,
  audit_id TEXT
);

-- audit_logs (mirror of audit.jsonl)
CREATE TABLE audit_logs (
  audit_id TEXT PRIMARY KEY,
  ts TIMESTAMPTZ,
  order_id TEXT,
  decision TEXT,
  reasons JSONB,
  input_hash TEXT,
  policy_version TEXT,
  actor TEXT,
  overridden_by TEXT,
  evidence_path TEXT
);

-- rings
CREATE TABLE rings (
  ring_id TEXT PRIMARY KEY,
  detected_at TIMESTAMPTZ,
  members JSONB, -- [order_ids]
  signals JSONB, -- {phone: [orders], device: ...}
  ring_score FLOAT
);

-- verification
CREATE TABLE verifications (
  order_id TEXT PRIMARY KEY,
  otp_hash TEXT,
  otp_sent_at TIMESTAMPTZ,
  verified_at TIMESTAMPTZ,
  status TEXT -- sent, verified, expired
);
```

**Indexes:** `phone, device_id, vpa, created_at, decision`.

---

## 7. APIs Needed (All Test/Mock — No Real Money)

| API | Purpose | How To | Required? |
|-----|---------|--------|-----------|
| **Razorpay Orders API (Test Mode)** | Prove gated money action. On `allow`, create test order; on `block`, skip. | Sign up https://dashboard.razorpay.com -> Test Mode -> Keys -> `rzp_test_xxx` + `secret`. Use `razorpay` npm: `razorpay.orders.create({amount: value*100, currency:"INR", notes:{kavach_decision}})` . Docs: https://razorpay.com/docs/api/orders | **Strongly recommended (cherry)** |
| **Razorpay Test Cards / UPI** | Simulate prepaid vs COD | Use test cards `4111 1111...` https://razorpay.com/docs/payments/test-card-details | If using Razorpay |
| **Mock OTP (No external API)** | Verifier flow | Generate `crypto.randomInt(100000,999999)`, log, show in UI (no SMS provider needed). Justify: defense demo without PII cost. | **Yes (mock is fine)** |
| **Optional: Sarvam / ElevenLabs (Hinglish)** | Cherry Track 3: voice for verification call | Only if you want to add voice — but NOT needed for Track 2 win. If added, mock with `say "Namaste, kripya OTP batayein"` placeholder. | No — skip to stay focused |
| **No other external APIs** | Keep defense-only | — | — |

**Keys:** Never commit. Use `.env` + `.env.example`.

---

## 8. Project Structure (AI Must Follow)

```
kavach/
├── README.md                    # 1-pager: problem, demo link, metrics, architecture img
├── ARCHITECTURE.md              # Detailed diagram + decisions + limitations
├── .env.example
├── data/
│   ├── orders.csv               # 320 train
│   ├── orders_heldout.csv       # 80 test (NEVER train)
│   ├── rings.json
│   └── README.md
├── scripts/
│   ├── generate_dataset.py
│   └── seed_db.py
├── ml/
│   ├── features.py
│   ├── train.py                 # trains both models, saves models/*.pkl
│   ├── evaluate.py              # held-out only, writes metrics.json/.md
│   ├── metrics.json
│   └── models/
├── backend/
│   ├── app.py                   # FastAPI
│   ├── models.py                # Pydantic
│   ├── risk_engine.py           # fusion policy
│   ├── graph.py                 # ring detection
│   ├── audit.py                 # jsonl + db logger
│   ├── razorpay_client.py       # test mode wrapper (feature flagged)
│   └── requirements.txt
├── frontend/
│   ├── app/(routes)/            # Next.js
│   ├── components/
│   ├── lib/api.ts
│   └── package.json
├── audit/
│   └── audit.jsonl
├── evidence/
│   └── {order_id}.json          # generated packets
└── docs/
    └── VIDEO_SCRIPT.md
```

---

## 9. Execution Instructions for AI Agent (Step-by-Step, No Day Wise)

**Order of execution (dependency sorted):**

1.  **Generate Data First:** Run `python scripts/generate_dataset.py --n 400 --seed 42`. Verify 4 rings injected, address fuzzy variants present, train/test split stratified. Commit data + README.
2.  **Build Features + Train:** Implement `ml/features.py` with no-leakage rolling. Train both models via `ml/train.py`. Save to `ml/models/`. Print CV metrics.
3.  **Evaluate Honestly:** Run `ml/evaluate.py` on `orders_heldout.csv` ONLY. Fail if any held-out row leaked into train. Write `ml/metrics.json` + `ml/metrics.md` with tables + honest limitations. This file must be shown in dashboard and video.
4.  **Backend API:** Build FastAPI with 4 endpoints: `POST /score` (single), `POST /score/batch` (csv upload), `POST /verify/request`, `POST /verify/confirm`, `GET /metrics` (serves metrics.json), `GET /audit`. Add `audit.py` that writes dual jsonl+db. Add `graph.py` ring detection. Feature flag `RAZORPAY_ENABLED=false` default.
5.  **DB Seeding:** `python scripts/seed_db.py` loads both CSVs into orders table. Verify indexes.
6.  **Frontend:** Scaffold Next.js + Tailwind + shadcn. Implement 6 pages above. Use `Recharts` for metrics, `React Flow` for ring graph. Fetch from backend. Mock OTP UI works end-to-end.
7.  **Razorpay Cherry (if time):** Enable flag, wire `razorpay_client.py` to create test order on `allow`. Show notes. Test with test key — never real.
8.  **Evidence Generator:** For orders where `label_chargeback=1` and decision != allow, generate JSON/PDF packet via `backend/evidence.py` (python `fpdf2` or just JSON — JSON is acceptable for win).
9.  **Polish for Bar:**
    - Audit trail searchable + explains every decision.
    - Metrics page honest: show FP cost tradeoff + failure cases.
    - One graceful failure demo: `ORD_good_042` flagged review -> human overrides -> audit shows `overridden_by: human`.
    - No offense: add `DEFENSE_ONLY.md` doc stating you refused to build bypass tools.
10. **Submission Artifacts:**
    - `README.md` with: problem, how to run (`docker-compose up` or `pip install + npm run dev`), demo credentials, architecture image, metrics table, link to video.
    - `ARCHITECTURE.md` with diagram (mermaid) + decisions (why graph + xgb, why thresholds).
    - Public GitHub repo, clean commits.
    - **5-min video script (docs/VIDEO_SCRIPT.md):** 0:00-0:30 problem (COD abuse eats margin), 0:30-2:00 live batch scoring + ring graph, 2:00-3:30 metrics + FP cost + held-out, 3:30-4:30 audit trail + OTP verifier + evidence packet + 1 failure handled, 4:30-5:00 defense-only + why it wins + Razorpay test mode if enabled.

**AI Agent Quality Checks (must pass before submit):**
- [ ] `ml/evaluate.py` never imported train data.
- [ ] `audit.jsonl` has entry per decision, reasons non-empty.
- [ ] Dashboard shows FP cost number (not just precision).
- [ ] At least 1 ring visualized with multiple signals.
- [ ] Evidence packet generated for 1 chargeback order.
- [ ] No real Razorpay keys committed.
- [ ] `DEFENSE_ONLY.md` present.

---

## 10. Cherry Features from Track 1 & 3 That Strengthen Track 2 (Without Disqualification)

Add these *after* core is shippable — they make it "KAVACH is not just detector, it's platform":

- **Track 1: Agent Tool (`kavach.score_order`):** Expose `POST /score` as MCP/function tool. In README show example: `AI buyer calls kavach.score_order(order) before checkout -> gated`. Code: `mcp/tool.py` with schema. No need to build full store — just demo curl.
- **Track 3: Compliant Hold & Release Workflow:** For `hold_for_verification`, implement stopping rule: `max 2 OTP attempts, 10 min expiry, then auto-review`. Log `attempts`. This is Track 3's bounded workflow, but defensive.
- **Track 3: Promise-to-Pay Tracker (inverted):** For high-value flagged orders where customer verifies, offer `Pay Later (mock)` — track promise. Shows you think about recovery *after* defense.
- **UX Cherry: Hinglish Microcopy:** In verify page, show Hinglish: `“Aapka order verification ke liye roka gaya hai — kripya OTP daalein”`. Tiny but memorable for Indian BFSI.

**Do NOT add:** actual money recovery agent that chases users aggressively — that drifts from defense. Keep recovery *compliant, gated, verified*.

---

## 11. How Judges Will Score You (Optimize For This)

- **40% Working detector + honest metrics:** Held-out precision/recall + FP cost present = pass. Fake 0.99 = fail.
- **30% Explainability + audit:** Every block has why + graph. Failure handled gracefully.
- **20% Indian D2C realism:** COD, UPI VPA, pincode, Hinglish, Razorpay test mode.
- **10% Craft:** Clean repo, video, architecture, defense-only stance.

**Winning is not highest accuracy — it's most *honest & explainable* defense that a merchant could actually enable without fear.**

---

## 12. Quick Start for AI Agent (Commands)

```bash
# Backend
python -m venv venv && source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r backend/requirements.txt
python scripts/generate_dataset.py
python scripts/seed_db.py
python ml/train.py
python ml/evaluate.py  # check ml/metrics.json
uvicorn backend.app:app --reload --port 8000

# Frontend
cd frontend && npm install && npm run dev  # port 3000

# Env
# backend/.env
DATABASE_URL=postgresql://user:pass@localhost:5432/kavach  # or sqlite:///./kavach.db
RAZORPAY_KEY_ID=rzp_test_xxx
RAZORPAY_KEY_SECRET=xxx
RAZORPAY_ENABLED=false
```

**Never commit `.env`. Commit `data/` + `ml/metrics.*` + `audit/` sample.**

---

## 13. Submission Checklist (2 Sept)

- [ ] Public GitHub repo with above structure
- [ ] `README.md` with how to run + metrics table + Razorpay test note
- [ ] `ARCHITECTURE.md` with mermaid diagram
- [ ] `ml/metrics.md` + `ml/metrics.json` (held-out, honest)
- [ ] `audit/audit.jsonl` sample + Defense-only doc
- [ ] Frontend deployed (Vercel) + Backend deployed (Render/Fly) OR localhost demo recorded
- [ ] 5-min pitch video (YouTube unlisted) — follow `docs/VIDEO_SCRIPT.md`
- [ ] Form: https://forms.gle/d9r2gvxp8cmoZhon9 with repo + video + architecture

**Defense-only oath to include in README:** "KAVACH is strictly defense-only. It detects and verifies abuse, never enables it. No card testing, no identity synthesis, no bypass tools were built. All money actions are bounded, gated, and audit-logged in Razorpay Test Mode."

---

> **Final note to AI Agent:** Build ugly first, metrics honest first, audit first. Polish UI last. Judges forgive simple UI if metrics + audit are airtight. They do not forgive 0.99 accuracy with no held-out or missing FP cost.
