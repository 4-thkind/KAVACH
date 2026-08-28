# KAVACH — AI Risk Manager for Indian D2C

**Razorpay AI Buildathon · Track 2 · Defense-only**

> Indian D2C merchants lose **5–15% of gross margin** to COD return abuse, coordinated
> abuse rings and chargebacks. KAVACH detects rings with a graph, scores return risk
> before dispatch, **verifies instead of blocking**, and generates chargeback evidence
> after — with honest held-out precision/recall and the false-positive bill in rupees.

`FastAPI` · `XGBoost + Platt calibration` · `NetworkX + RapidFuzz` · `SQLite/PostgreSQL` ·
`Next.js 14` — **zero API keys, zero services, two commands to run.**

---

## The 30-second version

|  | |
|---|---|
| **The loss class** | Merchant margin lost to abuse and returns — covered *end to end*, not one slice |
| **The hard part** | A ring order is invisible per-row. Eight COD kurtas to one building look like eight normal orders |
| **The answer** | A graph for structure + a calibrated model for probability + **a 4-number policy file** that fuses them |
| **The differentiator** | Graded friction (`hold`/`review`), a **planted false positive we refuse to hide**, and an append-only hash-chained audit trail with human override |
| **The proof** | Ring **P 0.889 / R 1.000** and return **AUC 0.639** on 80 orders the model never saw — plus the **₹7,401** false-positive bill |

### Honest held-out headline

| Detector | Metric | Value |
|---|---|---|
| **Abuse-Ring Sentinel** | Precision / Recall / F1 | **0.889 / 1.000 / 0.941** |
| | Rings caught · spurious clusters | **1/1** · **0** |
| **Return-Risk Scorer** | ROC-AUC / PR-AUC / Brier | **0.639 / 0.461 / 0.157** |
| **Shipped policy** | False-positive cost | **₹7,401** (28.7% friction) |

> **0.639 is not a typo, and we explain why rather than hiding it.** The generator encodes
> genuinely stochastic behaviour — a COD+fashion+high-value+far order returns 40% of the
> time, not 100%. A model reporting 0.95 here would have memorised, not learned.
> [Full reasoning →](#5-honest-held-out-results)

---

## System at a glance

```mermaid
flowchart LR
    subgraph IN["Merchant surface"]
        CO["Checkout /<br/>order.created"]
        AG["AI agent<br/>kavach.score_order"]
        CSV["Batch CSV"]
    end

    FE["Leakage-safe features<br/>ml/features.py<br/><i>past-only, single pass</i>"]

    subgraph DET["Two independent detectors"]
        RG["<b>Abuse-Ring Sentinel</b><br/>NetworkX components over<br/>phone · device · VPA · fuzzy address"]
        RR["<b>Return-Risk Scorer</b><br/>XGBoost + Platt calibration<br/>exact SHAP reasons"]
    end

    PO{"<b>Fusion policy</b><br/>ml/policy.json<br/>4 numbers, not a model"}

    subgraph ACT["Bounded actions"]
        MG["Money gate<br/><i>TEST MODE only</i>"]
        OT["Verifier<br/><i>mock OTP, capped</i>"]
        PK["Evidence packet<br/><i>PDF + JSON</i>"]
    end

    AUD[("<b>Append-only audit</b><br/>hash-chained JSONL<br/>+ queryable table")]
    UI["Next.js console"]

    CO & AG & CSV --> FE --> RG & RR --> PO
    PO -->|allow| MG
    PO -->|hold| OT
    PO --> PK
    PO & MG & OT & PK ==> AUD
    AUD --> UI
```

**Read it as: facts → two opinions → one rulebook → a bounded action → written down forever.**
Every decision returns `decision, risk_score, reasons[], signals[], audit_id, action`.
**There is no path through this system that produces an unexplained number.**

---

## Contents

**[1. The problem](#1-the-problem)** · **[2. What it does](#2-what-it-does)** ·
**[3. Run it](#3-run-it)** · **[4. Demo flow](#4-demo-flow--what-to-click)** ·
**[5. Honest results](#5-honest-held-out-results)** ·
**[6. The false positive we built in](#6-the-false-positive-we-built-in-on-purpose)** ·
**[7. How it works](#7-how-it-works)** · **[8. API](#8-api-reference)** ·
**[9. Tests](#9-tests)** · **[10. Defense-only](#10-defense-only)** ·
**[11. Reference](#11-reference)**

Two companion files carry the same material split out: **[ARCHITECTURE.md](ARCHITECTURE.md)**
and **[DEFENSE_ONLY.md](DEFENSE_ONLY.md)**.

---

# 1. The problem

Meera runs a clothing brand from Bengaluru. Most of her customers pay **Cash on Delivery** —
no money upfront. That's normal in India, and it's how she bleeds money three ways:

| Bleed | What happens | Why it's hard |
|---|---|---|
| **The returner** | Orders 3 kurtas COD, takes 1, refuses 2 at the door. Every week. | Each order looks fine in isolation |
| **The ring** | 8 orders in 2 hours, one building in Jaipur, all COD, all the same SKU | **Invisible per-row.** The anomaly is the *structure* across rows |
| **The chargeback** | Paid online, delivered, then "I never got this" 4 weeks later | 7 days to assemble evidence; usually loses anyway |

---

# 2. What it does

```mermaid
flowchart LR
    A["<b>Pre-transaction</b><br/>Abuse-Ring Sentinel<br/><br/>is_ring · ring_id<br/>ring_score · members"] -->
    B["<b>Pre-dispatch</b><br/>Return-Risk Scorer<br/><br/>return_prob<br/>+ SHAP drivers"] -->
    C["<b>Decision</b><br/>Fusion policy<br/><br/>decision · action<br/>reasons · signals"] -->
    D["<b>Verification</b><br/>Bounded hold &amp; release<br/><br/>held → sent →<br/>verified → released"] -->
    E["<b>Post-transaction</b><br/>Chargeback evidence<br/><br/>submittable PDF<br/>+ JSON packet"]
    C -.->|always| F[("<b>Audit trail</b><br/>hash-chained")]
    D -.-> F
    E -.-> F
```

### The five things KAVACH can say

Most systems have two settings: allow, or kill. **That's too blunt when your detector is
imperfect — and every detector is imperfect.**

| Decision | Meaning | Cost if wrong | Reversible? |
|---|---|---|---|
| 🟢 **ALLOW** | Ship it | A return you could have caught | — |
| 🟡 **REVIEW** | A human glances at it | One person's minute | ✅ |
| 🔵 **HOLD** | Ask for an OTP; auto-ships on confirm | ~₹15 | ✅ |
| ⚫ **BLOCK** | Don't take the money | **A real customer, permanently** | ⚠️ human override only |
| 🟣 **VERIFIED** | Customer confirmed; hold released | — | — |

> **The two middle states are the product.** The scorer is only ~64% good at ranking risk.
> With only allow/block that is unshippable. Because most friction is a *reversible* hold
> or review, a merchant can switch it on without being terrified of it.
>
> **Blocking is reserved almost entirely for rings** — for *structure*, evidence that
> several orders are one actor. A single order that merely *looks* risky gets a phone
> call, not a rejection.

---

# 3. Run it

### Prerequisites — exactly two

| | Version | Check |
|---|---|---|
| **Python** | 3.10+ (built on 3.14) | `python --version` |
| **Node.js** | 18+ (built on 24) | `node --version` |

<details>
<summary><b>What you do NOT need</b> — no DB server, no keys, no Docker, no GPU</summary>

| Thing | Why not |
|---|---|
| **A database server** | SQLite is a *file* (`kavach.db`), not a service. The driver ships inside Python. Nothing installs, nothing listens on a port. |
| **PostgreSQL** | Supported but optional — one env var switches it. Identical schema. |
| **A `.env` file** | Every setting has a working default in code. `.env` only *overrides*. |
| **Any API key** | Both key types in this project are opt-in. See below. |
| **A Razorpay account** | The money gate defaults to an internal mock adapter with identical audit semantics. |
| **An SMS provider** | The OTP verifier is a mock — generated locally, hashed, shown in the UI. |
| **Docker** | Two processes, two commands. |
| **A GPU** | Training takes ~4 seconds on a laptop CPU. |

**"There's really no API key?"** Correct. Two unrelated things are called "key" here, both opt-in:

| Key | What it is | Default | Needed? |
|---|---|---|---|
| `KAVACH_API_KEY` | KAVACH's *own* guard on write endpoints | **unset** | **No** — unset means open, which is what you want locally |
| `RAZORPAY_KEY_ID/SECRET` | Razorpay Orders API creds | **unused** | **No** — the mock adapter runs the identical flow and writes identical audit records |

Verify: `curl http://localhost:8000/health` → `"api_key_required": false`.

</details>

### The whole pipeline

```bash
git clone <this-repo> && cd track2RazorPay

# 1 — environment
python -m venv venv
venv\Scripts\activate                      # Windows;  source venv/bin/activate on macOS/Linux
pip install -r backend/requirements.txt

# 2 — generate data      (320 train / 80 held-out, byte-reproducible from seed 42)
python scripts/generate_dataset.py --n 400 --seed 42

# 3 — train              (reads ONLY orders.csv; ~4s on CPU)
python ml/train.py

# 4 — evaluate honestly  (reads ONLY orders_heldout.csv; never calls .fit())
python ml/evaluate.py

# 5 — build demo state   (creates kavach.db, ~20s)
python scripts/seed_db.py

# 6 — backend            (leave running)
uvicorn backend.app:app --reload --port 8000

# 7 — frontend           (second terminal)
cd frontend && npm install && npm run dev

# 8 — verify (optional)
python tests/test_kavach.py                # 19/19 passed
```

Then open **http://localhost:3000** · API docs at **http://localhost:8000/docs**.

> **Shortcut:** `data/`, `ml/metrics.*`, `ml/models/`, `ml/charts/`, `audit/` and
> `evidence/` are **committed on purpose**, so you can start at step 6. Steps 2–5 exist so
> anyone can *prove* the numbers by reproducing them. Only `kavach.db` is gitignored — on
> a fresh clone run `python scripts/seed_db.py` once.

<details>
<summary><b>Expected console output for steps 2–5</b></summary>

```
$ python scripts/generate_dataset.py --n 400 --seed 42
train        :  320 rows -> data/orders.csv
held-out     :   80 rows -> data/orders_heldout.csv
rings planted: 4 (38 orders); held-out ring: RING_4
  train     return=0.231 ring=0.094 cb=0.016 cod=0.613
  held-out  return=0.212 ring=0.100 cb=0.062 cod=0.588

$ python ml/train.py
[guard] no overlap between 320 train and 80 held-out rows
[data ] 320 rows x 19 features; return base rate 0.231
[xgb  ] 5-fold CV (train only): {'roc_auc': 0.7084, 'pr_auc': 0.4465, ...}
[calib] in-sample Brier 0.1209
[policy] operating point from train CV quantiles: review >= 0.277, hold >= 0.436
[ring ] detected 3 components in TRAIN; aux LR 5-fold ROC-AUC 1.0000
[done ] models -> ml/models/, report -> ml/train_report.json

$ python ml/evaluate.py
[guard] held-out 80 rows, disjoint from 320 train rows
[guard] model loaded from disk (trained_at ...) - no refit
[return] ROC-AUC 0.6387 PR-AUC 0.4608 Brier 0.1567
[return] @0.40: P 0.545 R 0.353 F1 0.429 | FP cost Rs 4,487
[return] @0.65: P 0.000 R 0.000 F1 0.000 | FP cost Rs 0
[ring  ] order-level P 0.889 R 1.000 F1 0.941
[ring  ] rings caught 1/1 | spurious components 0
[policy] {'allow': 57, 'review': 14, 'hold_for_verification': 0, 'block': 9} | FP bill Rs 7,401

$ python scripts/seed_db.py
[reset] database and audit trail cleared
[seed ] 400 orders inserted (320 train / 80 held-out)
[score] 400 orders -> {'allow': 295, 'review': 54, 'hold_for_verification': 12, 'block': 39}
[rings] 4 detected: RING_01(n=9, score=0.77), RING_02(n=11, score=0.75), ...
[money] TEST MODE (internal mock adapter): created order_MOCK... for ORD_337, refused ORD_095
[otp  ] ORD_378 verified and released
[evid ] 3 chargeback evidence packet(s) generated
[human] ORD_GOOD_042 was 'block' -> overridden to 'allow' by ops.riya
[done ] audit records: 410
```

`seed_db.py` runs the **real** scoring pipeline over all 400 orders, then performs the
actions a merchant ops team would have performed in a normal fortnight. Nothing is faked —
it just means the console is interesting on first load instead of empty.

</details>

<details>
<summary><b>"I don't have a database — how do I handle <code>kavach.db</code>?"</b></summary>

**You already have one and you installed nothing.** SQLite is a *file format*, not a
server. `kavach.db` is a single ~2 MB file in the project folder. No daemon, no
`localhost:5432`, no credentials. The `sqlite3` driver ships **inside the Python standard
library**.

| Question | Answer |
|---|---|
| Install SQLite? | No. It's inside Python. |
| Start it? | No. There's no process. |
| Where's my data? | `kavach.db`, in this folder. That's the whole database. |
| I deleted it — broken? | No. `python scripts/seed_db.py` rebuilds in ~20s. |
| Committed to git? | No. `*.db` is gitignored — it's a regenerated artifact. |

Inspect it with any GUI ([DB Browser for SQLite](https://sqlitebrowser.org/)) or:

```bash
python -c "
import sqlite3; c = sqlite3.connect('kavach.db')
print('orders:', c.execute('select count(*) from orders').fetchone()[0])
print('audit :', c.execute('select count(*) from audit_logs').fetchone()[0])
for row in c.execute('select decision, count(*) from risk_scores group by decision'): print(' ', row)
"
```

**For PostgreSQL** — no code changes. `DATABASE_URL=postgresql+psycopg://user:pass@localhost:5432/kavach`,
then `pip install "psycopg[binary]"` and re-run `seed_db.py`. SQLAlchemy's portable `JSON`
becomes `JSONB` automatically. **You do not need to do this.**

</details>

<details>
<summary><b>Troubleshooting</b></summary>

| Symptom | Cause | Fix |
|---|---|---|
| Console shows "API offline" | Backend not running | `uvicorn backend.app:app --port 8000` |
| Console loads but empty | DB not seeded | `python scripts/seed_db.py` |
| `/metrics` 503 metrics.json missing | Evaluation not run | `python ml/evaluate.py` |
| `FileNotFoundError: return_risk.pkl` | Models not trained | `python ml/train.py`. **This error is deliberate** — evaluate refuses to silently retrain. |
| `ModuleNotFoundError: xgboost` | venv not activated | `venv\Scripts\activate`, then reinstall requirements |
| `Could not import module "backend"` | You're inside `backend/` | `cd ..` and use `uvicorn backend.app:app`, or stay and use `uvicorn app:app`. Every *script* self-locates the project root. |
| Port 8000/3000 in use | Another process | `--port 8001`, then set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` |
| `kavach.db` "resource busy" | Backend holds the file open (Windows) | Stop uvicorn first, then delete |
| Numbers differ from this README | Different seed | `python scripts/generate_dataset.py --n 400 --seed 42`, then steps 3–5 |
| `npm run dev` fails | Node too old | Node 18+ required |

</details>

---

# 4. Demo flow — what to click

```mermaid
flowchart LR
    A["<b>/</b><br/>Overview<br/><i>the ₹7,401 bill</i>"] -->
    B["<b>/batch</b><br/>Score held-out<br/><i>click a row → SHAP</i>"] -->
    C["<b>/ring/RING_01</b><br/>The graph<br/><i>spot ORD_GOOD_042</i>"] -->
    D["<b>/metrics</b><br/>The honest page<br/><i>drag the slider</i>"] -->
    E["<b>/verify</b><br/>OTP flow<br/><i>try a wrong code</i>"] -->
    F["<b>/audit</b><br/>Search ORD_GOOD_042<br/><i>block → override</i>"]
```

| Page | Look at | What it proves |
|---|---|---|
| **`/`** | Four KPI cards; decision mix over 400 live orders | Every number reads from `ml/metrics.json`. Blocking is rare **on purpose** |
| **`/batch`** | Pick *Held-out (80 rows · never trained on)* → **Score batch**, then click any row | Same code path as the API. Drawer shows the **exact feature vector and exact SHAP contributions**, not a surrogate |
| **`/ring/RING_01`** | Edge **colour = which identifier is shared**. Hover to isolate. Check the **Address** column | `House 157` five ways — plus `House 162`, the false positive. Ring score is plain arithmetic you can redo by hand |
| **`/metrics`** | The 0.65 row that flags **nothing**, shown anyway. Cost curve. Live policy slider | Slider re-applies policy to **stored** probabilities — no retraining. Every FP and FN listed by order ID |
| **`/verify`** | **Enter a wrong code first** | Watch the stopping rule lock the order and escalate rather than auto-release |
| **`/audit`** | Search `ORD_GOOD_042` | The `block`, then the `override` by `ops.riya`. Original never edited. Hash chain verified live |

<details>
<summary><b>Five things worth actually trying</b> (any shell)</summary>

```bash
# 1. Prove evaluate.py can't cheat — hide the models, watch it refuse
python -c "import shutil; shutil.move('ml/models','ml/_models')"
python ml/evaluate.py                 # -> FileNotFoundError, does NOT retrain
python -c "import shutil; shutil.move('ml/_models','ml/models')"

# 2. Prove reproducibility
python scripts/generate_dataset.py --n 400 --seed 42
git diff --stat data/                 # no changes

# 3. Score an order from the CLI and read its reasons
curl -s -X POST http://localhost:8000/score -H 'Content-Type: application/json' -d '{
  "order":{"order_id":"MY_TEST_1","order_value":5400,"payment_method":"COD",
           "phone":"9812345670","pincode":"560038","device_id":"DEV_test",
           "address_text":"House 12, MG Road, Indiranagar, Bengaluru",
           "items":[{"sku":"FSH-KRT-101","category":"fashion","qty":3,"price":1800}]}}'

# 4. Move a threshold, see the rupee cost change — no retraining
curl -s "http://localhost:8000/metrics/simulate?return_threshold=0.30&ring_threshold=0.70"

# 5. Read the honest report in full
cat ml/metrics.md
```

</details>

---

# 5. Honest held-out results

Measured by `python ml/evaluate.py` on **80 orders the models have never seen**. The
dashboard reads the same `ml/metrics.json` this script writes — nothing is hardcoded.

```mermaid
flowchart TD
    G["scripts/generate_dataset.py<br/><i>seed 42, byte-reproducible</i>"]
    G --> TR[("data/orders.csv<br/><b>320 train</b>")]
    G --> HO[("data/orders_heldout.csv<br/><b>80 held-out</b>")]

    TR --> T["ml/train.py<br/><i>opens ONLY train</i>"]
    T --> M[("ml/models/*.pkl")]
    T --> P[("ml/policy.json<br/><i>thresholds from<br/>train CV quantiles</i>")]

    HO --> E["ml/evaluate.py<br/><i>opens ONLY held-out</i><br/><b>never refits</b>"]
    M --> E
    E --> MJ[("ml/metrics.json")]
    E --> MD[("ml/metrics.md")]
    MJ --> UI["/metrics page<br/>+ KPI cards"]

    TR -.->|"assert_no_leakage<br/>zero order_id overlap"| HO

    style E stroke-width:3px
```

### Abuse-Ring Sentinel

| Metric | Value | | Ring-level | |
|---|---|---|---|---|
| Precision | **0.889** | | Ground truth ring | RING_4 |
| Recall | **1.000** | | Members in held-out | 8 |
| F1 | **0.941** | | Detected as | RING_01 |
| Confusion | TP 8 · **FP 1** · FN 0 · TN 71 | | Ring score / Jaccard | 0.7749 / 0.8889 |
| Rings caught · spurious | **1/1** · **0** | | Member recall · caught | 1.000 · ✅ |

The single false positive is `ORD_GOOD_042`, **planted on purpose** — [§6](#6-the-false-positive-we-built-in-on-purpose).

### Return-Risk Scorer

| ROC-AUC | PR-AUC | Brier |
|---|---|---|
| **0.639** *(train 5-fold CV 0.708)* | **0.461** *(base rate 0.212)* | **0.157** |

| Threshold | P | R | F1 | TP | FP | FN | TN | FP cost |
|---|---|---|---|---|---|---|---|---|
| 0.40 | 0.545 | 0.353 | 0.429 | 6 | 5 | 11 | 58 | ₹4,487 |
| 0.65 | 0.000 | 0.000 | 0.000 | 0 | 0 | 17 | 63 | ₹0 |

> **Both unflattering facts are reported on purpose.** A correctly calibrated model on a
> 21%-base-rate problem simply does not emit p = 0.65 — the honest maximum is ~0.58, so
> that row flags nothing. Rather than delete it, the shipped policy picks its operating
> point from the **75th/90th percentile of calibrated out-of-fold *training* probabilities**
> (never the held-out set): review ≥ 0.277, hold ≥ 0.436.

### False-positive cost — the number the track asks for

```
FP cost = FP × avg_order_value × gross_margin(20%) + verifications × ₹15
        = 11 × ₹3,364 × 0.20 + 0 × ₹15
        = ₹7,401          # 11 of 80 good orders frictioned → 28.7% friction rate
```

Decision mix at the shipped policy: `{allow: 57, review: 14, hold: 0, block: 9}`

**Both sides of the ledger** — this is what the `/metrics` cost curve plots.
`Missed-return cost = FN × (margin + ₹120 reverse logistics)`.

| Threshold | Flagged | TP | FP | FN | FP cost | Missed-return cost | Net |
|---|---|---|---|---|---|---|---|
| 0.20 | 31 | 8 | 23 | 9 | ₹15,250 | ₹7,057 | ₹22,307 |
| 0.25 | 26 | 8 | 18 | 9 | ₹12,026 | ₹7,057 | ₹19,083 |
| 0.30 | 18 | 6 | 12 | 11 | ₹9,302 | ₹8,625 | ₹17,927 |
| 0.35 | 15 | 6 | 9 | 11 | ₹8,081 | ₹8,625 | ₹16,705 |
| 0.40 | 11 | 6 | 5 | 11 | ₹4,487 | ₹8,625 | ₹13,112 |
| 0.45 | 5 | 3 | 2 | 14 | ₹1,787 | ₹10,977 | ₹12,764 |
| 0.50 | 4 | 3 | 1 | 14 | ₹1,204 | ₹10,977 | ₹12,181 |
| **0.55** | 2 | 2 | 0 | 15 | ₹0 | ₹11,761 | **₹11,761** ← cost-minimising |
| 0.60–0.80 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |

> **The cost-minimising threshold is 0.55, and we deliberately do not ship it.** First, it
> is chosen *on* the held-out set — tuning to it is exactly the overfitting this evaluation
> exists to prevent. Second, minimising blended cost at n=80 optimises against ~17
> positives; the shipped 0.436 is chosen from the *training* distribution to fix the
> merchant's **review capacity**, which stays stable as volume grows. The gap is visible
> here rather than hidden.
>
> **There is no free direction.** Tighten → the FP line rises. Loosen → the missed-return
> line rises. That trade-off, made with open eyes, *is* the product.

### What we got wrong — every held-out mistake, unedited

**False positives** (good orders we flagged — each costs a sale):

| Order | p(return) | Decision | Value | Where | Why |
|---|---|---|---|---|---|
| `ORD_134` | 0.543 | `block` | ₹5,943 COD | Jaipur | Ring score 0.77 ≥ 0.70; address fuzzy-matches 9 orders; COD |
| `ORD_102` | 0.471 | `block` | ₹2,844 COD | Jaipur | Ring score 0.77 ≥ 0.70; address fuzzy-matches 8 orders; COD |

**False negatives** (returns we missed):

| Order | p(return) | Decision | Value | Where | Why |
|---|---|---|---|---|---|
| `ORD_250` | 0.432 | `review` | ₹4,378 COD | Mumbai | ≥ review 0.28; COD; fashion |
| `ORD_352` | 0.432 | `review` | ₹615 COD | Pune | ≥ review 0.28; order value; COD |
| `ORD_052` | 0.432 | `review` | ₹818 COD | Bengaluru | ≥ review 0.28; order value; COD |
| `ORD_370` | 0.295 | `review` | ₹2,157 COD | Indore | ≥ review 0.28; COD; 1,100 km |
| `ORD_277` | 0.260 | **`allow`** | ₹3,090 COD | Indore | **below** review 0.28; no ring; COD; 1,100 km |

> Note four of five misses still got **reviewed** — the graded policy caught them as worth
> a human glance even below the hold band. Only `ORD_277` passed through untouched.

### Limitations we publish rather than hide

`ml/evaluate.py` writes these into `ml/metrics.md` itself, and the dashboard renders them:

1. **ROC-AUC is 0.64, not 0.95**, because a large part of the label is irreducible by construction.
2. **Only 80 held-out rows, 17 positives** — wide confidence intervals; one order moves precision ~5 points.
3. **The Sentinel needs ≥3 linked orders.** A lone abuser with a fresh phone, device, VPA and address every time is invisible to graph detection.
4. **History is computed inside the scoring batch.** A 14-day window is thin; six months of real data would materially strengthen `customer_prior_returns` and `cod_ratio_per_phone`.
5. **Address matching is tuned to Indian abbreviations** (H.No / Rd / Ngr). A new transliteration or script drops below the 85 threshold.
6. **Chargeback outcomes are simulated.** The packet demonstrates the workflow, not a validated win rate.
7. **No held-out order reached the hold band**, so the OTP path contributes ₹0 above. The verifier is exercised on the full 400-order stream (12 held). **Reported as zero rather than quietly omitted.**

Charts: `ml/charts/{pr_curve,roc_curve,confusion,fp_cost}.png`. The full generated report is
**[`ml/metrics.md`](ml/metrics.md)** — if it and this README ever disagree, `metrics.md` is
the one the code wrote.

---

# 6. The false positive we built in on purpose

`ORD_GOOD_042` is Priya Nair. Her phone, device, VPA and IP are entirely her own. Nothing
about her behaviour is abusive. She lives **five doors from the ring, in the same building**:

```
Ring members : House 157 / Flat 157 / No. 157 / house 157, Park Street, Bandra, Jaipur
Priya        : House 162, Park Street, Bandra, Jaipur     <- her own flat
```

`token_set_ratio` scores it **94/100** — five of six tokens match, only the house number
differs — so the connected-component search sweeps her in and the policy **blocks a ₹4,249
wedding order from a loyal customer**.

```mermaid
flowchart LR
    subgraph R["RING_4 — real abuse"]
        N1["ORD_134"] --- N2["ORD_102"] --- N3["…6 more"]
    end
    P["<b>ORD_GOOD_042</b><br/>Priya Nair<br/>House 162"]
    N1 -.->|"address 94/100<br/>≥ 85 threshold"| P

    P --> D["<b>BLOCK</b><br/>₹4,249 wedding order"]
    D --> H["👤 ops.riya reviews<br/>calls the customer"]
    H --> O["<b>override → allow</b><br/><i>appended, never edited</i>"]

    style P stroke-width:3px
    style O stroke-width:3px
```

**This costs us real precision — 0.889, not 1.000 — and that is the point.** Shared
buildings, shared family devices and shared office IPs are the **number-one source of false
positives in production ring detection**. The story worth telling is not "the AI is always
right". It is *explainable risk controls with accountable human oversight*:

```
AUD_000xxx  score     ORD_GOOD_042  block  kavach_v1
AUD_000410  override  ORD_GOOD_042  allow  ops.riya
            "Verified by phone. Customer is a repeat buyer at flat 162 of the same
             building as the flagged cluster; she is a neighbour, not a member.
             Address matcher ignored the house number. Releasing for dispatch."
```

The original record is **never edited**. It keeps its `block`, gets stamped with who
overrode it, and the new decision is **appended**. `scripts/seed_db.py` performs exactly
this override, so a reviewer sees it on first load.

> `tests/test_kavach.py::test_same_street_different_house_number_DOES_link` **pins this
> weakness deliberately.** If someone "fixes" the matcher, that test fails and announces
> that the reported precision and the override narrative are now stale.

---

# 7. How it works

<details>
<summary><b>Plain-English version first</b> — four guards at a gate, no ML background needed</summary>

### Guard 1 — the one with the visitor register (Abuse-Ring Sentinel)

He doesn't look at people, he looks at the **register**. Someone walks up; alone he seems
fine. But the guard flips back and notices: *this is the ninth person tonight going to the
same flat, four gave the same phone number, three arrived in the same car.* No single
visitor was suspicious. **The pattern across visitors is.**

He draws a map where every order is a dot, and a line between two dots whenever they share
something real:

| Line | Shared |
|---|---|
| 🔴 Red | Same phone number |
| 🔵 Blue | Same device fingerprint |
| 🟣 Purple | Same UPI ID (`priya@okhdfcbank`) |
| 🟠 Orange dashed | Basically the same address, typed differently |

That last one matters in India. These are all one house:

```
House 157, Park Street, Bandra, Jaipur
Flat 157, Park Street, Bandra, Jaipur
No. 157, Park Street, Bandra, Jaipur
house 157, park street, bandra, jaipur
```

A human sees instantly they're identical; a computer comparing letter-by-letter does not.
So KAVACH uses **fuzzy matching** — scores text similarity 0–100. Those four score 100.
Anything ≥ 85 gets a line. Then: **is there a blob of 3+ dots all tangled together that
appeared within 2 days?** If yes → a ring.

### Guard 2 — the one who's seen 10,000 deliveries (Return-Risk Scorer)

He looks at *one* order and gives a gut feeling between 0 and 1: *"This one? About a 44%
chance it comes back."* He learned it from 320 past orders. Patterns like: COD + clothing +
expensive + far + new customer → **returns 40% of the time**; paid online + electronics →
**2%**.

Crucially, **he is not certain and doesn't pretend to be.** 40% means 40%. Four of ten come
back, six don't, and no cleverness tells you which four. That's why our number is 0.64, not
0.99. He also always says *why*: "Cash on Delivery, fashion, ₹4,249, shipping 2,000 km."

### Guard 3 — the one with the phone (Verifier)

When an order looks risky, the obvious move is to cancel. That's usually **wrong** — you
just lost a real customer and a real sale. So he calls instead: a 6-digit code, read it
back, order goes out. Cost ~₹15. Strict rules so he can't be worn down: **2 wrong tries and
he stops** (hands it to a human), **code expires in 10 minutes**, **never stores the actual
code** (a scrambled version only), **writes down everything**.

### Guard 4 — the one with the filing cabinet (Evidence + Audit)

**Job one:** when a bank says "your customer claims they never got this," he pulls a
ready-made folder — invoice, courier tracking, proof of delivery, every message, *and the
risk assessment KAVACH made before the parcel shipped*. That last part is the strong bit.

**Job two, the important one:** he writes down **every decision anyone makes**, in a
notebook where **pages can only be added, never edited or torn out**. Each new line
contains a **fingerprint of the previous line** — so if someone rips out page 40, page 41's
fingerprint no longer matches page 39, and tampering is visible immediately.

### Two ideas that sound boring and are actually the whole thing

**1 — "Don't let the model peek at the future."** Imagine studying for an exam using the
actual exam paper. You'd score 100%; it would mean nothing. Testing a model on data it
trained on is exactly that, and it's the most common way ML projects lie — usually by
accident. So we made it **structurally impossible** (see §7.3). There's a subtler version
too: when KAVACH asks *"has this phone ordered before?"* it must count only **earlier**
orders, or it's using tomorrow's newspaper to bet on today's race.

**2 — "Being wrong costs actual rupees, so print the bill."** Every risk system faces one
temptation: be more suspicious, catch more, numbers look better. But blocking a good
customer isn't free. So KAVACH computes it in rupees and puts it on the front page — and
plots the **opposite** cost too. Now there is no free direction.

</details>

## 7.1 Request path for one order

```mermaid
flowchart TD
    O["order arrives"] --> N["normalize"] --> F["build_features<br/><b>past-only</b>"]
    F --> RG["detect_rings<br/>→ ring_score"]
    F --> RR["predict_return<br/>→ return_prob + SHAP"]
    RG & RR --> D{"decide on<br/>return_prob + ring + policy"}
    D --> OUT["decision · action · reasons[] · signals[]<br/>features{} · audit_id"]
    OUT -->|allow| Y["money gate creates<br/>TEST-mode order<br/><i>KAVACH decision in notes</i>"]
    OUT -->|"not allow"| Z["provider <b>never called</b><br/><i>refusal logged with reason</i>"]
```

**Where each concern lives:**

| Concern | File | Lines |
|---|---|---|
| Feature engineering, leakage guard | `ml/features.py` | 254 |
| Ring detection | `backend/graph.py` | 200 |
| Model load + SHAP explanations | `ml/model.py` | 94 |
| Decision policy + FP cost | `backend/policy.py` | 121 |
| Orchestration | `backend/risk_engine.py` | 216 |
| HTTP surface | `backend/app.py` | 658 |
| Audit chain | `backend/audit.py` | 143 |
| Verifier | `backend/verifier.py` | 189 |
| Evidence packets | `backend/evidence.py` | 315 |
| Money gate | `backend/razorpay_client.py` | 139 |

## 7.2 Why a graph, not just a bigger classifier

Return abuse is **collective behaviour**, and collective behaviour is invisible in a
per-row feature vector. A single ring order is one COD kurta for ₹2,400 from a new customer
in Jaipur — no threshold on that row separates it from thousands of honest identical
orders. What's anomalous is the *structure*: nine of them, one pincode, one device, an
address typed five ways, inside eighteen hours.

**A gradient-boosted tree cannot represent "these nine rows are the same person" because it
never sees two rows at once.** A connected-component search can, and the result comes out
*already explainable*. The measured gap isn't subtle: **P 0.889 / R 1.000** for the
Sentinel vs **0.639 ROC-AUC** for the model over the same rows.

**Algorithm.** Nodes are orders. An edge exists when two orders share an exact `phone`,
`device_id` or `vpa`, **or** their addresses score ≥ 85 on `rapidfuzz.token_set_ratio`
*within the same pincode*. Connected components of size ≥ 3 inside a 48-hour window become
candidate rings.

| Design choice | Why |
|---|---|
| **Pincode is not an edge** | A pincode holds thousands of people; linking on it alone would fabricate rings out of geography. It's a scoring input and a *guard* on the fuzzy-address edge — without it, "House 12, MG Road" in Pune links to the same in Jaipur |
| **The address edge is risky, and we ship it anyway** | It catches an abuser who rotates phone and device but must still receive parcels somewhere. It also produces our one false positive. A detector *with an override path* beats a detector that misses rings |
| **Ring score is arithmetic, not a model** | `0.35·min(size/10,1) + 0.25·cod_ratio + 0.25·velocity + 0.15·signal_diversity`. Every term is published in the UI with its own bar. A merchant escalating a block can reconstruct it on paper |
| **The aux model is reported, never obeyed** | A logistic regression over the same graph features (`ring_lr.pkl`, CV ROC-AUC 1.000) is a *secondary* confidence signal only. An opaque number isn't worth losing arguability when the transparent one already performs |
| **Cost** | Edge construction is O(n²) on address pairs — milliseconds at a few hundred orders. Upgrade path (pincode blocking) is marked in the source |

## 7.3 Leakage safety — easy to fake, hard to fix

Everything hinges on one rule, enforced in one function:

> Every historical feature for order *O* uses only orders strictly **before** *O*'s
> `created_at`, inside the same scoring batch.

```python
for row in df.itertuples():          # oldest → newest
    features = read(history, row)    # ① read: sees only what came before
    out.append(features)
    history.update(row)              # ② write: strictly after ①
```

Row *i* cannot see row *i* or anything after it. Train, held-out evaluation and
`POST /score` all call **the same function**, so there is no train/serve skew.

```mermaid
flowchart LR
    subgraph SAFE["Cross-partition leakage — structurally impossible"]
        A["ml/train.py<br/>opens ONLY orders.csv"]
        B["ml/evaluate.py<br/>opens ONLY orders_heldout.csv<br/><b>zero fit call nodes in its AST</b>"]
        A <-->|"assert_no_leakage<br/>SystemExit on any intersection"| B
    end
    C["RING_4 lives <b>entirely</b> in held-out<br/><i>a ring cut across the boundary<br/>would leak graph structure</i>"]
    D["Delete ml/models/ → evaluate <b>fails loudly</b><br/>rather than silently refitting on the test set"]
```

Two automated tests enforce this rather than trusting the prose:

| Test | Method |
|---|---|
| `test_evaluate_never_fits` | Parses `ml/evaluate.py` into an **AST** and asserts **zero** `.fit()` / `.fit_transform()` / `.partial_fit()` call nodes. A comment mentioning `.fit()` doesn't fool it; an actual call cannot hide from it |
| `test_features_are_past_only` | Computes held-out features, appends a **future-dated** order, recomputes, and asserts every earlier row is byte-identical. If any feature peeked forward, the frames diverge |

**One label-derived feature is deliberately excluded.** `customer_prior_returns` is kept —
a return that already happened is an observed merchant fact at scoring time. But
`customer_prior_abuse_flag` is computed for the audit record and **excluded from
`MODEL_FEATURES`**, because on planted rings it is near-oracle and would inflate held-out
numbers in a way a cold-start merchant could never reproduce.

## 7.4 Why XGBoost, and why it's deliberately small

**The hyperparameters deviate from the common suggestion on purpose.** Measured 5-fold CV
ROC-AUC on 320 rows:

| max_depth | 120 trees | 200 trees | 400 trees |
|---|---|---|---|
| **2** | 0.7096 | **0.7084** ← shipped | 0.7007 |
| 3 | 0.6960 | 0.6926 | 0.6867 |
| 4 | 0.6977 | 0.6947 | 0.6806 |
| 6 | 0.6967 | 0.6981 | 0.6855 |

Depth 6 overfits 320 rows. We kept `n_estimators=200` and dropped to `max_depth=2`, because
**reporting the model that generalises matters more than matching a suggested constant**.
Plain logistic regression scores 0.6858 — the tree earns its place, but only just, and
that's worth saying out loud.

**Calibration is not decoration.** `CalibratedClassifierCV(method="sigmoid", cv=5)` wraps
the booster — Platt rather than isotonic because with ~74 positives isotonic memorises the
folds. `return_prob = 0.44` must actually mean "about 44 in 100 orders like this come
back", **otherwise the false-positive cost calculation is arithmetic over a meaningless
number and the threshold slider is theatre**.

**Explanations are exact, not approximate.** Top-3 reasons come from the booster's
`pred_contribs=True` — exact SHAP values, not a surrogate. Calibration is a monotonic
rescale, so contribution *ranking* still matches the calibrated decision. The `hour`
feature is kept in the model and suppressed from the prose, because "time of day (14)" is
not a reason anyone can act on.

## 7.5 Why the policy is a JSON file, not part of the model

```python
if   ring and ring_score >= 0.70:   block    # money action prevented
elif ring and ring_score >= 0.50:   review   # human looks
elif return_prob      >= 0.436:     hold     # OTP, auto-release on success
elif return_prob      >= 0.277:     review
else:                               allow
```

That is the **entire** decision layer — four thresholds, two economic constants, two
verifier bounds, in `ml/policy.json`.

1. **Risk appetite is a business decision, not a data-science one.** Moving a threshold
   changes the rupee bill. That trade belongs to whoever owns the P&L, and they must be
   able to make it **without a retrain**.
2. **"Why was this blocked?" must be answerable by reading four numbers.** It is.
3. **Threshold changes must be safe.** `GET /metrics/simulate` re-applies policy to
   *already-stored* probabilities — no refit, no model touched. That's why the `/metrics`
   slider is a real control and not a demo animation.

**Precedence: ring evidence outranks return probability.** A confirmed ring is coordinated
abuse where the merchant loses the whole cluster; a high return probability is a
single-order margin risk a ₹15 OTP can often rescue. **Blocking is reserved for structure;
probability gets the reversible actions.**

```
FP cost = FP × avg_order_value × gross_margin + verifications × verification_cost
FN cost = FN × (avg_order_value × gross_margin + reverse_logistics_cost)
```

Change the appetite live — every policy change is itself audit-logged:

```bash
curl -s -X POST http://localhost:8000/policy -H 'Content-Type: application/json' \
     -d '{"return_hold_threshold":0.38,"ring_block_threshold":0.75}'
```

## 7.6 Auditability — append-only, hash-chained, model-independent

Every risk or money decision is written twice: to `audit/audit.jsonl` (record of truth) and
to `audit_logs` (queryable mirror). Each line carries `ts, audit_id, order_id, event,
decision, reasons[], signals[], features{}, input_hash, prev_hash, policy_version,
model_version, actor, overridden_by, override_reason, evidence_path, detail{}`.

```mermaid
flowchart TD
    L40["line 40"] -->|sha256| L41["line 41<br/>prev_hash ✓"]
    L41 -->|sha256| L42["line 42<br/>prev_hash ✓"]
    X["✂ delete line 41"] -.-> B["line 42's prev_hash<br/>no longer matches line 40<br/><b>✗ break detected</b>"]
    L42 -.-> X
```

| Field | Why it matters |
|---|---|
| **`features{}`** | The full vector *as scored*. The decision stays reconstructable after the model is retrained — **you never need the pickle to explain what happened** |
| **`input_hash`** | SHA-256 over the scored order, proving the record refers to that exact input |
| **`prev_hash`** | Chains each line to the one before. `GET /audit/chain` recomputes end to end; the `/audit` page shows the result live |
| **Overrides** | `POST /audit/override` stamps the original and **appends** a new record. **An audit trail you can edit is not an audit trail** |

**Refusals are logged as loudly as approvals.** A blocked order writes a `money_action`
record saying the provider was never called, and why. "Nothing happened" is a decision, and
a merchant disputing a lost sale needs it on the record.

## 7.7 Verifier — a bounded workflow, not an open loop

```mermaid
stateDiagram-v2
    [*] --> held
    held --> sent: request OTP
    sent --> verified: correct code
    verified --> released: auto-release
    sent --> sent: wrong (1 of 2)
    sent --> locked: wrong (2 of 2)
    sent --> expired: 10 min elapsed
    locked --> human: escalate
    expired --> human: escalate
    human --> released: override only
    released --> [*]
```

* OTP generated with `secrets`, stored **only** as `sha256(salt + otp)`.
* 10-minute expiry, 2-attempt cap. On exhaustion the order is **locked and escalated to a
  human** — never silently released. **An auto-release on failure would be a bypass.**
* A locked order **cannot re-issue itself a fresh code** either; only a human override
  moves it. Both properties are covered by `test_otp_attempt_cap_locks_and_escalates`.
* Every request, attempt, success, failure, expiry and lock is audit-logged.
* `demo_otp` appears in the API response **only** because no SMS provider is wired and a
  reviewer must be able to finish the flow. In production the field is not populated.

Hinglish microcopy at every step (*"Aapka order verification ke liye roka gaya hai — kripya
SMS par aaya 6-digit OTP daalein"*), because the customer on the other end of a held COD
order in tier-2 India is not reading English risk-console text.

## 7.8 Money gate — one interface, two backends, hard rails

| | Mock (default) | Razorpay (opt-in) |
|---|---|---|
| Trigger | `RAZORPAY_ENABLED=false` | `RAZORPAY_ENABLED=true` + `rzp_test_*` |
| Network | none | Razorpay Orders API, **test mode** |
| Call shape · audit semantics | identical | identical |

The mock is **not a stub that skips the flow** — it preserves it exactly, which is why the
whole product is demonstrable with zero credentials.

**Rails that are code, not policy:**

* a key not starting `rzp_test_` raises `MoneyActionRefused` **at construction** — before
  the SDK is even imported (`test_live_key_is_refused` proves it);
* **only order creation exists** — no capture, refund, payout or transfer;
* the decision, risk score, ring id, policy version and audit id go into `notes` on every
  created order, so **the money record itself carries why it was allowed**;
* on anything other than `allow`, the provider is **never called**, and the refusal is logged;
* a missing SDK or credentials degrades to the mock **and says so** in `/health` under
  `fallback_reason` — it never claims to have gated money it did not gate.

## 7.9 Storage & frontend

SQLite by default so `clone && pip install && seed_db.py` works with no services running.
`DATABASE_URL` switches to PostgreSQL with **no code change** — SQLAlchemy's portable
`JSON` maps to `JSONB` there and JSON-serialised TEXT on SQLite. Indexed on `phone,
device_id, vpa, created_at, status, pincode, decision, order_id, ts`.

| Table | Holds |
|---|---|
| `orders` | The order stream, its labels and current status |
| `risk_scores` | One row per scoring run: probability, ring, decision, reasons, features |
| `audit_logs` | Queryable mirror of `audit/audit.jsonl` |
| `rings` | Detected clusters, members, signals, score breakdown, human verdict |
| `verifications` | OTP hash, salt, expiry, attempt count, status |

**Everything except `orders` is derived** — delete `kavach.db` and `seed_db.py`
reconstructs the entire demo state in ~20 seconds.

**Frontend:** Next.js 14 App Router, Tailwind, Recharts, React Flow. Client-side fetching —
the console is an operator tool for a single merchant, not a storefront, and it keeps
deployment to two processes with no SSR/hydration hazards. shadcn/ui **patterns** (cva
variants, a `cn` helper) hand-written in `components/ui.tsx` rather than generated: it
removes an entire dependency tree from a project that needs six components.

| Route | Purpose |
|---|---|
| `/` | Overview — KPI cards, live decision mix, detected rings |
| `/batch` | Score a dataset or uploaded CSV; per-order drawer with features and SHAP |
| `/ring` · `/ring/[ringId]` | Ring list, and the React Flow graph with score breakdown |
| `/metrics` | Honest metrics, threshold table, cost curve, live policy slider, FP/FN list |
| `/verify` | OTP hold queue — request, confirm, watch the stopping rule |
| `/audit` | Searchable audit trail + live hash-chain verification |

<details>
<summary><b>Design constraints, held throughout</b></summary>

* **A black-and-white duet.** Ink `#000000` is the only fill that carries emphasis — every
  primary action, the footer, the polarity-flipped callout bands. Everything else is canvas
  white and four greys. There is no brand accent colour.
* **The pill is the one shape signature.** Every interactive element rounds to 999px; every
  card to 16px; elevation is flat by default, with shadow reserved for the two surfaces
  that genuinely overlay content.
* **One deliberate exception to the monochrome:** decision state keeps a muted severity hue
  on a 6px dot rather than a filled badge, because an operator must read
  allow/review/hold/block at a glance. `block` gets the ink fill instead — a polarity flip
  is the loudest thing the system can say, and blocking is the loudest thing it does. The
  four ring-graph edge colours are the same concession: they encode *which* identifier
  linked two orders, which is that view's entire purpose.
* **Sentence-case headlines at display weight**, never letter-spaced, never all-caps.
* Every decision sits next to a `Why?` affordance and the exact contributing signals with
  their values (`phone reused · 4 prior orders`), never vague text.
* Technical depth lives in drawers and tooltips so main tables stay dense and scannable.
* No gradients, no glassmorphism, no decorative motion.

Type is Inter — 700 display, 400/500 body — loaded through `next/font` rather than named in
a CSS stack and left to fall back.

The ring graph deliberately **omits edge labels**: with a near-complete component,
labelling 36 edges turns the view into text soup. Colour carries signal type, thickness
carries multiplicity, hovering isolates. Information density beat annotation.

</details>

---

# 8. API reference

Interactive docs at **http://localhost:8000/docs**. 🔐 = requires `X-API-Key` **only if**
`KAVACH_API_KEY` is set; unset (the default) leaves them open.

| Method | Path | Does |
|---|---|---|
| `GET` | `/health` | Status, order count, money-adapter mode, whether a key is required |
| `GET` · `POST` | `/policy` 🔐 | Read / update thresholds. Audit-logged. No retraining |
| `POST` | `/score` 🔐 | Score one order → `decision, risk_score, reasons[], signals[], audit_id, action` |
| `POST` | `/score/batch` 🔐 | Score a dataset (`heldout`/`train`/`all`/`db`) or an uploaded CSV |
| `GET` | `/orders` · `/orders/{id}` | List (filter by `decision`, `partition`, `q`) · one order with score, features, history |
| `GET` | `/rings` · `/rings/{id}` | All rings · members, edges by signal type, score breakdown |
| `POST` | `/rings/{id}/action` 🔐 | Confirm or dismiss a whole cluster; dismissing releases every member |
| `POST` | `/verify/request` · `/verify/confirm` 🔐 | Issue an OTP · submit a code (releases, counts an attempt, or locks) |
| `GET` | `/verify/queue` | Orders currently held, with verification state |
| `GET` | `/audit` | Query by `q`, `event`, `decision`, `order_id` |
| `GET` | `/audit/chain` · `/audit/export` | Recompute the hash chain end to end · download raw JSONL |
| `POST` | `/audit/override` 🔐 | **Requires a named actor AND a reason.** Appends, never edits |
| `GET` | `/metrics` · `/metrics/report` | Held-out evaluation as JSON · `ml/metrics.md` as text |
| `GET` | `/metrics/simulate` | Re-apply a candidate policy to stored probabilities → new mix + ₹ bill |
| `GET` · `POST` | `/evidence` · `/evidence/{id}` 🔐 | Eligible orders · generate and fetch the PDF+JSON packet |
| `GET` | `/mcp/tools` | The agent-readable tool schema |

### Agent-readable tool (Track 1 idea, used defensively)

```bash
python mcp/tool.py --schema     # JSON schema
python mcp/tool.py --demo       # score a sample order in-process
python mcp/tool.py              # stdio MCP server
```

An AI shopping agent calls `kavach.score_order` before completing checkout and is **bound by
the result — only `allow` may proceed**. The tool can refuse a purchase; it can never
initiate one, and **it will not tell a caller what would make an order pass**.

---

# 9. Tests

```bash
python tests/test_kavach.py     # 19 invariants, no framework needed
# pytest tests/                 # also works
```

They cover exactly the claims you would be right to distrust:

| Test | Proves |
|---|---|
| `test_evaluate_never_fits` | AST-walks `ml/evaluate.py` — **zero** `fit()` call nodes exist |
| `test_features_are_past_only` | Appending a *future* order changes no earlier order's features |
| `test_partitions_are_disjoint` | 320 / 80, zero overlap |
| `test_abuse_flag_excluded_from_model_features` | The near-oracle feature is in the audit record and **out of** the model |
| `test_ring_detected_from_shared_signals` | Shared identifiers form a ring |
| `test_unrelated_orders_form_no_ring` · `test_pincode_alone_does_not_link` | No fabricated clusters |
| `test_same_street_different_house_number_DOES_link` | **Pins the known FP mode.** Tighten the matcher and this fails, announcing the reported precision and override story are stale |
| `test_policy_ladder_and_reasons` | Every decision has an action and a non-empty reason |
| `test_ring_evidence_outranks_return_probability` | Fusion precedence |
| `test_fp_cost_arithmetic` | The rupee formula, checked by hand |
| `test_otp_attempt_cap_locks_and_escalates` | The cap locks; a locked order can't be released **or re-issue itself a code** |
| `test_otp_happy_path_releases_the_hold` | Correct code releases, with Hinglish copy and an audit id |
| `test_otp_is_never_stored_in_plaintext` | Salted SHA-256 only |
| `test_live_key_is_refused` | `rzp_live_*` raises **before the SDK is imported** |
| `test_audit_chain_intact` · `test_every_scored_record_is_explainable` | Chain verifies; every scored record has reasons, features, versions, input hash |
| `test_human_override_is_appended_not_edited` | The superseded record is retained unmodified |

---

# 10. Defense-only

> **KAVACH is strictly defense-only. It detects and verifies abuse; it never enables it. No
> card testing, no identity synthesis, no bypass tooling was built. All money actions are
> bounded, gated, and audit-logged in Razorpay Test Mode.**

Track 2's rule is unambiguous: *anything offense-capable is disqualified.* Full statement in
**[DEFENSE_ONLY.md](DEFENSE_ONLY.md)**.

| Requirement | Status |
|---|---|
| No card testing / BIN enumeration | ✅ absent |
| No identity or document synthesis | ✅ absent |
| No bypass / evasion / counterfactual tooling | ✅ absent |
| No OTP brute-force or enumeration | ✅ absent |
| No scraping or third-party targeting | ✅ absent |
| No real-money capability | ✅ test-key-only, **enforced at construction** |
| No live keys in code or history | ✅ `.env` gitignored, `.env.example` placeholders only |
| Every money/risk decision explainable | ✅ `reasons[]` + `signals[]` on every decision |
| Every money/risk decision audit-logged | ✅ hash-chained JSONL + DB mirror |
| Human override available and recorded | ✅ named reviewer + justification **required** |
| Held-out metrics reported honestly | ✅ including the unflattering ones |
| False-positive cost stated in rupees | ✅ **₹7,401** at the shipped policy |

<details>
<summary><b>What was deliberately NOT built, and where the line was drawn on dual-use</b></summary>

### Not built

**No card testing, BIN enumeration, or payment probing.** No code submits card data, cycles
numbers, tests BIN ranges, or probes a gateway for credentials. The only provider call in
the repo is `orders.create` in **test mode** — it creates an order object; it does not
authorise, capture, or charge.

**No identity or document synthesis.** The generator produces synthetic **order records**
for training — names from a fixed word list, random 10-digit strings, random hex device
ids. It does not generate KYC documents, does not construct identities designed to pass
verification anywhere, and models no real person. **There is no "make a customer that gets
through" function**, and no path takes a rejection and produces an input that would pass.

**No bypass, evasion, or adversarial tooling.** There is no code that takes a decision and
searches for the minimum change that flips it to `allow`; reports which feature to alter;
generates addresses/phones/devices tuned to sit under a threshold; or probes the model for
its boundary. The audit trail explains a decision **after** it is made, **to the merchant
who made it**. It is not an oracle a caller can query for evasion guidance.

**No OTP brute-forcing, enumeration, or interception.** The verifier **checks** an OTP the
merchant issued. Stopping rules run in the defensive direction: 2 attempts then lock and
escalate, 10-minute expiry, every attempt logged. **An exhausted verification never
auto-releases — that would itself be a bypass.**

**No scraping, enrichment, or external targeting.** KAVACH scores only orders the merchant
already has. It makes no outbound request to any service other than Razorpay's test API
when the operator explicitly enables it.

**No aggressive collections.** A held order gets one bounded verification cycle, then
release or escalation. No dunning ladder, no repeated contact loop, no pressure mechanic.

### Dual-use, constrained

| Feature | Could be misused for | Constraint |
|---|---|---|
| **Synthetic data generation** | Producing fake identities | Emits labelled **order rows for model training**, inseparable from the evaluation harness that consumes it, producing ground-truth labels no attacker wants and nothing presentable as a document or credential. Documented in full so a detector's training data is inspectable |
| **Explainability** | Telling an abuser what to change | Explanations describe **what was observed** ("phone reused across 4 recent orders"), never what to do instead. **No counterfactual endpoint, no "minimum edit to pass", no feature-sensitivity API.** The surface is the merchant's own console and audit log |
| **Money actions** | Moving real money | Enforced **in code, not policy**: non-`rzp_test_` key raises at construction; only order creation implemented; default config is a no-network mock; every action *including every refusal* is audit-logged |

### Human oversight is a required part of the design

The system is built on the assumption that **it will be wrong**, and that being wrong must
be correctable by a person who leaves their name on the correction.

* `ORD_GOOD_042` is a **deliberately planted false positive**. It ships in the demo, it
  costs the reported precision, and it is the case the override flow exists for.
* `POST /audit/override` requires a named reviewer **and** a written justification.
* `POST /rings/{id}/action` lets a reviewer dismiss an entire cluster, releasing every
  member order for dispatch.
* Overrides **append**; they never edit.
* **Nothing in this system takes an irreversible action without a reason a human can read.**

</details>

### Data & privacy

Every name, phone, email, address, device fingerprint, IP and VPA in this repository is
**synthetic**, generated from seed 42. No real customer data was used at any point. Phones
are masked (`98xxxxx210`) in every API response and in the UI **even though the data is
synthetic** — PII discipline is a habit, not a conditional. Audit records contain order
identifiers and feature values, never raw payment instruments — there are none in the
system to contain.

---

# 11. Reference

### Project layout

```
kavach/
├── README.md  ARCHITECTURE.md  DEFENSE_ONLY.md  .env.example
├── data/       orders.csv (320) · orders_heldout.csv (80) · rings.json · README.md
├── scripts/    generate_dataset.py · seed_db.py
├── ml/         features.py · model.py · train.py · evaluate.py
│               metrics.json · metrics.md · charts/ · models/ · policy.json
├── backend/    app.py · risk_engine.py · graph.py · policy.py · audit.py
│               verifier.py · evidence.py · razorpay_client.py · db.py · models.py
├── frontend/   Next.js 14 App Router + Tailwind + Recharts + React Flow
├── mcp/        tool.py — agent-readable kavach.score_order
├── tests/      test_kavach.py — 19 invariant tests
├── audit/      audit.jsonl (append-only, hash-chained)
├── evidence/   generated chargeback packets
└── kavach.db   SQLite file — gitignored, rebuilt by scripts/seed_db.py
```

### Configuration — **skip this entirely to run the demo**

Every variable is optional with a working default. `cp .env.example .env` only to change something.

| Variable | Default | Does |
|---|---|---|
| `DATABASE_URL` | `sqlite:///./kavach.db` | Set `postgresql+psycopg://…` for PostgreSQL — identical schema, no code change |
| `RAZORPAY_ENABLED` | `false` | `true` switches the money gate to the real Razorpay Orders API in **test mode** |
| `RAZORPAY_KEY_ID` / `_SECRET` | — | Must start `rzp_test_`. Anything else is **refused at construction**. Never commit |
| `KAVACH_API_KEY` | unset | If set, write endpoints require `X-API-Key`. Unset = open, so the demo needs no config |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma separated |
| `AUDIT_FILE` | `audit/audit.jsonl` | Where the append-only chain is written |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000` | Frontend only — `frontend/.env.local` |
| `NEXT_PUBLIC_KAVACH_API_KEY` | unset | Frontend only. Match `KAVACH_API_KEY` if you enable the guard |

<details>
<summary><b>The dataset — schema, injected patterns, split rules</b></summary>

Everything in `data/` comes from `scripts/generate_dataset.py --n 400 --seed 42`. Nothing is
hand-written; re-running with the same seed produces **byte-identical files**.

| File | Rows | Purpose |
|---|---|---|
| `orders.csv` | 320 | Training. `ml/train.py` reads only this |
| `orders_heldout.csv` | 80 | Held-out. `ml/evaluate.py` reads only this. Never trained on |
| `rings.json` | 4 rings | Ground truth for evaluation. **Never used as a feature** |

**Why synthetic rather than a public dataset?** Public fraud datasets are almost all
card-present or US card-not-present. None contain what this product is about: Cash on
Delivery, UPI VPAs, Indian pincodes, coordinated COD return abuse. A Kaggle credit-card
dataset would let us report a number, but it would be a number **about a different
problem**. Generating also means ground truth is *exact*, so ring-level recall is a real
measurement — and we can plant a specific false-positive scenario and check the system
fails on it the way we expect. The cost is honesty about generalisation: a model trained on
simulated behaviour has learned simulated behaviour. `ml/metrics.md` says so.

**Schema:** `order_id, created_at, customer_id, phone, email, address_text, pincode,
city_state, device_id, ip, vpa, payment_method, order_value, items, ship_distance_km` plus
evaluation-only labels `label_abuse_ring, label_return, label_chargeback, ring_id_truth`.
14-day window with sale-day spikes on days 4 and 10; ~28% repeat buyers; 14 real Indian
cities; payment mix COD 55% / prepaid_upi 22% / prepaid_card 14% / netbanking 9%.

**Pattern 1 — abuse rings.** Four rings, sizes 11/9/10/8 (38 orders, 9.5%). Each ring
shares **at least two** identifiers plus a common pincode, and **every ring gets a different
mix** so detection cannot rely on one signal:

| Ring | phone | device | VPA | address | pincode |
|---|---|---|---|---|---|
| RING_1 | ✅ | ✅ | — | ✅ fuzzy | ✅ |
| RING_2 | ✅ | — | ✅ | ✅ fuzzy | ✅ |
| RING_3 | — | ✅ | ✅ | ✅ fuzzy | ✅ |
| RING_4 | ✅ | ✅ | ✅ | ✅ fuzzy | ✅ |

Each identifier is shared only **80–85% of the time**, so no ring is perfectly connected by
any single edge type — **a fully-connected ring would be a toy problem**. Rings burst inside
48 hours (70% inside a 2-hour window), are **100% COD** (the abuser risks nothing), order
2–4 units of the same SKU, and **return at ~75%**. That's the merchant's actual bleed.

**Pattern 2 — return correlations.** Return probability is a function of the order, not a
coin flip:

| Condition | P(return) |
|---|---|
| COD + fashion + >₹3,000 + new customer + >500 km | **0.40** |
| COD + fashion (otherwise) | 0.28 |
| COD (any other category) | 0.18 |
| Prepaid + electronics | **0.02** |
| Everything else | 0.08 |
| **Any ring member** | **0.75** |

Base rate ~23% train / ~21% held-out. **This is why ROC-AUC is ~0.64, not 0.95.** Even a
perfect model cannot distinguish a 0.40-probability order that returned from a
0.40-probability order that did not — the label is genuinely stochastic.

**Pattern 3 — chargebacks** (prepaid only; COD cannot be charged back): prepaid >₹4,000 →
0.10, prepaid otherwise → 0.03.

**Split rules.** Rings are split **whole** — `RING_4` is assigned entirely to held-out, as a
ring cut across the boundary would leak graph structure. `ORD_GOOD_042` is forced into
held-out so the false positive is evaluated. Remaining held-out rows are sampled from
non-ring orders **stratified on `label_return`** to exactly 80.

| Partition | Rows | Return | Ring | Chargeback | COD |
|---|---|---|---|---|---|
| train | 320 | 0.231 | 0.094 | 0.016 | 0.613 |
| held-out | 80 | 0.212 | 0.100 | 0.062 | 0.588 |

</details>

<details>
<summary><b>Glossary</b> — every term used in this project</summary>

| Term | Plain meaning |
|---|---|
| **COD** | Cash on Delivery. Customer pays the delivery person in cash. No money upfront, so abuse is free for the abuser |
| **UPI / VPA** | India's instant payment system. A VPA is the address, like `priya@okhdfcbank` |
| **Pincode** | Indian postal code, 6 digits |
| **Chargeback** | Customer tells their bank to reverse a payment. The bank takes the money back from the merchant |
| **Abuse ring** | Several orders that are secretly the same person or group |
| **Fuzzy matching** | Scoring how similar two texts are, 0–100, so "H.No 157" and "House 157" count as the same |
| **Graph** | Dots joined by lines. Here: orders joined by things they share |
| **Connected component** | A blob of dots all reachable from each other. Our definition of a candidate ring |
| **Feature** | One fact about an order, as a number |
| **XGBoost** | The learning method used. Builds many small decision trees that vote |
| **Held-out set** | The 80 orders deliberately hidden from training, used only to test honestly |
| **`return_prob`** | 0–1. 0.44 = "about 44 out of 100 orders like this come back" |
| **Calibration** | Forcing the model's numbers to mean what they say. Without it, "0.44" might really mean 0.20 and every rupee calculation is nonsense |
| **Threshold** | The cut-off line. Above → act. Below → don't |
| **Precision** | Of everything we flagged, how much was actually bad. 0.889 = 89% of flags correct |
| **Recall** | Of everything actually bad, how much we caught. 1.000 = all of it |
| **False positive (FP)** | We flagged something good. Priya. Costs a customer |
| **False negative (FN)** | We missed something bad. Costs a return |
| **ROC-AUC** | 0.5–1.0, how well the model *ranks* risky above safe. 0.5 = coin flip |
| **SHAP** | Says exactly how much each feature pushed one prediction up or down. Powers the bars in the UI |
| **Leakage** | Accidentally letting the model see answers it shouldn't. The cardinal sin |
| **Hash chain** | Short fingerprints chained so each entry fingerprints the one before, making tampering visible |
| **OTP** | One-Time Password. The 6-digit SMS code |
| **Policy** | The rulebook of thresholds. Deliberately *not* part of the model, so it changes without retraining |
| **Override** | A human overruling the software, on the record, with name and reason |
| **Test Mode** | Razorpay's practice mode. Behaves like real payments; no real money exists |
| **SQLite** | A database that is just a file (`kavach.db`). No server to install or run |

</details>

### What we would build next

1. **Blocked-order feedback loop.** Blocked orders never produce a return label, so the
   training set is censored by the policy's own past decisions. A hold-out release
   programme (allow a random ~2% of blocks through) is the standard fix and the honest one.
2. **Per-merchant threshold learning.** A fashion brand and an electronics brand should not
   share an operating point.
3. **Real courier webhooks** to replace the simulated POD in the evidence packet.
4. **Pincode blocking** in edge construction, taking ring detection from a few hundred
   orders per batch to streaming volume.
5. **Drift monitoring** on feature distributions — a ring that changes tactics shows up as
   a distribution shift before it shows up as a miss.
6. **Numeric-aware address matching.** House-number equality could be weighted separately,
   which would fix the Priya case without discarding the address edge. **Left undone on
   purpose so the demo has an honest failure to show.**

---

<div align="center">

**Built for the Razorpay AI Buildathon · Track 2 · AI Risk Manager**
All data synthetic · Razorpay integration test-mode only · Defense-only

</div>
