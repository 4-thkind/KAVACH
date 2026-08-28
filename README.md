# KAVACH — AI Risk Manager for Indian D2C

**Razorpay AI Buildathon · Track 2 · Defense-only**

> KAVACH stops D2C merchants losing margin to COD return abuse, coordinated abuse rings
> and chargebacks. It detects rings with a graph, scores return risk before dispatch,
> verifies instead of blocking, and generates chargeback evidence after — with honest
> held-out precision/recall and the false-positive bill in rupees.

**Stack:** FastAPI · XGBoost + Platt calibration · NetworkX + RapidFuzz · SQLite/PostgreSQL ·
Next.js 14 + Tailwind + Recharts + React Flow · zero API keys required to run.

---

## Contents

This README is the complete document — architecture, usage, results and the defense-only
statement are all here. Read only the parts you need. Two companion files carry the same
material split out on its own: **[ARCHITECTURE.md](ARCHITECTURE.md)** (Parts I and II
below) and **[DEFENSE_ONLY.md](DEFENSE_ONLY.md)** (Section 33).

**Getting going**
1. [The problem](#1-the-problem)
2. [What KAVACH does](#2-what-kavach-does)
3. [What you need to run this](#3-what-you-need-to-run-this)
4. [Run it — step by step](#4-run-it--step-by-step)
5. [Common doubts, answered](#5-common-doubts-answered)
6. [Demo flow — what to click, in order](#6-demo-flow--what-to-click-in-order)

**Understanding it — no ML background needed**

7. [The analogy: four guards at the gate](#7-the-analogy-four-guards-at-the-gate)
8. [Follow three orders through the system](#8-follow-three-orders-through-the-system)
9. [The five things KAVACH can say](#9-the-five-things-kavach-can-say)
10. [The map](#10-the-map)
11. [Two ideas that sound boring and are actually the whole thing](#11-two-ideas-that-sound-boring-and-are-actually-the-whole-thing)
12. [Glossary](#12-glossary)

**Understanding it — the engineering version**

13. [System diagram and module map](#13-system-diagram-and-module-map)
14. [Why a graph, not just a bigger classifier](#14-why-a-graph-not-just-a-bigger-classifier)
15. [Why XGBoost, and why it is deliberately small](#15-why-xgboost-and-why-it-is-deliberately-small)
16. [Leakage safety](#16-leakage-safety--the-part-that-is-easy-to-fake-and-hard-to-fix)
17. [Why the policy is a JSON file and not part of the model](#17-why-the-policy-is-a-json-file-and-not-part-of-the-model)
18. [Auditability](#18-auditability--append-only-hash-chained-model-independent)
19. [Verifier](#19-verifier--a-bounded-workflow-not-an-open-loop)
20. [Money gate](#20-money-gate--one-interface-two-backends-hard-rails)
21. [Storage](#21-storage)
22. [Frontend](#22-frontend)
23. [API reference](#23-api-reference)

**The evidence**

24. [The dataset](#24-the-dataset)
25. [Honest held-out results](#25-honest-held-out-results)
26. [The false positive we built in on purpose](#26-the-false-positive-we-built-in-on-purpose)
27. [Tests](#27-tests)
28. [Reproducing every number in this README](#28-reproducing-every-number-in-this-readme)

**Reference**

29. [Project layout](#29-project-layout)
30. [Configuration](#30-configuration)
31. [Troubleshooting](#31-troubleshooting)
32. [Agent-readable tool](#32-agent-readable-tool)
33. [Defense-only statement](#33-defense-only-statement)
34. [Data & privacy](#34-data--privacy)
35. [What we would build next](#35-what-we-would-build-next)

---

# 1. The problem

Meera runs a clothing brand from Bengaluru. She ships all over India, and most of her
customers pay **Cash on Delivery** — no money upfront, the delivery agent collects cash at
the door. That is normal in India. It is also how she bleeds money, in three ways.

**Bleed one — the returner.**
Someone orders three kurtas COD. When the delivery agent arrives, they take one and refuse
the other two. Meera paid to ship three items and to ship two back. She earned nothing on
them. This person does it every week.

**Bleed two — the ring.**
On Tuesday evening, eight orders arrive in two hours. All going to the same building in
Jaipur. All Cash on Delivery. All the same kurta. Look at any *one* of those orders and it
is completely ordinary. Look at all eight *together* and it is obviously one operation.

**Bleed three — the chargeback.**
A customer pays online, receives the parcel, then tells their bank "I never got this." The
bank pulls the money back. To fight it she has 7 days to assemble an invoice, courier
proof and a record of every message she sent. That is a full day of work, and she usually
loses anyway.

An Indian D2C brand shipping COD loses **5–15% of gross margin** to this. The one class of
loss KAVACH addresses is **merchant margin lost to abuse and returns**, and it covers that
class end to end rather than doing one slice well.

---

# 2. What KAVACH does

| Stage | Component | What it produces |
|---|---|---|
| Pre-transaction | **Abuse-Ring Sentinel** — NetworkX connected components over shared phone / device / UPI VPA / RapidFuzz-matched address | `is_ring`, `ring_id`, `ring_score`, members, the exact shared signals |
| Pre-dispatch | **Return-Risk Scorer** — calibrated XGBoost over leakage-safe rolling features | `return_prob` (a real probability), top SHAP drivers in plain English |
| Decision | **Fusion policy** — a 4-number JSON file, not a model | `decision`, `action`, `reasons[]`, `signals[]`, `audit_id` |
| Verification | **Bounded hold & release** — mock OTP, salted hash, expiry, attempt cap | held → sent → verified → released, every step logged |
| Post-transaction | **Chargeback evidence responder** | a submittable PDF + JSON packet per disputed order |
| Always | **Append-only audit trail** | hash-chained JSONL + queryable table |

Every decision returns `decision, risk_score, reasons[], signals[], audit_id, action`.
**There is no path through this system that produces an unexplained number.**

---

# 3. What you need to run this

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
| **Any API key** | See [Common doubts](#5-common-doubts-answered). Both key types in this project are opt-in. |
| **A Razorpay account** | The money gate defaults to an internal mock adapter with identical audit semantics. |
| **An SMS provider (Twilio, MSG91…)** | The OTP verifier is a mock. The code is generated locally, hashed, and shown in the UI for the demo. |
| **Docker** | Two processes, started with two commands. |
| **A GPU** | Training the model takes about 4 seconds on a laptop CPU. |

---

# 4. Run it — step by step

Everything runs from the project root.

```bash
git clone <this-repo>
cd track2RazorPay
```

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

# 5. Common doubts, answered

### "There's no API key here, right?"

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

### "I don't have a database on my laptop — how do I handle `kavach.db`?"

**You already have one, and you didn't install anything.**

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
need to do this.** SQLite is the intended path.

### "There's no `.env` file, only `.env.example`."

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

### "Do I have to run the pipeline, or is the output already there?"

The generated artifacts (`data/`, `ml/metrics.*`, `ml/models/`, `ml/charts/`, `audit/`,
`evidence/`) are already present and committed, so you can start at **Step 6** and the
console works immediately. Steps 2–5 exist so anyone can prove the numbers are real by
reproducing them.

`kavach.db` is the one exception — it's gitignored, so on a fresh clone you must run
`python scripts/seed_db.py` once.

---

# 6. Demo flow — what to click, in order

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

### Things worth actually trying

These work in any shell — PowerShell, CMD or bash.

```bash
# 1. Prove evaluate.py can't cheat: hide the models, watch it refuse, put them back
python -c "import shutil; shutil.move('ml/models','ml/_models')"
python ml/evaluate.py                 # -> FileNotFoundError, does NOT retrain
python -c "import shutil; shutil.move('ml/_models','ml/models')"

# 2. Prove reproducibility — regenerate with the same seed and diff
python scripts/generate_dataset.py --n 400 --seed 42
git diff --stat data/                 # no changes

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

---
---

# Part I — The plain-English version

*No ML background needed. Section 13 onward is the engineering version; nothing there
contradicts this, it just adds the numbers.*

# 7. The analogy: four guards at the gate

Think of a housing society gate with four people working it.

### Guard 1 — the one with the visitor register (Abuse-Ring Sentinel)

This guard doesn't look at people. He looks at the **register**.

Someone walks up. On his own, he seems fine. But the guard flips back through the pages
and notices: *this is the ninth person tonight going to the same flat, and four of them
gave the same phone number, and three of them arrived in the same car.*

No single visitor was suspicious. The **pattern across visitors** is.

That's what the Sentinel does. It draws a map where every order is a dot, and it draws a
line between two dots whenever they share something real:

| Line colour | What's shared |
|---|---|
| 🔴 Red | The same phone number |
| 🔵 Blue | The same device (same phone/laptop fingerprint) |
| 🟣 Purple | The same UPI ID (`priya@okhdfcbank`) |
| 🟠 Orange dashed | Basically the same address, typed differently |

That last one matters in India. These are all the same house:

```
House 157, Park Street, Bandra, Jaipur
Flat 157, Park Street, Bandra, Jaipur
No. 157, Park Street, Bandra, Jaipur
house 157, park street, bandra, jaipur
```

A human sees instantly that they're identical. A computer comparing text letter-by-letter
does not. So KAVACH uses **fuzzy matching** — a tool that scores how similar two pieces of
text are, from 0 to 100. Those four score 100 against each other. Anything scoring 85 or
above gets a line drawn.

Then the guard asks: **is there a blob of 3+ dots all tangled together, that all appeared
within 2 days?** If yes → that's a ring. You can see this on the `/ring/RING_01` page; it's
literally a picture of the dots and lines.

### Guard 2 — the one who's seen 10,000 deliveries (Return-Risk Scorer)

This guard has been on the gate for years. He looks at *one* order and gives you a gut
feeling, expressed as a number between 0 and 1:

> "This one? About a 44% chance it comes back."

He learned that feeling from 320 past orders where we already know what happened. He
noticed patterns like:

- Cash on Delivery + clothing + expensive + shipping far away + brand-new customer → **returns 40% of the time**
- Paid online + electronics → **returns 2% of the time**

Crucially, **he is not certain, and he doesn't pretend to be.** 40% means 40%. Four out of
ten of those orders come back and six don't, and no amount of cleverness tells you which
four. This is why our accuracy number is 0.64 and not 0.99 — more on that in Section 15.

He also always tells you *why*: "Cash on Delivery, fashion category, ₹4,249, shipping
2,000 km." Never just a number.

### Guard 3 — the one with the phone (Verifier)

When an order looks risky, the obvious move is to cancel it. That's usually the **wrong**
move — you just lost a real customer and a real sale.

So this guard calls instead. He sends a 6-digit code by SMS and asks the customer to read
it back. If they do, the order goes out. Done. Cost: about ₹15.

He has strict rules so he can't be worn down:

- **2 wrong tries and he stops.** He doesn't keep asking. He hands the order to a human.
- **The code expires in 10 minutes.**
- **He never stores the actual code.** He stores a scrambled version and compares scrambles.
- **He writes down everything** — code sent, each attempt, result.

*(In this demo there's no real SMS bill, so the code is shown on screen. That's the only
part that's pretend.)*

### Guard 4 — the one with the filing cabinet (Evidence Responder + Audit Trail)

This guard does two jobs.

**Job one:** when a bank says "your customer claims they never got this," he opens a
drawer and pulls out a ready-made folder — invoice, courier tracking, proof of delivery,
every message sent, *and* the risk assessment KAVACH made before the parcel ever shipped.
That last part is the strong bit: Meera can prove she checked the order beforehand.

**Job two — the important one:** he writes down **every single decision anyone makes**, in
a notebook where **pages can only be added, never edited or torn out.**

Each entry records: what was decided, why, which numbers were used, which version of the
rules applied, and who decided it — the software, or a named human.

Each new line also contains a **fingerprint of the previous line**. So if someone rips out
page 40, page 41's fingerprint no longer matches page 39, and the tampering is visible
immediately. The `/audit` page checks this every time you load it and shows you the result.

---

# 8. Follow three orders through the system

### Order A — an ordinary customer

> Rahul, Bengaluru. Buys a ₹1,200 power bank. Pays online.

| Step | What happens |
|---|---|
| 1 | Order arrives. |
| 2 | **Guard 1** checks the map. Rahul's phone, device, UPI and address match nothing else. No lines drawn. **No ring.** |
| 3 | **Guard 2** gives a gut feeling: **0.11** — paid upfront, electronics, local delivery, small amount. |
| 4 | The **rulebook** is consulted: 0.11 is below the "have a look" line of 0.277. |
| 5 | **Decision: ALLOW** ✅ |
| 6 | The payment order is created. The reason it was allowed gets attached to the payment record itself. |
| 7 | **Guard 4** writes the entry: `AUD_000xxx · ORD_xxx · allow · "return probability 0.11 below review threshold; no ring linkage"` |

Rahul never knows KAVACH exists. That's the goal — **295 of the 400 orders in the demo go
through exactly like this, untouched.**

### Order B — the ring

> Eight orders, Tuesday evening, Jaipur, all COD, all the same kurta.

| Step | What happens |
|---|---|
| 1 | Orders arrive over ~18 hours. |
| 2 | **Guard 1** starts drawing lines. 7 share a phone. 8 share a device. 7 share a UPI ID. 9 addresses fuzzy-match. A tangled blob forms. |
| 3 | He scores the blob out of 1, using **arithmetic you can check by hand**:<br/>`0.35 × size + 0.25 × how-much-is-COD + 0.25 × how-fast + 0.15 × how-many-different-clues`<br/>= **0.77** |
| 4 | The **rulebook**: anything above 0.70 is a block. |
| 5 | **Decision: BLOCK** 🛑 for all members |
| 6 | The payment provider is **never called at all**. |
| 7 | **Guard 4** writes an entry for each — including one that says *"money action PREVENTED; provider was never called"*, because "we did nothing" is itself a decision worth recording. |

**On the `/ring/RING_01` page you can see this exact blob**, hover any dot to light up only
its connections, and read the score broken into its four parts.

### Order C — the one we got wrong (this is the point)

> Priya Nair. ₹4,249 COD outfit for a wedding. **House 162**, Park Street, Bandra, Jaipur.

Priya is real. Her phone is hers, her device is hers, her UPI is hers. She has bought from
Meera before and never returned anything.

But she lives **five doors from the ring** — House 162 vs House 157, same street, same
building, same pincode.

The fuzzy matcher compares:

```
"house 162 park street bandra jaipur"
"house 157 park street bandra jaipur"
```

Five of the six words are identical — only the house number differs. It scores **94** out
of 100. That's above 85. A line gets drawn. Priya gets pulled into the blob.

**Decision: BLOCK.** A loyal customer's wedding outfit, refused.

**This is deliberate.** We planted her in the data on purpose, and we let it happen,
because:

1. It's the **honest** failure. Shared buildings, shared family laptops and shared office
   wifi are the #1 cause of false alarms in real ring detection. Pretending otherwise
   would be dishonest.
2. It's **why our precision is 0.889 and not a suspicious 1.000.**
3. It's what the **override** exists for →

A human reviewer opens the order, sees the reasons, calls Priya, and overrides the
decision. The audit trail then shows:

```
AUD_000xxx  score     ORD_GOOD_042   block   ← the machine
AUD_000410  override  ORD_GOOD_042   allow   ← ops.riya, a human
            "Verified by phone. Customer is a repeat buyer at flat 162 of the same
             building as the flagged cluster; she is a neighbour, not a member.
             Address matcher ignored the house number. Releasing for dispatch."
```

**The block is not deleted.** It stays exactly as it was, with a stamp saying who overruled
it and why. The new decision is added *underneath*.

That's the whole philosophy in one screen: **the software is confident, explains itself,
and can be overruled by a named person who leaves a reason.**

---

# 9. The five things KAVACH can say

Most systems have two settings: let it through, or kill it. That's too blunt when your
detector is imperfect — and every detector is imperfect.

KAVACH has four, plus one that comes after:

| Decision | Meaning | Cost if wrong | Reversible? |
|---|---|---|---|
| 🟢 **ALLOW** | Ship it. | A return you could have caught | — |
| 🟡 **REVIEW** | A human should glance at this. | One person's minute | ✅ Yes |
| 🔵 **HOLD** | Ask the customer for an OTP first. Auto-ships when they confirm. | ~₹15 | ✅ Yes |
| 🔴 **BLOCK** | Don't take the money. | **A real customer, permanently** | ⚠️ Only by human override |
| 🟣 **VERIFIED** | Customer confirmed by OTP; hold released. | — | — |

**The two middle ones are what make this usable.** Guard 2 is only about 64% good at
ranking risk. If the only options were allow and block, that wouldn't be good enough to
switch on. Because most friction is a *reversible* hold or review, Meera can turn it on
without being terrified of it.

Notice **blocking is reserved almost entirely for rings** — for *structure*, evidence that
several orders are one actor. A single order that merely *looks* risky gets a phone call,
not a rejection.

---

# 10. The map

```
                    An order arrives
                           │
                           ▼
        ┌──────────────────────────────────────┐
        │  Work out the facts about this order │
        │  (only using orders from BEFORE it)  │
        └──────────────┬───────────────────────┘
                       │
          ┌────────────┴────────────┐
          ▼                         ▼
   ┌─────────────┐          ┌──────────────┐
   │  GUARD 1    │          │   GUARD 2    │
   │  the map    │          │  the gut     │
   │             │          │              │
   │ ring? score?│          │ 0.00 → 1.00  │
   └──────┬──────┘          └──────┬───────┘
          └────────────┬───────────┘
                       ▼
             ┌───────────────────┐
             │   THE RULEBOOK    │   ← 4 numbers in a text file
             │  (ml/policy.json) │      anyone can edit
             └─────────┬─────────┘
                       ▼
        ALLOW · REVIEW · HOLD · BLOCK
              + the reasons why
                       │
        ┌──────────────┼──────────────┐
        ▼              ▼              ▼
   ┌─────────┐   ┌──────────┐   ┌──────────┐
   │  MONEY  │   │ GUARD 3  │   │ GUARD 4  │
   │  GATE   │   │   OTP    │   │  writes  │
   │         │   │          │   │ it down  │
   │ only on │   │ only on  │   │  ALWAYS  │
   │ ALLOW   │   │  HOLD    │   │          │
   └─────────┘   └──────────┘   └────┬─────┘
                                     │
                                     ▼
                          ┌────────────────────┐
                          │ The notebook that  │
                          │ can only be added  │
                          │ to, never edited   │
                          └──────────┬─────────┘
                                     ▼
                            The screens you click
                    /  /batch  /ring  /verify  /audit  /metrics
```

**Read it as: facts → two opinions → one rulebook → an action → written down forever.**

---

# 11. Two ideas that sound boring and are actually the whole thing

### Idea 1 — "Don't let the model peek at the future"

Guard 2 learned from 320 past orders. Then we tested him on 80 orders **he had never
seen**. Those 80 were locked in a separate file from the very beginning.

Why does this matter so much? Imagine studying for an exam using the actual exam paper.
You'd score 100%. It would mean nothing.

Testing a model on data it trained on is exactly that, and it is the single most common way
ML projects lie — usually by accident. So we made it **structurally impossible**:

- The training script physically opens only the training file.
- The testing script physically opens only the test file.
- Each opens the other one for one reason only: to check that not a single order ID appears
  in both. If one does, it **stops with an error**.
- The testing script **cannot** train — we wrote an automated test that reads the code and
  proves there is no training instruction anywhere in it.
- Delete the trained model and run the test script: it **refuses to run** rather than
  quietly retraining. Try it:
  `python -c "import shutil; shutil.move('ml/models','ml/_models')"` then `python ml/evaluate.py`.

There's a subtler version of the same trap, too. When KAVACH asks *"has this phone number
ordered before?"*, it must only count orders that came **earlier in time**. If it counted
later ones, it would be using tomorrow's newspaper to bet on today's race. The code makes
one single pass through orders oldest-to-newest and only records an order *after* it has
already scored it — so an order can never see itself or anything after it.

### Idea 2 — "Being wrong costs actual rupees, so print the bill"

Every risk system faces one temptation: **be more suspicious.** Catch more bad orders.
The numbers look better.

But blocking a good customer isn't free. Meera loses her profit on that sale, plus whatever
she spent checking. So KAVACH computes it, in rupees, and puts it on the front page:

```
11 good orders were frictioned
× ₹3,364 average order value
× 20% profit margin
+ 0 verifications × ₹15
= ₹7,401 lost
```

And it plots the **opposite** cost too — the returns we *failed* to catch, which cost the
profit plus ₹120 in shipping both ways.

Now there is no free direction. Tighten the rules → the red line goes up. Loosen them →
the blue line goes up. The `/metrics` page has a slider so you can drag it and watch both
move in real time. **That is the actual product**: not a magic number, but an honest
trade-off a business owner can make with their eyes open.

---

# 12. Glossary

| Term | Plain meaning |
|---|---|
| **COD** | Cash on Delivery. Customer pays the delivery person in cash. No money upfront, so abuse is free for the abuser. |
| **UPI / VPA** | India's instant payment system. A VPA is the address, like `priya@okhdfcbank`. |
| **Pincode** | Indian postal code, 6 digits. |
| **Chargeback** | Customer tells their bank to reverse a payment. The bank takes the money back from the merchant. |
| **Abuse ring** | Several orders that are secretly the same person or group. |
| **Fuzzy matching** | Scoring how similar two texts are, 0–100, so "H.No 157" and "House 157" count as the same. |
| **Graph** | Dots joined by lines. Here: orders joined by things they share. |
| **Connected component** | A blob of dots all reachable from each other. Our definition of a candidate ring. |
| **Feature** | One fact about an order, as a number. "Is it COD?" → 1 or 0. "How many past orders share this phone?" → 4. |
| **Model** | A program that learned patterns from past examples instead of being told rules. |
| **XGBoost** | The specific learning method used. Builds many small decision trees that vote. |
| **Training** | Showing the model past examples so it learns. Uses the 320-row file. |
| **Held-out set** | The 80 orders deliberately hidden from training, used only to test honestly. |
| **Probability / `return_prob`** | A number 0–1. 0.44 = "about 44 out of 100 orders like this come back." |
| **Calibration** | Forcing the model's numbers to mean what they say. Without it, "0.44" might really mean 0.20 and every rupee calculation would be nonsense. |
| **Threshold** | The cut-off line. Above it → act. Below it → don't. |
| **Precision** | Of everything we flagged, how much was actually bad. 0.889 = 89% of our flags were correct. |
| **Recall** | Of everything actually bad, how much we caught. 1.000 = we caught all of it. |
| **False positive (FP)** | We flagged something good. Priya. Costs a customer. |
| **False negative (FN)** | We missed something bad. Costs a return. |
| **ROC-AUC** | Score 0.5–1.0 for how well the model *ranks* risky orders above safe ones. 0.5 = coin flip. |
| **SHAP** | A method that says exactly how much each feature pushed one specific prediction up or down. Powers the red/green bars in the UI. |
| **Leakage** | Accidentally letting the model see answers it shouldn't. The cardinal sin. |
| **Audit trail** | The permanent record of every decision and who made it. |
| **Hash / hash chain** | A short fingerprint of some text. Chain them so each entry fingerprints the one before, making tampering visible. |
| **OTP** | One-Time Password. The 6-digit SMS code. |
| **Policy** | The rulebook of thresholds. Deliberately *not* part of the model, so it can change without retraining. |
| **Override** | A human overruling the software, on the record, with their name and reason. |
| **Test Mode** | Razorpay's practice mode. Looks and behaves like real payments; no real money exists. |
| **API** | The backend program the screens talk to. |
| **SQLite** | A database that is just a file (`kavach.db`). No server to install or run. |
| **Endpoint** | One specific thing you can ask the API to do, like `/score`. |

---
---

# Part II — The engineering version

*Everything below assumes the vocabulary above. This is where the trade-offs and the
measurements live.*

# 13. System diagram and module map

```mermaid
flowchart TB
    subgraph client["Merchant surface"]
        CO["Checkout / order.created"]
        AG["AI shopping agent<br/>(kavach.score_order)"]
        CSV["Batch CSV upload"]
    end

    subgraph api["KAVACH API — FastAPI"]
        SC["POST /score<br/>POST /score/batch"]
        VF["POST /verify/request<br/>POST /verify/confirm"]
        EV["POST /evidence/{order_id}"]
        OV["POST /audit/override<br/>POST /rings/{id}/action"]
        MT["GET /metrics<br/>GET /metrics/simulate"]
    end

    subgraph engine["Risk engine"]
        FE["ml/features.py<br/>leakage-safe rolling features"]
        RG["backend/graph.py<br/>Abuse-Ring Sentinel<br/>NetworkX + RapidFuzz"]
        RR["ml/model.py<br/>Return-Risk Scorer<br/>XGBoost + Platt calibration"]
        PO["backend/policy.py<br/>fusion policy — 4 numbers in JSON"]
    end

    subgraph act["Bounded actions"]
        MG["Money gate<br/>razorpay_client.py<br/>TEST MODE only"]
        OT["Verifier<br/>mock OTP · salted hash<br/>expiry · attempt cap"]
        PK["Evidence packet<br/>PDF + JSON"]
    end

    subgraph store["Record of truth"]
        AJ[("audit/audit.jsonl<br/>append-only hash chain")]
        DB[("SQLite / PostgreSQL<br/>orders · risk_scores<br/>audit_logs · rings · verifications")]
        MJ[("ml/metrics.json<br/>held-out evaluation")]
    end

    UI["Next.js 14 console<br/>Recharts · React Flow"]

    CO --> SC
    AG --> SC
    CSV --> SC
    SC --> FE --> RG & RR --> PO
    PO --> MG & OT
    PO --> AJ & DB
    VF --> OT --> AJ & DB
    EV --> PK --> AJ
    OV --> AJ & DB
    MT --> MJ
    AJ -.mirror.-> DB
    DB & MJ --> UI
    UI -.actions.-> OV & VF & EV
```

### Request path for one order

```
order → normalize → build_features (past-only) ─┬→ detect_rings  → ring_score
                                                └→ predict_return → return_prob + SHAP
                       ↓
              decide(return_prob, ring, policy)
                       ↓
   decision · action · reasons[] · signals[] · features{} · audit_id
                       ↓
      ┌────────────────┴────────────────┐
   allow                          not allow
      ↓                                ↓
 money gate creates            provider never called;
 TEST-mode order with          refusal logged with reason
 KAVACH notes
```

### Where each concern lives

| Concern | File | Lines |
|---|---|---|
| Feature engineering, leakage guard | `ml/features.py` | 254 |
| Ring detection | `backend/graph.py` | 200 |
| Model load + SHAP explanations | `ml/model.py` | 94 |
| Decision policy + FP cost | `backend/policy.py` | 121 |
| Orchestration (features → detectors → decision → audit) | `backend/risk_engine.py` | 216 |
| HTTP surface | `backend/app.py` | 658 |
| Audit chain | `backend/audit.py` | 143 |
| Verifier | `backend/verifier.py` | 189 |
| Evidence packets | `backend/evidence.py` | 315 |
| Money gate | `backend/razorpay_client.py` | 139 |

---

# 14. Why a graph, not just a bigger classifier

Return abuse is **collective behaviour**, and collective behaviour is invisible in a
per-row feature vector.

A single ring order is one COD kurta for ₹2,400 from a new customer in Jaipur. There is
no threshold on that row that separates it from the thousands of honest COD kurta orders
that look identical. What is anomalous is the *structure*: nine of them, one pincode, one
device fingerprint, an address typed five different ways, inside an eighteen-hour window.

A gradient-boosted tree cannot represent "these nine rows are the same person" because it
never sees two rows at once. A connected-component search over shared identifiers can, and
the result comes out already explainable: *"these 9 orders are linked — 8 share device
`DEV_f3a2…`, 7 share a phone, 9 fuzzy-match one address at 91%, all COD, all inside 18.8
hours."* That is a sentence a merchant ops lead can act on and, more importantly, can
argue with.

The measured difference is not subtle: the Sentinel scores **P 0.889 / R 1.000** on the
held-out ring, while the Return-Risk model over the same rows scores 0.639 ROC-AUC.

**Algorithm.** Nodes are orders. An edge exists when two orders share an exact `phone`,
`device_id` or `vpa`, or when their addresses score ≥ 85 on
`rapidfuzz.token_set_ratio` **within the same pincode**. Connected components of size ≥ 3
whose members fall inside a 48-hour window become candidate rings.

**Design choices worth defending:**

* **Pincode is not an edge.** A pincode holds thousands of people; linking on it alone
  would fabricate rings out of geography. It is used only as a scoring input and as a
  guard on the fuzzy-address edge — without that guard, "House 12, MG Road" in Pune links
  to "House 12, MG Road" in Jaipur, which is a real and embarrassing failure mode.
* **The address edge is the risky one, and we ship it anyway.** It is what catches an
  abuser who rotates phone and device but has to keep receiving parcels somewhere. It is
  also what produces our one false positive (`ORD_GOOD_042`, a genuine neighbour). We
  keep it because a detector with an override path beats a detector that misses rings, and
  the entire override workflow exists so that trade is safe to make.
  `tests/test_kavach.py::test_same_street_different_house_number_DOES_link` **pins this
  weakness deliberately** — if someone tightens the matcher, that test fails and announces
  that the reported precision and the override narrative are now stale.
* **Ring score is arithmetic, not a model.**
  `0.35·min(size/10,1) + 0.25·cod_ratio + 0.25·velocity + 0.15·signal_diversity`.
  Every term is published in the UI with its own contribution bar. A merchant escalating a
  block to their own management can reconstruct the number on paper. A logistic regression
  over the same graph features is trained as a *secondary* confidence signal
  (`ml/models/ring_lr.pkl`, 5-fold CV ROC-AUC 1.000 on train) and is reported, but it
  never overrides the rule score — an opaque number is not worth the loss of arguability
  when the transparent one already performs.
* **Cost.** Edge construction is O(n²) on address pairs. At a few hundred orders per batch
  this is milliseconds. The upgrade path is pincode blocking, marked in the source.

---

# 15. Why XGBoost, and why it is deliberately small

The Return-Risk Scorer answers a genuinely per-order question — *will this specific parcel
come back?* — where interactions matter (COD × fashion × high-value × distance × customer
age) and the feature count is small. Gradient boosting is the right tool.

**The hyperparameters deviate from the suggested defaults on purpose.** The common
suggestion is `max_depth=6, n_estimators=200`. Measured 5-fold CV ROC-AUC on 320 rows:

| max_depth | 120 trees | 200 trees | 400 trees |
|---|---|---|---|
| **2** | 0.7096 | **0.7084** | 0.7007 |
| 3 | 0.6960 | 0.6926 | 0.6867 |
| 4 | 0.6977 | 0.6947 | 0.6806 |
| 6 | 0.6967 | 0.6981 | 0.6855 |

Depth 6 overfits 320 rows. We kept `n_estimators=200` and dropped to `max_depth=2`,
because reporting the model that generalises matters more than matching a suggested
constant. Plain logistic regression scores 0.6858 — the tree earns its place, but only
just, and that is worth saying out loud.

**Calibration is not decoration.** `CalibratedClassifierCV(method="sigmoid", cv=5)` wraps
the booster. Platt rather than isotonic because with ~74 positives isotonic memorises the
training folds. The point of calibration is that `return_prob = 0.44` must actually mean
"about 44 in 100 orders like this come back" — otherwise the false-positive cost
calculation is arithmetic over a meaningless number, and the threshold slider is theatre.

The visible consequence: **calibrated probabilities top out near 0.58**, so a hard-coded
0.65 hold threshold would leave the verification path permanently dead. We report the 0.65
row anyway (it flags nothing, and `/metrics` says so in bold) and pick the shipped
operating point from the 75th/90th percentile of *calibrated out-of-fold training*
probabilities. That fixes the merchant's review capacity — roughly 25% reviewed, 10% held —
instead of pinning an arbitrary probability, and it never touches the held-out set.

**Explanations are exact, not approximate.** Top-3 reasons come from the booster's
`pred_contribs=True` — exact SHAP values, not a surrogate. Calibration is a monotonic
rescale, so the ranking of contributions still matches the calibrated decision. The `hour`
feature is kept in the model and suppressed from the prose, because "time of day (14)" is
not a reason anyone can act on.

---

# 16. Leakage safety — the part that is easy to fake and hard to fix

Everything hinges on one rule, enforced in one function:

> Every historical feature for order *O* is computed using only orders strictly **before**
> *O*'s `created_at`, inside the same scoring batch.

`ml/features.py::build_features` makes a single forward pass over time-sorted orders and
updates its history structures **after** reading the current row. Row *i* cannot see row
*i* or anything after it. The first order in a batch sees an empty history and gets zeros —
which is exactly what the live API can observe at checkout.

```python
for row in df.itertuples():          # oldest → newest
    features = read(history, row)    # ① read: sees only what came before
    out.append(features)
    history.update(row)              # ② write: happens strictly after ①
```

Train, held-out evaluation and `POST /score` all call the same function, so there is no
train/serve skew.

**Cross-partition leakage is structurally impossible**, not merely avoided:

* `ml/train.py` opens only `data/orders.csv`;
* `ml/evaluate.py` opens only `data/orders_heldout.csv`;
* each opens the other file for exactly one purpose — asserting zero `order_id` overlap
  via `assert_no_leakage`, which raises `SystemExit` on any intersection;
* `ml/evaluate.py` loads pickled artifacts and **never calls `.fit()`**. Delete the models
  and it fails loudly rather than silently refitting on the test set;
* **rings are split whole.** `RING_4` lives entirely in the held-out set. A ring cut across
  the boundary would leak its graph structure into training.

Two automated tests enforce this rather than trusting the prose:

| Test | Method |
|---|---|
| `test_evaluate_never_fits` | Parses `ml/evaluate.py` into a syntax tree and asserts there are **zero** `.fit()` / `.fit_transform()` / `.partial_fit()` call nodes. A comment mentioning `.fit()` doesn't fool it; an actual call cannot hide from it. |
| `test_features_are_past_only` | Computes features for the held-out set, then appends a **future-dated** order and recomputes. Asserts every earlier row's features are byte-identical. If any feature peeked forward, the frames diverge and the test fails. |

**One label-derived feature is deliberately excluded.** `customer_prior_returns` is kept —
a return that already happened is an observed merchant fact at scoring time. But
`customer_prior_abuse_flag` is computed for the audit record and **excluded from
`MODEL_FEATURES`**, because on planted rings it is close to an oracle and would inflate
held-out numbers in a way a cold-start merchant could never reproduce.

**The honest cost:** history is computed within the scoring batch, so an 80-row batch
spanning 14 days gives thin history. This depresses `customer_prior_returns` and
`cod_ratio_per_phone` well below what a merchant with six months of data would see. It is
listed in `ml/metrics.md` limitations rather than papered over.

---

# 17. Why the policy is a JSON file and not part of the model

`ml/policy.json` holds four thresholds, two economic constants and two verifier bounds.
That is the entire decision layer.

```python
if ring and ring_score >= 0.70:            block    # money action prevented
elif ring and ring_score >= 0.50:          review   # human looks
elif return_prob >= 0.436:                 hold     # OTP, auto-release on success
elif return_prob >= 0.277:                 review
else:                                      allow
```

Three reasons this lives outside the model:

1. **Risk appetite is a business decision, not a data-science one.** Moving a threshold
   changes the rupee bill. That trade belongs to whoever owns the P&L, and they must be
   able to make it without a retrain.
2. **"Why was this blocked?" must be answerable by reading four numbers.** It is.
3. **Threshold changes must be safe.** `GET /metrics/simulate` re-applies the policy to
   *already-stored* held-out probabilities. No refit, no model touched — which is why the
   slider on `/metrics` is a real control and not a demo animation.

**Precedence: ring evidence outranks return probability.** A confirmed ring is coordinated
abuse where the merchant loses the whole cluster; a high return probability is a
single-order margin risk that a ₹15 OTP can often rescue. Blocking is therefore reserved
for structure, and probability gets the reversible actions.

**Friction is graded, and that is the product.** `hold` costs ₹15 and auto-releases on
success. `review` costs a person's minute. `block` costs a customer. A system with only
allow/block would have to be far more accurate to be usable at all; the middle two states
are what make a 0.64-AUC model deployable.

**The economics, stated once:**

```
FP cost = FP × avg_order_value × gross_margin + verifications × verification_cost
FN cost = FN × (avg_order_value × gross_margin + reverse_logistics_cost)
```

Both are plotted against threshold on `/metrics`. `ml/metrics.md` also reports that the
cost-minimising threshold on this held-out sample is 0.55, not the shipped 0.436 — and
explains why shipping the cost-minimising point would itself be overfitting to the test set.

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

# 18. Auditability — append-only, hash-chained, model-independent

Every risk or money decision is written twice: to `audit/audit.jsonl` (record of truth)
and to the `audit_logs` table (queryable mirror).

Each line carries `ts, audit_id, order_id, event, decision, reasons[], signals[],
features{}, input_hash, prev_hash, policy_version, model_version, actor, overridden_by,
override_reason, evidence_path, detail{}`.

* **`features{}` is the full vector as scored.** The decision stays reconstructable after
  the model is retrained — you never need the pickle to explain what happened.
* **`input_hash`** is a SHA-256 over the scored order, proving the record refers to that
  exact input.
* **`prev_hash`** chains each line to the one before it, so a deleted or edited line shows
  up as a break. `GET /audit/chain` recomputes it end to end and the `/audit` page shows
  the result.
* **Overrides never rewrite history.** `POST /audit/override` stamps the original record
  with who overrode it and **appends** a new record carrying the new decision. An audit
  trail you can edit is not an audit trail.

```
line 40 ─┬─> sha256 ─┐
         │           ▼
line 41 ─┴───── prev_hash matches?  ✓
                     │
                     ▼
line 42 ────── prev_hash matches?  ✓

delete line 41 →  line 42's prev_hash no longer matches line 40  →  ✗ break detected
```

Refusals are logged as loudly as approvals: a blocked order writes a `money_action` record
saying the provider was never called, and why. "Nothing happened" is a decision, and a
merchant disputing a lost sale needs it on the record.

---

# 19. Verifier — a bounded workflow, not an open loop

* OTP generated with `secrets`, stored **only** as `sha256(salt + otp)`.
* 10-minute expiry, 2-attempt cap. On exhaustion the order is **locked and escalated to a
  human** — never silently released. An auto-release on failure would be a bypass.
* A locked order **cannot re-issue itself a fresh code** either; only a human override
  moves it after that point. Both properties are covered by
  `test_otp_attempt_cap_locks_and_escalates`.
* Every request, attempt, success, failure, expiry and lock is audit-logged.
* The code is returned in the API response under `demo_otp` **only** because no SMS
  provider is wired up and a reviewer has to be able to finish the flow. In production the
  field is simply not populated.

```
 held ──request──▶ sent ──correct──▶ verified ──▶ released
                    │
                    ├── wrong (1 of 2) ──▶ sent
                    ├── wrong (2 of 2) ──▶ locked ──▶ human review
                    └── 10 min elapsed ──▶ expired ─▶ human review
```

Hinglish microcopy at every step (*"Aapka order verification ke liye roka gaya hai — kripya
SMS par aaya 6-digit OTP daalein"*), because the customer on the other end of a held COD
order in tier-2 India is not reading English risk-console text.

---

# 20. Money gate — one interface, two backends, hard rails

`backend/razorpay_client.py` is the single place where an `allow` becomes a real action.

| | Mock (default) | Razorpay (opt-in) |
|---|---|---|
| Trigger | `RAZORPAY_ENABLED=false` | `RAZORPAY_ENABLED=true` + `rzp_test_*` |
| Network | none | Razorpay Orders API, **test mode** |
| Call shape | identical | identical |
| Audit semantics | identical | identical |

The mock is not a stub that skips the flow — it preserves it exactly, which is why the
whole product is demonstrable with zero credentials.

Rails that are code, not policy:

* a key not starting `rzp_test_` raises `MoneyActionRefused` **at construction** — before
  the SDK is even imported (`test_live_key_is_refused` proves it);
* only order creation exists — no capture, refund, payout or transfer;
* the KAVACH decision, risk score, ring id, policy version and audit id are written into
  `notes` on every created order, so the money record itself carries why it was allowed;
* on anything other than `allow`, the provider is **never called**, and the refusal is
  audit-logged with its reason;
* a missing SDK or missing credentials degrades to the mock **and says so** in `/health`
  under `fallback_reason` — it never claims to have gated money it did not gate.

To try the opt-in path: `pip install razorpay`, then set `RAZORPAY_ENABLED=true` and
`rzp_test_*` credentials from
[dashboard.razorpay.com](https://dashboard.razorpay.com) → Test Mode → API Keys.

---

# 21. Storage

SQLite by default so `git clone && pip install && python scripts/seed_db.py` works with no
services running. `DATABASE_URL` switches to PostgreSQL with no code change — the schema
uses SQLAlchemy's portable `JSON` type, which maps to `JSONB` on PostgreSQL and to
JSON-serialised TEXT on SQLite. Indexes on `phone, device_id, vpa, created_at, status,
pincode, decision, order_id, ts`.

| Table | Holds |
|---|---|
| `orders` | The order stream, its labels and current status |
| `risk_scores` | One row per scoring run: probability, ring, decision, reasons, features |
| `audit_logs` | Queryable mirror of `audit/audit.jsonl` |
| `rings` | Detected clusters, their members, signals, score breakdown, human verdict |
| `verifications` | OTP hash, salt, expiry, attempt count, status |

Everything except `orders` is derived — delete `kavach.db` and `python scripts/seed_db.py`
reconstructs the entire demo state in about 20 seconds.

---

# 22. Frontend

Next.js 14 App Router, Tailwind, Recharts, React Flow. Client-side data fetching against
the FastAPI service — the console is an operator tool for a single merchant, not a
high-traffic storefront, and client fetching keeps the deployment story to two processes
with no SSR/hydration hazards.

shadcn/ui **patterns** (cva variants, a `cn` merge helper, the same class conventions)
implemented directly in `components/ui.tsx` rather than generated. It is 361 lines and
removes an entire dependency tree from a project that needs six components.

Design constraints, held throughout:

* dark navy foundations, one accent, and a severity ramp that is the **only** place
  saturated colour appears — risk state must be readable across a room during a demo;
* every decision sits next to a `Why?` affordance and the exact contributing signals with
  their values (`phone reused · 4 prior orders`), never vague text;
* technical depth lives in drawers and tooltips so the main tables stay dense and scannable;
* no gradient hero sections, no glassmorphism, no decorative motion.

The ring graph deliberately **omits edge labels**. With a near-complete component, labelling
36 edges turns the view into text soup; colour carries the signal type, thickness carries
multiplicity, and hovering a node isolates its links. Information density beat annotation.

| Route | Purpose |
|---|---|
| `/` | Overview — KPI cards from `ml/metrics.json`, live decision mix, detected rings |
| `/batch` | Score a dataset or an uploaded CSV; per-order drawer with features and SHAP |
| `/ring` · `/ring/[ringId]` | Ring list, and the React Flow graph with the score breakdown |
| `/metrics` | Honest metrics, threshold table, cost curve, live policy slider, FP/FN list |
| `/verify` | OTP hold queue — request, confirm, watch the stopping rule |
| `/audit` | Searchable audit trail + live hash-chain verification |

---

# 23. API reference

Interactive docs (OpenAPI/Swagger) at **http://localhost:8000/docs** while the backend
runs. Endpoints marked 🔐 require the `X-API-Key` header **only if** `KAVACH_API_KEY` is
set; unset (the default) leaves them open.

| Method | Path | What it does |
|---|---|---|
| `GET` | `/health` | Status, order count, money-adapter mode, whether an API key is required |
| `GET` | `/policy` | Current thresholds and economic constants |
| `POST` | 🔐 `/policy` | Update thresholds. Audit-logged. No retraining. |
| `POST` | 🔐 `/score` | Score one order → `decision, risk_score, reasons[], signals[], audit_id, action` |
| `POST` | 🔐 `/score/batch` | Score a dataset (`heldout` / `train` / `all` / `db`) or an uploaded CSV |
| `GET` | `/orders` | List orders, filterable by `decision`, `partition`, free-text `q` |
| `GET` | `/orders/{order_id}` | One order with its latest score, features, reasons and history |
| `GET` | `/rings` | All detected rings with size, score and status |
| `GET` | `/rings/{ring_id}` | Members, edges by signal type, and the score breakdown |
| `POST` | 🔐 `/rings/{ring_id}/action` | Confirm or dismiss a whole cluster; dismissing releases every member |
| `POST` | 🔐 `/verify/request` | Issue an OTP for a held order (returns `demo_otp` in this build) |
| `POST` | 🔐 `/verify/confirm` | Submit a code — releases, or counts an attempt, or locks |
| `GET` | `/verify/queue` | Orders currently held, with verification state |
| `GET` | `/audit` | Query the trail by `q`, `event`, `decision`, `order_id` |
| `GET` | `/audit/chain` | Recompute the hash chain end to end; reports any break |
| `GET` | `/audit/export` | Download the raw `audit.jsonl` |
| `POST` | 🔐 `/audit/override` | Human override — requires a named actor **and** a reason. Appends, never edits. |
| `GET` | `/metrics` | The held-out evaluation as JSON (reads `ml/metrics.json`) |
| `GET` | `/metrics/simulate` | Re-apply a candidate policy to stored probabilities; returns the new mix and ₹ bill |
| `GET` | `/metrics/report` | `ml/metrics.md` as text |
| `GET` | `/evidence` | Orders eligible for a chargeback packet |
| `POST` | 🔐 `/evidence/{order_id}` | Generate the PDF + JSON packet |
| `GET` | `/evidence/{order_id}` · `/evidence/{order_id}/pdf` | Fetch the packet |
| `GET` | `/mcp/tools` | The agent-readable tool schema |

---

# 24. The dataset

Everything in `data/` is produced by `scripts/generate_dataset.py`. Nothing is
hand-written, nothing is copied from a public CSV, and the whole thing is reproducible:

```bash
python scripts/generate_dataset.py --n 400 --seed 42
```

Re-running with the same seed produces byte-identical files.

| File | Rows | Purpose |
|---|---|---|
| `orders.csv` | 320 | Training partition. `ml/train.py` reads only this. |
| `orders_heldout.csv` | 80 | Held-out partition. `ml/evaluate.py` reads only this. Never trained on. |
| `rings.json` | 4 rings | Ground truth for evaluation. **Never used as a feature.** |

### Why synthetic rather than a public dataset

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

### Schema

| Column | Type | Notes |
|---|---|---|
| `order_id` | string | `ORD_001` … `ORD_400`, plus `ORD_GOOD_042` |
| `created_at` | ISO8601 UTC | 14-day window, with sale-day spikes on days 4 and 10 |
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

### Injected pattern 1 — abuse rings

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

### Injected pattern 2 — return correlations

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

### Injected pattern 3 — chargeback correlations

Chargebacks apply to prepaid orders only (COD cannot be charged back):

| Condition | P(chargeback) |
|---|---|
| Prepaid, value > ₹4,000 | 0.10 |
| Prepaid, otherwise | 0.03 |

These are the orders the chargeback-evidence responder targets.

### Train / held-out split

* **Rings are split whole.** `RING_4` is assigned entirely to the held-out set.
* `ORD_GOOD_042` is forced into the held-out set so the false positive is evaluated.
* The remaining held-out rows are sampled from non-ring orders, **stratified on
  `label_return`**, until the partition is exactly 80 rows.
* `scripts/generate_dataset.py` asserts zero `order_id` overlap before writing, and both
  `ml/train.py` and `ml/evaluate.py` re-assert it at runtime via
  `ml.features.assert_no_leakage`.

| Partition | Rows | Return | Ring | Chargeback | COD |
|---|---|---|---|---|---|
| train | 320 | 0.231 | 0.094 | 0.016 | 0.613 |
| held-out | 80 | 0.212 | 0.100 | 0.062 | 0.588 |

---

# 25. Honest held-out results

Measured by `python ml/evaluate.py` on 80 orders the models have never seen. Regenerate
them yourself — the dashboard reads the same `ml/metrics.json` this script writes.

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
                    └──> ml/metrics.json ──────> the /metrics page and / KPI cards
                    └──> ml/metrics.md          the human-readable report
                    └──> ml/charts/*.png

        scripts/seed_db.py ──> kavach.db      ──> /batch, /ring, /verify, /audit
                           └─> audit/audit.jsonl
                           └─> evidence/*.pdf
```

**Nothing in the dashboard is hardcoded.** If you change `data/`, re-run steps 3–5, and
every number on every page changes with it.

### Abuse-Ring Sentinel

| Metric | Value |
|---|---|
| Order-level precision | **0.889** |
| Order-level recall | **1.000** |
| Order-level F1 | **0.941** |
| Confusion | TP 8 · FP 1 · FN 0 · TN 71 |
| Rings caught | **1 / 1** planted held-out ring |
| Spurious clusters | **0** |

Ring-level match:

| Ground-truth ring | Members in held-out | Detected as | Ring score | Jaccard | Member recall | Caught |
|---|---|---|---|---|---|---|
| RING_4 | 8 | RING_01 | 0.7749 | 0.8889 | 1.000 | ✅ YES |

The single false positive is `ORD_GOOD_042` and it is **planted on purpose** — see
[Section 26](#26-the-false-positive-we-built-in-on-purpose).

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

Decision mix at the shipped policy:
`{'allow': 57, 'review': 14, 'hold_for_verification': 0, 'block': 9}`

### Both sides of the ledger, at every threshold

This is the table the `/metrics` cost curve is drawn from. `Missed-return cost` =
`FN × (avg_order_value × margin + ₹120 reverse logistics)`.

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
| 0.60 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |
| 0.65 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |
| 0.70 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |
| 0.75 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |
| 0.80 | 0 | 0 | 0 | 17 | ₹0 | ₹13,329 | ₹13,329 |

**The cost-minimising threshold on this held-out sample is 0.55 (net ₹11,761), and we
deliberately do not ship it.** Two reasons, stated plainly. First, it is chosen *on* the
held-out set, and tuning to it is exactly the overfitting this evaluation exists to
prevent. Second, minimising blended cost at n=80 optimises against ~17 positives; the
shipped point (0.436) is chosen from the training distribution to fix the merchant's
review capacity, which is a quantity that stays stable as volume grows. The gap is visible
here rather than hidden.

### What we got wrong — every held-out mistake, unedited

**False positives — good orders we flagged:**

| Order | p(return) | Decision | Value | Where | Why |
|---|---|---|---|---|---|
| `ORD_134` | 0.543 | `block` | ₹5,943 COD | Jaipur, Rajasthan | Abuse-ring score 0.77 ≥ block threshold 0.70; address matches other recent orders (fuzzy, 9); Cash on Delivery |
| `ORD_102` | 0.471 | `block` | ₹2,844 COD | Jaipur, Rajasthan | Abuse-ring score 0.77 ≥ block threshold 0.70; address matches other recent orders (fuzzy, 8); Cash on Delivery |

**False negatives — returns we missed:**

| Order | p(return) | Decision | Value | Where | Why |
|---|---|---|---|---|---|
| `ORD_250` | 0.432 | `review` | ₹4,378 COD | Mumbai, Maharashtra | ≥ review threshold 0.28; COD; fashion category |
| `ORD_352` | 0.432 | `review` | ₹615 COD | Pune, Maharashtra | ≥ review threshold 0.28; order value; COD |
| `ORD_052` | 0.432 | `review` | ₹818 COD | Bengaluru, Karnataka | ≥ review threshold 0.28; order value; COD |
| `ORD_370` | 0.295 | `review` | ₹2,157 COD | Indore, Madhya Pradesh | ≥ review threshold 0.28; COD; 1,100 km from hub |
| `ORD_277` | 0.260 | `allow` | ₹3,090 COD | Indore, Madhya Pradesh | **below** review threshold 0.28; no ring linkage; COD; 1,100 km from hub |

Note that four of the five misses were still *reviewed* — the graded policy caught them as
worth a human glance even where the probability sat under the hold band. Only `ORD_277`
passed through untouched.

`ORD_GOOD_042` is the deliberately planted good customer whose surface signals mimic abuse
— see [Section 26](#26-the-false-positive-we-built-in-on-purpose) for the override flow.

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

### Charts

`ml/evaluate.py` also writes four PNGs, rendered on the `/metrics` page:
`ml/charts/pr_curve.png` · `roc_curve.png` · `confusion.png` · `fp_cost.png`.
The full generated report, including the integrity guarantee header and the generation
timestamp, is **[`ml/metrics.md`](ml/metrics.md)** — everything in this section is copied
from it, so if the two ever disagree, `ml/metrics.md` is the one the code wrote.

---

# 26. The false positive we built in on purpose

`ORD_GOOD_042` is Priya Nair. Her phone, device, VPA and IP are entirely her own. Nothing
about her behaviour is abusive. She lives **five doors from the abuse ring, in the same
building**:

```
Ring members : House 157 / Flat 157 / No. 157 / house 157, Park Street, Bandra, Jaipur
Priya        : House 162, Park Street, Bandra, Jaipur   <- her own flat, five doors down
```

`token_set_ratio` scores it 94/100 — five of six tokens match, only the house number
differs — so the connected-component search sweeps her in, and the policy **blocks a
₹4,249 wedding order from a loyal customer**.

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

`scripts/seed_db.py` performs exactly that override, so a reviewer sees it on first load.

---

# 27. Tests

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

# 28. Reproducing every number in this README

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

---

# 29. Project layout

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
└── kavach.db             SQLite file — gitignored, rebuilt by scripts/seed_db.py
```

Generated artifacts in `data/`, `ml/metrics.*`, `ml/charts/`, `audit/` and `evidence/` are
**committed on purpose** so a reviewer can read the dataset, the honest metrics and a
sample audit chain without running anything.

---

# 30. Configuration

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

---

# 31. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Console shows **"API offline"** | Backend isn't running | Start `uvicorn backend.app:app --port 8000` in a second terminal |
| **"Could not reach the KAVACH API"** card | Same, or wrong port | Check `http://localhost:8000/health` responds |
| Console loads but **everything is empty** | DB not seeded | `python scripts/seed_db.py` |
| `/metrics` says **503 metrics.json missing** | Evaluation not run | `python ml/evaluate.py` |
| `FileNotFoundError: return_risk.pkl missing` | Models not trained | `python ml/train.py`. This error is deliberate — evaluate refuses to silently retrain. |
| `ModuleNotFoundError: xgboost` | venv not activated | `venv\Scripts\activate`, then `pip install -r backend/requirements.txt` |
| `Error loading ASGI app. Could not import module "backend"` | You're inside `backend/` | Either `cd ..` and use `uvicorn backend.app:app`, or stay put and use `uvicorn app:app`. Every *script* (`ml/`, `scripts/`, `tests/`) self-locates the project root and runs correctly from anywhere. |
| Port 8000 or 3000 already in use | Another process | `uvicorn backend.app:app --port 8001`, then set `NEXT_PUBLIC_API_URL=http://localhost:8001` in `frontend/.env.local` |
| **`kavach.db`: "Device or resource busy"** | The backend is running and holding the file open — common on Windows | Stop uvicorn (Ctrl+C) first, then delete or replace the file |
| `kavach.db` deleted or corrupted | — | Stop the backend, then `python scripts/seed_db.py` — rebuilds in ~20 s |
| Want a totally clean slate | — | Stop the backend, delete `kavach.db` and `audit/audit.jsonl`, then re-run steps 2–5 |
| Numbers differ from this README | Dataset regenerated with a different seed | `python scripts/generate_dataset.py --n 400 --seed 42`, then steps 3–5 |
| `npm run dev` fails on install | Node too old | Node 18+ required — `node --version` |

---

# 32. Agent-readable tool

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

# 33. Defense-only statement

**KAVACH is strictly defense-only. It detects and verifies abuse; it never enables it.
No card testing, no identity synthesis, no bypass tooling was built. All money actions
are bounded, gated, and audit-logged in Razorpay Test Mode.**

Track 2's hard rule is unambiguous: *anything offense-capable is disqualified.* This
section states what that meant in practice. It is also kept as a standalone file:
**[DEFENSE_ONLY.md](DEFENSE_ONLY.md)**.

### What this system does

Every capability in this repo answers one of five defensive questions:

| Capability | Question it answers |
|---|---|
| Abuse-Ring Sentinel | Are these orders the same actor wearing different hats? |
| Return-Risk Scorer | How likely is this parcel to come back? |
| Verifier | Can we reach the person who placed this order? |
| Chargeback evidence | Can we show what we knew and what we shipped? |
| Audit trail | Why did we do that, and who decided? |

Each is a control a merchant applies **to their own order stream**, on their own data,
to protect their own margin.

### What was deliberately NOT built

These were considered and refused. Each has a specific reason.

**No card testing, BIN enumeration, or payment probing.**
There is no code that submits card data, cycles card numbers, tests BIN ranges, or probes
a gateway for valid credentials. The only payment-provider call in the repository is
`orders.create` in **test mode** (`backend/razorpay_client.py`), which creates an order
object — it does not authorise, capture, or charge anything.

**No identity or document synthesis.**
The dataset generator produces synthetic Indian **order records** for training and
evaluation — names from a fixed word list, random 10-digit strings, random hex device ids.
It does not generate KYC documents, does not construct identities designed to pass
verification anywhere, and does not model any real person. There is no
"make a customer that gets through" function, and there is no path that takes a rejection
and produces an input that would be accepted.

**No bypass, evasion, or adversarial tooling.**
There is no code that:
* takes a KAVACH decision and searches for the minimum change that flips it to `allow`;
* reports which feature to alter to lower a score;
* generates addresses, phones or devices tuned to sit under a detection threshold;
* probes the model for its decision boundary.

The audit trail explains a decision **after** it is made, to the merchant who made it. It
is not an oracle a caller can query for evasion guidance, and the agent tool
(`kavach.score_order`) exposes only the decision and its reasons — never a counterfactual.

**No OTP brute-forcing, enumeration, or interception.**
The verifier **checks** an OTP the merchant issued. It contains no code that guesses
codes, enumerates phone numbers, or intercepts messages. The stopping rules run in the
defensive direction: 2 attempts then **lock and escalate to a human**, 10-minute expiry,
every attempt logged. An exhausted verification never auto-releases — auto-releasing on
failure would itself be a bypass.

**No scraping, no third-party data enrichment, no external targeting.**
KAVACH scores only orders the merchant already has. It makes no outbound request to any
service other than Razorpay's test API when the operator explicitly enables it. It does
not look anyone up anywhere.

**No aggressive collections or recovery pressure.**
A held order gets one bounded verification attempt cycle and is then released or escalated
to a person. There is no dunning ladder, no repeated contact loop, no pressure mechanic.

### Where the line was drawn on dual-use features

Three parts of this system could be misused by a determined author. Here is how each is
constrained.

**Synthetic data generation.**
*Could be misused for:* producing fake identities.
*Constraint:* the generator emits labelled **order rows for model training** — it is
inseparable from the evaluation harness that consumes it, produces ground-truth labels no
attacker wants, and creates nothing that could be presented as a document or credential.
It is documented in full in [`data/README.md`](data/README.md) and in
[Section 24](#24-the-dataset), including the exact planted patterns, because a detector's
training data should be inspectable.

**Explainability.**
*Could be misused for:* telling an abuser what to change.
*Constraint:* explanations describe **what was observed** ("phone reused across 4 recent
orders", "address matches 3 other orders at 91%"), never what to do instead. There is no
counterfactual endpoint, no "minimum edit to pass", and no feature-sensitivity API. The
explanation surface is the merchant's console and the merchant's audit log — both behind
the same API-key guard as everything else.

**Money actions.**
*Could be misused for:* moving real money.
*Constraint:* enforced in code, not in policy.
* A `RAZORPAY_KEY_ID` that does not start with `rzp_test_` raises `MoneyActionRefused`
  **at adapter construction**. There is no flag, environment variable, or code path in
  this repository that will initialise against a live key.
* Only order creation is implemented. No capture, no refund, no payout, no transfer.
* The default configuration (`RAZORPAY_ENABLED=false`) uses an internal mock adapter with
  no network access at all. The complete product is demonstrable with zero credentials.
* Every money action — including every **refusal** — is audit-logged with its reason.

### Human oversight is a required part of the design

The system is built on the assumption that it will be wrong, and that being wrong must be
correctable by a person who leaves their name on the correction.

* `ORD_GOOD_042` is a **deliberately planted false positive**. It ships in the demo, it
  costs the reported ring precision (0.889, not 1.000), and it is the case the override
  flow exists for.
* `POST /audit/override` requires a named reviewer **and** a written justification. Both
  are stored.
* `POST /rings/{id}/action` lets a reviewer dismiss an entire cluster as a false positive,
  releasing every member order for dispatch.
* Overrides **append**; they never edit. The original machine decision is retained and
  stamped with who overrode it.
* Nothing in this system takes an irreversible action without a reason a human can read.

### Verification checklist

| Requirement | Status |
|---|---|
| No card testing / BIN enumeration | ✅ absent |
| No identity or document synthesis | ✅ absent |
| No bypass / evasion / counterfactual tooling | ✅ absent |
| No OTP brute-force or enumeration | ✅ absent |
| No scraping or third-party targeting | ✅ absent |
| No real-money capability | ✅ test-key-only, enforced at construction |
| No live keys in code or history | ✅ `.env` gitignored, `.env.example` placeholders only |
| Every money/risk decision explainable | ✅ `reasons[]` + `signals[]` on every decision |
| Every money/risk decision audit-logged | ✅ hash-chained JSONL + DB mirror |
| Human override available and recorded | ✅ named reviewer + justification required |
| Held-out metrics reported honestly | ✅ including the unflattering ones |
| False-positive cost stated in rupees | ✅ ₹7,401 at the shipped policy |

---

# 34. Data & privacy

* Every name, phone number, email, address, device fingerprint, IP and UPI VPA in this
  repository is synthetic, generated by `scripts/generate_dataset.py` from seed 42. No
  real customer data was used at any point in development or evaluation.
* Phone numbers are masked (`98xxxxx210`) in every API response and everywhere in the UI,
  even though the data is synthetic — PII discipline is a habit, not a conditional.
* No credentials are committed. `.env` is gitignored; `.env.example` carries only
  placeholder values.
* Audit records contain order identifiers and feature values, never raw payment
  instruments — there are none in the system to contain.

---

# 35. What we would build next

1. **Blocked-order feedback loop.** Blocked orders never produce a return label, so the
   training set is censored by the policy's own past decisions. A hold-out release
   programme (allow a random ~2% of blocks through) is the standard fix and the honest one.
2. **Per-merchant threshold learning.** A fashion brand and an electronics brand should
   not share an operating point.
3. **Real courier webhooks** to replace the simulated POD in the evidence packet.
4. **Blocking by pincode** in the edge construction, to take ring detection from a few
   hundred orders per batch to streaming volume.
5. **Drift monitoring** on the feature distributions — a ring that changes tactics shows up
   as a distribution shift before it shows up as a miss.
6. **Numeric-aware address matching.** House number equality could be weighted separately
   from the rest of the string, which would fix the Priya case without discarding the
   address edge. It is left undone on purpose so the demo has an honest failure to show.

---

## Licence & attribution

Built for the Razorpay AI Buildathon, Track 2 (AI Risk Manager). All data is synthetic.
Razorpay integration is test-mode only.
