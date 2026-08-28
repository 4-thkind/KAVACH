# KAVACH — AI Risk Manager for Indian D2C

**Razorpay AI Buildathon · Track 2 · Defense-only**

> KAVACH stops D2C merchants losing margin to COD return abuse, coordinated abuse rings
> and chargebacks. It detects rings with a graph, scores return risk before dispatch,
> verifies instead of blocking, and generates chargeback evidence after — with honest
> held-out precision/recall and the false-positive bill in rupees.

**Jump to:** [What you need](#what-you-need-to-run-this) · [Run it](#run-it--step-by-step) ·
[Common doubts](#common-doubts-answered) · [How to read the numbers](#how-to-analyse-what-youre-looking-at) ·
[Results](#honest-held-out-results) · [Troubleshooting](#troubleshooting)

---

## The problem

An Indian D2C brand shipping COD loses 5–15% of gross margin to abuse and returns, and
almost none of it looks like fraud when you inspect a single order:

* One person orders three kurtas COD, keeps one, refuses two at the door. Repeat weekly.
* Eight orders land in two hours from the same building, the same device fingerprint, the
  same UPI handle, and four spellings of the same address. Individually, all normal.
* A prepaid order arrives, is delivered, and is charged back four weeks later — and the
  merchant spends a day assembling evidence they may not win with.

The one class of loss KAVACH addresses is **merchant margin lost to abuse and returns**,
and it covers that class end to end rather than doing one slice well.

---

## What it does

| Stage | Component | What it produces |
|---|---|---|
| Pre-transaction | **Abuse-Ring Sentinel** — NetworkX connected components over shared phone / device / UPI VPA / RapidFuzz-matched address | `is_ring`, `ring_id`, `ring_score`, members, the exact shared signals |
| Pre-dispatch | **Return-Risk Scorer** — calibrated XGBoost over leakage-safe rolling features | `return_prob` (a real probability), top SHAP drivers in plain English |
| Decision | **Fusion policy** — a 4-number JSON file, not a model | `decision`, `action`, `reasons[]`, `signals[]`, `audit_id` |
| Verification | **Bounded hold & release** — mock OTP, salted hash, expiry, attempt cap | held → sent → verified → released, every step logged |
| Post-transaction | **Chargeback evidence responder** | a submittable PDF + JSON packet per disputed order |
| Always | **Append-only audit trail** | hash-chained JSONL + queryable table |

Every decision returns `decision, risk_score, reasons[], signals[], audit_id, action`.
There is no path through this system that produces an unexplained number.

---

## What you need to run this

### You need exactly two things

| Requirement | Version | Check it |
|---|---|---|
| **Python** | 3.10 or newer (built and tested on 3.14) | `python --version` |
| **Node.js** | 18 or newer (built and tested on 24) | `node --version` |

That is the complete list.

### You do NOT need any of these

| Thing | Why you don't need it |
|---|---|
| **A database server** | KAVACH uses SQLite, which is a *file* (`kavach.db`), not a service. The driver ships inside Python. Nothing installs, nothing listens on a port. |
| **PostgreSQL** | Supported but entirely optional — one env var switches to it. The schema is identical. |
| **A `.env` file** | Every setting has a working default in code. `.env` is for *overriding* defaults, and there is nothing you need to override. |
| **Any API key** | See [Common doubts](#common-doubts-answered) below. Both key types in this project are opt-in. |
| **A Razorpay account** | The money gate defaults to an internal mock adapter with identical audit semantics. |
| **An SMS provider (Twilio, MSG91…)** | The OTP verifier is a mock. The code is generated locally, hashed, and shown in the UI for the demo. |
| **Docker** | Two processes, started with two commands. |
| **A GPU** | Training the model takes about 4 seconds on a laptop CPU. |

---

## Run it — step by step

Everything runs from the project root: `track2RazorPay/`.

### Step 1 — Python environment

```bash
python -m venv venv

venv\Scripts\activate           # Windows (PowerShell or CMD)
# source venv/bin/activate      # macOS / Linux

pip install -r backend/requirements.txt
```

Installs FastAPI, XGBoost, scikit-learn, NetworkX, RapidFuzz, pandas, matplotlib, fpdf2.
Takes 1–3 minutes the first time.

### Step 2 — Generate the dataset

```bash
python scripts/generate_dataset.py --n 400 --seed 42
```

<details>
<summary>Expected output</summary>

```
train        :  320 rows -> data/orders.csv
held-out     :   80 rows -> data/orders_heldout.csv
rings planted: 4 (38 orders); held-out ring: RING_4
  train     return=0.231 ring=0.094 cb=0.016 cod=0.613
  held-out  return=0.212 ring=0.100 cb=0.062 cod=0.588
```
</details>

Writes `data/orders.csv` (320 training rows), `data/orders_heldout.csv` (80 rows the model
will never see) and `data/rings.json` (ground truth, used only for evaluation). Seed 42
makes this byte-for-byte reproducible — run it twice and you get identical files.

### Step 3 — Train the models

```bash
python ml/train.py
```

<details>
<summary>Expected output</summary>

```
[guard] no overlap between 320 train and 80 held-out rows
[data ] 320 rows x 19 features; return base rate 0.231
[xgb  ] 5-fold CV (train only): {'roc_auc': 0.7084, 'pr_auc': 0.4465, ...}
[calib] in-sample Brier 0.1209
[policy] operating point from train CV quantiles: review >= 0.277, hold >= 0.436
[ring ] detected 3 components in TRAIN; aux LR 5-fold ROC-AUC 1.0000
[ring ] rule score @0.50 on TRAIN: P 1.000 R 1.000
[done ] models -> ml/models/, report -> ml/train_report.json
```
</details>

Reads **only** `data/orders.csv`. It opens the held-out file for exactly one purpose —
asserting zero `order_id` overlap — and never touches its labels. Writes
`ml/models/*.pkl` and picks the policy thresholds, which land in `ml/policy.json`.

### Step 4 — Evaluate honestly

```bash
python ml/evaluate.py
```

<details>
<summary>Expected output</summary>

```
[guard] held-out 80 rows, disjoint from 320 train rows
[guard] model loaded from disk (trained_at ...) - no refit

[return] ROC-AUC 0.6387 PR-AUC 0.4608 Brier 0.1567
[return] @0.40: P 0.545 R 0.353 F1 0.429 | FP cost Rs 4,487
[return] @0.65: P 0.000 R 0.000 F1 0.000 | FP cost Rs 0
[ring  ] order-level P 0.889 R 1.000 F1 0.941
[ring  ] rings caught 1/1 | spurious components 0
[policy] {'allow': 57, 'review': 14, 'hold_for_verification': 0, 'block': 9} | FP bill Rs 7,401
[out   ] ml\metrics.json, ml\metrics.md, ml\charts/
```
</details>

Reads **only** `data/orders_heldout.csv`, loads the pickled models, and never calls
`.fit()`. Writes `ml/metrics.json` (the dashboard reads this exact file), `ml/metrics.md`
(human-readable) and four PNG charts.

> If you delete `ml/models/` and run this, it **fails loudly** rather than quietly
> retraining on the test set. That is deliberate — try it.

### Step 5 — Build the demo state

```bash
python scripts/seed_db.py
```

<details>
<summary>Expected output</summary>

```
[reset] database and audit trail cleared
[seed ] 400 orders inserted (320 train / 80 held-out)
[score] 400 orders -> {'allow': 295, 'review': 54, 'hold_for_verification': 12, 'block': 39}
[rings] 4 detected: RING_01(n=9, score=0.77), RING_02(n=11, score=0.75), ...
[money] TEST MODE (internal mock adapter): created order_MOCK... for ORD_337, refused ORD_095
[otp  ] ORD_378 verified and released
[otp  ] ORD_249 has 1 failed attempt (1 left before lock)
[evid ] 3 chargeback evidence packet(s) generated
[human] ORD_GOOD_042 was 'block' -> overridden to 'allow' by ops.riya
[done ] audit records: 410 (audit/audit.jsonl + audit_logs table)
```
</details>

**This is the step that creates `kavach.db`.** It runs the real scoring pipeline over all
400 orders, then performs the actions a merchant ops team would have performed in a normal
fortnight: gates one money action and refuses another, runs two OTP flows, generates three
evidence packets, and overrides one wrong decision.

Nothing here is faked — every number comes from the real engine. It just means the console
is already interesting when you open it, instead of empty.

### Step 6 — Start the backend

```bash
uvicorn backend.app:app --reload --port 8000
```

Leave this terminal running. Check it works: **http://localhost:8000/health**

You should see `"status":"ok"`, `"orders_in_db":400`, `"api_key_required":false`.
Interactive API docs: **http://localhost:8000/docs**

### Step 7 — Start the frontend

Open a **second terminal**:

```bash
cd frontend
npm install
cp .env.local.example .env.local      # Windows CMD: copy .env.local.example .env.local
npm run dev
```

Open **http://localhost:3000**.

> `.env.local` only contains `NEXT_PUBLIC_API_URL=http://localhost:8000`. If you skip
> copying it the app still works — that URL is the built-in default.

### Step 8 — Verify everything (optional but reassuring)

```bash
python tests/test_kavach.py
```

Should print `19/19 passed`. No pytest needed, though `pytest tests/` also works.

---

## Common doubts, answered

### “There's no API key here, right?”

**Correct — you need zero keys to run everything.** There are two unrelated things called
"key" in this project, and both are opt-in:

| Key | What it is | Default | Do you need it? |
|---|---|---|---|
| `KAVACH_API_KEY` | KAVACH's *own* auth guard on write endpoints | **unset** | **No.** Unset means the API is open, which is what you want for a local demo. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` | Razorpay Orders API credentials | **unused** (`RAZORPAY_ENABLED=false`) | **No.** A built-in mock money adapter runs the identical flow with identical audit records. |

Confirm it yourself:

```bash
curl http://localhost:8000/health
# "api_key_required": false
# "money_adapter": { "provider": "mock", "razorpay_enabled": false, ... }
```

The mock adapter is not a stub that skips the flow — it creates an order object, writes
the KAVACH decision into `notes`, and logs the money action exactly as the real one does.
The only difference is that no network call leaves your laptop. **The demo, the metrics
and the audit trail are complete without any key.**

Setting `KAVACH_API_KEY` is only worth doing if you deploy this somewhere public. Then
every write endpoint requires an `X-API-Key` header (reads stay open), and you'd also set
`NEXT_PUBLIC_KAVACH_API_KEY` in `frontend/.env.local` so the console can send it.

### “I don't have a database on my laptop — how do I handle `kavach.db`?”

**You already have one, and you didn't install anything.** This is the bit that trips
people up:

> **SQLite is a file format, not a database server.**

`kavach.db` is a single ~2 MB file sitting in your project folder. There is no daemon, no
`localhost:5432`, no service to start, no username or password. The driver (`sqlite3`)
ships **inside the Python standard library** — it was there the moment you installed
Python.

```bash
# proof: nothing is listening, and the "database" is just a file
python -c "import sqlite3; print('driver ships with Python:', sqlite3.sqlite_version)"
ls -lh kavach.db          # Windows: dir kavach.db
```

| Question | Answer |
|---|---|
| Do I need to install SQLite? | No. It's inside Python. |
| Do I need to start it? | No. There's no process. |
| Where is my data? | In `kavach.db`, in this folder. That's the whole database. |
| I deleted `kavach.db` — did I break it? | No. Run `python scripts/seed_db.py` and it rebuilds in ~20 seconds. |
| Can I inspect it? | Yes — see below. |
| Is it committed to git? | No. `*.db` is gitignored, because it's a regenerated artifact. |

Want to look inside it?

```bash
python -c "
import sqlite3
c = sqlite3.connect('kavach.db')
print('tables:', [r[0] for r in c.execute(\"select name from sqlite_master where type='table'\")])
print('orders:', c.execute('select count(*) from orders').fetchone()[0])
print('audit :', c.execute('select count(*) from audit_logs').fetchone()[0])
for row in c.execute('select decision, count(*) from risk_scores group by decision'):
    print('  ', row)
"
```

Or use any GUI: [DB Browser for SQLite](https://sqlitebrowser.org/) — open the file, done.

**If you later want PostgreSQL**, you don't change any code. Create a `.env` with:

```
DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/kavach
```

then `pip install "psycopg[binary]"` and re-run `python scripts/seed_db.py`. The schema is
identical — SQLAlchemy's portable `JSON` type becomes `JSONB` automatically. **You do not
need to do this.** SQLite is the intended path for the demo and the submission.

### “There's no `.env` file, only `.env.example`.”

**That's correct and intentional — nothing is missing.**

* `.env.example` is a **documented template**. It lists every variable, what it does, and
  its default. It is committed so reviewers can see what's configurable.
* `.env` is the **real file with real secrets**. It is in `.gitignore`, so it can never be
  committed by accident. That's the standard pattern, and Track 2 explicitly requires that
  no keys land in the repo.
* **You don't need to create one.** Every variable has a working default baked into the
  code, and the loader (`load_dotenv`) simply does nothing when the file is absent.

You would only create a `.env` if you wanted to change something:

```bash
cp .env.example .env      # Windows CMD: copy .env.example .env
```

…and then edit it. For running the demo, judging it, or recording the video: **skip this
entirely.**

### “Do I have to run the pipeline, or is the output already there?”

The generated artifacts (`data/`, `ml/metrics.*`, `ml/models/`, `audit/`, `evidence/`) are
already present and committed, so you can start at **Step 6** and the console works
immediately. Steps 2–5 exist so anyone can prove the numbers are real by reproducing them.

`kavach.db` is the one exception — it's gitignored, so if you clone fresh you must run
`python scripts/seed_db.py` once.

---

## How to analyse what you're looking at

### Where every number comes from

```
scripts/generate_dataset.py ──> data/orders.csv          (320 train)
                            └─> data/orders_heldout.csv  (80 held-out)
                                        │
        ml/train.py ────────────────────┤ reads TRAIN only
                    └──> ml/models/*.pkl │
                    └──> ml/policy.json  │ (thresholds, from train CV quantiles)
                                         │
        ml/evaluate.py ──────────────────┘ reads HELD-OUT only, never .fit()
                    └──> ml/metrics.json ──────> the /metrics page and /  KPI cards
                    └──> ml/metrics.md          the human-readable report
                    └──> ml/charts/*.png

        scripts/seed_db.py ──> kavach.db      ──> /batch, /ring, /verify, /audit
                           └─> audit/audit.jsonl
                           └─> evidence/*.pdf
```

**Nothing in the dashboard is hardcoded.** If you change `data/`, re-run steps 3–5, and
every number on every page changes with it.

### Reading each page

| Page | What to look at | What it means |
|---|---|---|
| **`/`** Overview | Four KPI cards | Held-out ring P/R, return AUC, the ₹ FP bill, friction rate. All from `ml/metrics.json`. |
| | Decision mix | The 400 live orders in `kavach.db`. Blocking is rare on purpose; most friction is reversible. |
| **`/batch`** | Pick a dataset → **Score batch** | Runs the real pipeline live and writes an audit record per row. |
| | Click any row | Drawer: exact feature vector, exact SHAP contributions (red = pushes risk up), signals with values, and the actions. |
| | Filter chips | `Ring linked` shows graph-caught orders; `Charged back` shows evidence candidates. |
| **`/ring/RING_01`** | The graph | Nodes = orders. Edge **colour = which identifier is shared** (red phone, blue device, orange dashed address, purple VPA). Hover a node to isolate its links. |
| | Ring score panel | Plain arithmetic — `0.35·size + 0.25·COD + 0.25·velocity + 0.15·diversity`. You can check it by hand. |
| | Member table | Look at the **Address** column: `House 157` five ways, plus `House 162` — that's the false positive. |
| **`/metrics`** | Threshold table | Two rows. The 0.65 row flags **nothing**, and is shown anyway. |
| | Cost-vs-threshold chart | Red = cost of frictioning good orders. Blue = cost of returns we missed. Amber = the sum. There is no free direction. |
| | Policy slider | Re-applies the policy to **stored** probabilities. No retraining — watch the ₹ bill move in real time. |
| | "What we got wrong" | Every held-out FP and FN by order ID, unedited. |
| **`/verify`** | Send OTP → enter code | Try a **wrong** code first to watch the stopping rule lock the order and escalate. |
| **`/audit`** | Search `ORD_GOOD_042` | The `block`, then the `override` by `ops.riya` above it. Original never edited. |
| | "Hash chain intact" card | Recomputed live over `audit/audit.jsonl`. |

### Things worth actually trying

These work in any shell — PowerShell, CMD or bash.

```bash
# 1. Prove evaluate.py can't cheat: hide the models, watch it refuse, put them back
python -c "import shutil; shutil.move('ml/models','ml/_models')"
python ml/evaluate.py                 # -> FileNotFoundError, does NOT retrain
python -c "import shutil; shutil.move('ml/_models','ml/models')"

# 2. Prove reproducibility — regenerate with the same seed and diff
python scripts/generate_dataset.py --n 400 --seed 42
git diff --stat data/                 # (once you've run `git init` + committed)

# 3. Score an order from the command line and read its reasons
curl -s -X POST http://localhost:8000/score -H 'Content-Type: application/json' -d '{
  "order":{"order_id":"MY_TEST_1","order_value":5400,"payment_method":"COD",
           "phone":"9812345670","pincode":"560038","device_id":"DEV_test",
           "address_text":"House 12, MG Road, Indiranagar, Bengaluru",
           "items":[{"sku":"FSH-KRT-101","category":"fashion","qty":3,"price":1800}]}}'

# 4. Move a threshold and see the rupee cost change — no retraining
curl -s "http://localhost:8000/metrics/simulate?return_threshold=0.30&ring_threshold=0.70"

# 5. Read the honest report in full
cat ml/metrics.md
```

### Changing the risk appetite

Thresholds live in `ml/policy.json`. Edit it and restart the backend, or change them from
the `/metrics` page slider, or via the API:

```bash
curl -s -X POST http://localhost:8000/policy -H 'Content-Type: application/json' \
     -d '{"return_hold_threshold":0.38,"ring_block_threshold":0.75}'
```

Every policy change is itself audit-logged. No retraining is involved — that's the whole
point of keeping the policy outside the model.

---

## Honest held-out results

Measured by `python ml/evaluate.py` on 80 orders the models have never seen. Regenerate
them yourself — the dashboard reads the same `ml/metrics.json` this script writes.

### Abuse-Ring Sentinel

| Metric | Value |
|---|---|
| Order-level precision | **0.889** |
| Order-level recall | **1.000** |
| Order-level F1 | **0.941** |
| Confusion | TP 8 · FP 1 · FN 0 · TN 71 |
| Rings caught | **1 / 1** planted held-out ring |
| Spurious clusters | **0** |

The single false positive is `ORD_GOOD_042` and it is **planted on purpose** — see
[The false positive we built in](#the-false-positive-we-built-in-on-purpose).

### Return-Risk Scorer

| Metric | Value |
|---|---|
| ROC-AUC | **0.639** (train 5-fold CV 0.708) |
| PR-AUC | **0.461** (base rate 0.212) |
| Brier | **0.157** |

| Threshold | Precision | Recall | F1 | TP | FP | FN | TN | FP cost |
|---|---|---|---|---|---|---|---|---|
| 0.40 | 0.545 | 0.353 | 0.429 | 6 | 5 | 11 | 58 | ₹4,487 |
| 0.65 | 0.000 | 0.000 | 0.000 | 0 | 0 | 17 | 63 | ₹0 |

**0.639 is not a typo and 0.65 flagging nothing is not a bug — both are reported on
purpose.** The dataset generator encodes genuinely stochastic behaviour: a
COD + fashion + high-value + long-distance order from a new customer returns 40% of the
time, not 100%. A large share of the label is irreducible noise, and a model claiming
0.95 here would have memorised rather than learned. Likewise, a correctly calibrated
model on a 21%-base-rate problem simply does not emit p = 0.65 — the honest maximum is
~0.58. Rather than delete the row, the shipped policy picks its operating point from the
75th/90th percentile of **calibrated out-of-fold training** probabilities (never the
held-out set): review ≥ 0.277, hold ≥ 0.436.

### False-positive cost — the number the track asks for

```
FP cost = FP × avg_order_value × gross_margin(20%) + verifications × ₹15
        = 11 × ₹3,364 × 0.20 + 0 × ₹15
        = ₹7,401
```

11 good orders out of 80 were frictioned by the shipped policy — a 28.7% friction rate.
`/metrics` also plots the **other** side of the ledger (margin plus ₹120 reverse
logistics on every return we missed) so the threshold slider shows a real tradeoff and
not a one-way "tighten it" incentive.

`ml/metrics.md` additionally reports that the *cost-minimising* threshold on this sample is
0.55, not the shipped 0.436 — and explains why shipping the cost-minimising point would be
overfitting to the held-out set.

### Limitations we publish rather than hide

`ml/evaluate.py` writes these into `ml/metrics.md` itself, and the dashboard renders them:

1. Return-Risk ROC-AUC is 0.64, not 0.95, because a large part of the label is
   irreducible by construction.
2. Only 80 held-out rows and 17 positives — every metric has a wide confidence interval;
   one order moves precision ~5 points.
3. The Sentinel needs ≥3 linked orders. A lone abuser with a fresh phone, device, VPA and
   address on every order is invisible to graph detection.
4. Historical features are computed inside the scoring batch. A 14-day window gives thin
   history; six months of real data would strengthen `customer_prior_returns` and
   `cod_ratio_per_phone` materially.
5. Address fuzzy matching is tuned to Indian abbreviations (H.No / Rd / Ngr). A new
   transliteration or a different script drops below the 85 threshold.
6. Chargeback outcomes are simulated. The evidence packet demonstrates the workflow, not
   a validated win rate.
7. No held-out order reached the hold band, so the OTP path contributes ₹0 verification
   cost above. The verifier is exercised on the full 400-order stream (12 orders held).
   Reported as zero rather than quietly omitted.

---

## Demo flow (what to click, in order)

1. **`/`** — held-out precision/recall, the ₹7,401 false-positive bill, the decision mix
   across 400 live orders, and the four detected rings.
2. **`/batch`** — pick *Held-out set (80 rows · never trained on)* → **Score batch**.
   Same code path as the API. Click any row for the full decision: feature vector, exact
   SHAP contributions, signals, and the override / verify / evidence actions.
3. **`/ring/RING_01`** — the graph. Hover a node to isolate its links; edge colour is the
   shared signal type. Note `ORD_GOOD_042` sitting inside the cluster.
4. **`/metrics`** — the honest page. Both threshold rows including the one that flags
   nothing, the cost-vs-threshold curve, the live policy slider, and every false positive
   and false negative listed by order id.
5. **`/verify`** — pick a held order → **Send OTP (mock)** → enter the displayed code →
   watch held → sent → entered → verified → released, with the Hinglish copy and the
   audit progression underneath. Enter a wrong code first to watch the stopping rule.
6. **`/audit`** — search `ORD_GOOD_042`. The block is there, the override is there, and
   the hash chain verifies.

Timed narration for a five-minute video: **[docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md)**.

---

## The false positive we built in on purpose

`ORD_GOOD_042` is Priya Nair. Her phone, device, VPA and IP are entirely her own. Nothing
about her behaviour is abusive. She lives **five doors from the abuse ring, in the same
building**:

```
Ring members : House 157 / Flat 157 / No. 157 / house 157, Park Street, Bandra, Jaipur
Priya        : House 162, Park Street, Bandra, Jaipur   <- her own flat, five doors down
```

`token_set_ratio` scores it 94/100 — five of six tokens match, only the house number
differs — so the connected-component search sweeps
her in, and the policy **blocks a ₹4,249 wedding order from a loyal customer**.

This costs the system real precision — 0.889, not 1.000 — and it is deliberate. Shared
buildings, shared family devices and shared office IPs are the number-one source of false
positives in production ring detection, and the story worth telling is not "the AI is
always right". It is *explainable risk controls with accountable human oversight*:

```
AUD_000xxx  score     ORD_GOOD_042  block  kavach_v1
AUD_000410  override  ORD_GOOD_042  allow  ops.riya
            "Verified by phone. Customer is a repeat buyer at flat 162 of the same
             building as the flagged cluster; she is a neighbour, not a member.
             Address matcher ignored the house number. Releasing for dispatch."
```

The original record is never edited. It keeps its `block`, gets stamped with who
overrode it, and the new decision is **appended**. That is what makes an audit trail
defensible rather than decorative.

---

## Architecture

```
Checkout / order.created
        │
        ▼
┌──────────────────────── KAVACH API (FastAPI) ────────────────────────┐
│  POST /score          POST /score/batch      POST /verify/request    │
│  POST /verify/confirm POST /evidence/{id}    POST /audit/override    │
│  GET  /metrics        GET  /metrics/simulate GET  /audit  /rings     │
└───────┬──────────────────────┬───────────────────────┬───────────────┘
        │                      │                       │
 ┌──────▼────────┐   ┌─────────▼────────┐   ┌──────────▼─────────────┐
 │ DETECTOR      │   │ VERIFIER         │   │ AUTO-RESPONDER         │
 │ ring graph    │   │ mock OTP         │   │ block / review / hold  │
 │ (NetworkX +   │   │ salted hash      │   │ evidence PDF + JSON    │
 │  RapidFuzz)   │   │ expiry + attempt │   │ money gate (TEST MODE) │
 │ return-risk   │   │ cap              │   │ Razorpay notes         │
 │ (XGBoost +    │   │ address fuzzy    │   │                        │
 │  calibration) │   │ check            │   │                        │
 └──────┬────────┘   └─────────┬────────┘   └──────────┬─────────────┘
        └──────────────────────┴───────────────────────┘
                               ▼
        ┌───────────────────────────────────────────────┐
        │ Policy (ml/policy.json) + Audit               │
        │ SQLite/PostgreSQL  +  audit/audit.jsonl chain │
        └───────────────────┬───────────────────────────┘
                            ▼
        Next.js 14 console — Recharts + React Flow
        /  /batch  /ring/[id]  /verify  /audit  /metrics
```

Full engineering rationale — why a graph rather than a bigger classifier, why the
hyperparameters deviate from the spec, why the policy lives outside the model, and how
leakage safety is enforced structurally: **[ARCHITECTURE.md](ARCHITECTURE.md)**.

---

## Project layout

```
kavach/
├── README.md  ARCHITECTURE.md  DEFENSE_ONLY.md  .env.example
├── data/                 orders.csv (320) · orders_heldout.csv (80) · rings.json · README.md
├── scripts/              generate_dataset.py · seed_db.py
├── ml/                   features.py · model.py · train.py · evaluate.py
│                         metrics.json · metrics.md · charts/ · models/ · policy.json
├── backend/              app.py · risk_engine.py · graph.py · policy.py · audit.py
│                         verifier.py · evidence.py · razorpay_client.py · db.py · models.py
├── frontend/             Next.js 14 App Router + Tailwind + Recharts + React Flow
├── mcp/                  tool.py — agent-readable kavach.score_order
├── tests/                test_kavach.py — 19 invariant tests
├── audit/                audit.jsonl (append-only, hash-chained)
├── evidence/             generated chargeback packets
├── docs/                 VIDEO_SCRIPT.md · SPEC.md
└── kavach.db             SQLite file — gitignored, rebuilt by scripts/seed_db.py
```

Generated artifacts in `data/`, `ml/metrics.*`, `ml/charts/`, `audit/` and `evidence/` are
**committed on purpose** so a reviewer can read the dataset, the honest metrics and a
sample audit chain without running anything.

---

## Configuration

**You can skip this section entirely to run the demo.** Every variable is optional and has
a working default. Create a `.env` only if you want to change something:

```bash
cp .env.example .env      # Windows CMD: copy .env.example .env
```

| Variable | Default | What it does |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./kavach.db` | Where data lives. Set `postgresql+psycopg://…` for PostgreSQL — identical schema, no code change. |
| `RAZORPAY_ENABLED` | `false` | `true` switches the money gate to the real Razorpay Orders API in **test mode**. |
| `RAZORPAY_KEY_ID` | — | Must start `rzp_test_`. Anything else is **refused at construction**. |
| `RAZORPAY_KEY_SECRET` | — | Never commit. `.env` is gitignored. |
| `KAVACH_API_KEY` | unset | If set, write endpoints require an `X-API-Key` header. Unset = open, so the demo needs no config. |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma separated. |
| `AUDIT_FILE` | `audit/audit.jsonl` | Where the append-only chain is written. |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Frontend only — goes in `frontend/.env.local`. |
| `NEXT_PUBLIC_KAVACH_API_KEY` | unset | Frontend only. Set this to match `KAVACH_API_KEY` if you enable the guard. |

### Razorpay Test Mode (optional bonus)

The money gate is a two-backend adapter behind one interface
(`backend/razorpay_client.py`):

* **Default (`RAZORPAY_ENABLED=false`)** — an internal mock adapter with identical call
  shape and identical audit semantics. No network, no keys, full functionality.
* **Opt-in (`RAZORPAY_ENABLED=true`)** — `razorpay.orders.create()` against the real
  **test** API. Requires `pip install razorpay` and `rzp_test_*` credentials from
  [dashboard.razorpay.com](https://dashboard.razorpay.com) → Test Mode → API Keys.

Hard rails, in code:

* a key not starting `rzp_test_` raises `MoneyActionRefused` **at construction**. There is
  no flag or code path in this repo that will talk to a live key;
* only order creation is implemented — no capture, no refund, no payout, no transfer;
* on `allow`, the order is created and the KAVACH decision, risk score, ring id and
  audit id are written into `notes`. The money record itself carries why it was allowed;
* on anything other than `allow`, the provider is **never called**, and the refusal is
  audit-logged with its reason;
* if the SDK or credentials are missing it degrades to the mock and *says so* in
  `/health` under `fallback_reason` — it never pretends to have gated money it didn't.

---

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Console shows **"API offline"** | Backend isn't running | Start `uvicorn backend.app:app --port 8000` in a second terminal |
| **"Could not reach the KAVACH API"** card | Same, or wrong port | Check `http://localhost:8000/health` responds |
| Console loads but **everything is empty** | DB not seeded | `python scripts/seed_db.py` |
| `/metrics` says **503 metrics.json missing** | Evaluation not run | `python ml/evaluate.py` |
| `FileNotFoundError: return_risk.pkl missing` | Models not trained | `python ml/train.py`. This error is deliberate — evaluate refuses to silently retrain. |
| `ModuleNotFoundError: xgboost` | venv not activated | `venv\Scripts\activate`, then `pip install -r backend/requirements.txt` |
| `Error loading ASGI app. Could not import module "backend"` | You're inside `backend/` | Either `cd ..` and use `uvicorn backend.app:app`, or stay put and use `uvicorn app:app`. The module path follows your folder. Every *script* (`ml/`, `scripts/`, `tests/`) self-locates the project root and runs correctly from anywhere. |
| Port 8000 or 3000 already in use | Another process | `uvicorn backend.app:app --port 8001`, then set `NEXT_PUBLIC_API_URL=http://localhost:8001` in `frontend/.env.local` |
| **`kavach.db`: "Device or resource busy" / "being used by another process"** | The backend is running and holding the file open — common on Windows | Stop uvicorn (Ctrl+C) first, then delete or replace the file |
| `kavach.db` deleted or corrupted | — | Stop the backend, then `python scripts/seed_db.py` — rebuilds in ~20 s |
| Want a totally clean slate | — | Stop the backend, delete `kavach.db` and `audit/audit.jsonl`, then re-run steps 2–5 |
| Numbers differ from this README | Dataset regenerated with a different seed | `python scripts/generate_dataset.py --n 400 --seed 42`, then steps 3–5 |
| `npm run dev` fails on install | Node too old | Node 18+ required — `node --version` |

---

## Agent-readable tool (Track 1 idea, used defensively)

```bash
python mcp/tool.py --schema     # JSON schema
python mcp/tool.py --demo       # score a sample order in-process
python mcp/tool.py              # stdio MCP server
```

```bash
curl -s -X POST http://localhost:8000/score -H 'Content-Type: application/json' -d '{
  "order": {"order_id":"AGENT_001","order_value":4599,"payment_method":"COD",
            "phone":"9812345670","pincode":"560038","device_id":"DEV_demo",
            "address_text":"House 12, MG Road, Indiranagar, Bengaluru",
            "items":[{"sku":"FSH-KRT-101","category":"fashion","qty":3,"price":1533}]}}'
```

An AI shopping agent calls `kavach.score_order` before completing checkout and is bound by
the result: only `allow` may proceed. The tool can refuse a purchase; it can never
initiate one, and it will not tell a caller what would make an order pass.

---

## Reproducing every number in this README

```bash
python scripts/generate_dataset.py --n 400 --seed 42
python ml/train.py
python ml/evaluate.py
cat ml/metrics.md
```

`ml/evaluate.py` loads pre-trained artifacts and never calls `.fit()`. If the models are
missing it fails loudly rather than silently refitting on the held-out set. Both
`train.py` and `evaluate.py` assert zero `order_id` overlap between the partitions before
doing anything else.

### Tests

```bash
python tests/test_kavach.py     # 19 invariants, no framework needed
# pytest tests/                 # also works
```

They cover the claims you would be right to distrust:

| Test | What it proves |
|---|---|
| `test_evaluate_never_fits` | AST-walks `ml/evaluate.py` — zero `fit()` call nodes exist |
| `test_features_are_past_only` | Appending a *future* order does not change any earlier order's features |
| `test_partitions_are_disjoint` | 320 / 80, zero overlap |
| `test_abuse_flag_excluded_from_model_features` | The near-oracle feature is in the audit record and out of the model |
| `test_ring_detected_from_shared_signals` | Shared identifiers form a ring |
| `test_unrelated_orders_form_no_ring`, `test_pincode_alone_does_not_link` | No fabricated clusters |
| `test_same_street_different_house_number_DOES_link` | **Pins the known FP mode.** If someone tightens the matcher, this fails and says the reported precision and the override story are stale |
| `test_policy_ladder_and_reasons` | Every decision has an action and a non-empty reason |
| `test_ring_evidence_outranks_return_probability` | Fusion precedence |
| `test_fp_cost_arithmetic` | The rupee formula, checked by hand |
| `test_otp_attempt_cap_locks_and_escalates` | The cap locks; a locked order cannot be released **or re-issue itself a code** |
| `test_otp_happy_path_releases_the_hold` | Correct code releases, with Hinglish copy and an audit id |
| `test_otp_is_never_stored_in_plaintext` | Salted SHA-256 only |
| `test_live_key_is_refused` | `rzp_live_*` raises before the SDK is even imported |
| `test_audit_chain_intact`, `test_every_scored_record_is_explainable` | Hash chain verifies; every scored record has reasons, features, policy/model version and an input hash |
| `test_human_override_is_appended_not_edited` | The superseded record is retained unmodified |

---

## Defense-only

KAVACH is strictly defense-only. It detects and verifies abuse; it never enables it. No
card testing, no identity synthesis, no bypass tooling was built. All money actions are
bounded, gated, and audit-logged in Razorpay Test Mode.

The full statement — including what was deliberately *not* built and why — is in
**[DEFENSE_ONLY.md](DEFENSE_ONLY.md)**.

---

## Data & privacy

Every name, phone number, email, address, device fingerprint, IP and VPA in this repo is
synthetic, generated by `scripts/generate_dataset.py` from seed 42. No real customer data
was used at any point. Phone numbers are additionally masked in every API response and in
the UI. How the data is generated, and every pattern planted in it, is documented in
**[data/README.md](data/README.md)**.

---

## Video

Five-minute walkthrough script, timed section by section:
**[docs/VIDEO_SCRIPT.md](docs/VIDEO_SCRIPT.md)**.
